import { API_ERROR_CODES, BANK_PROVIDER_TYPE, MONOBANK_HISTORY_START } from '@bt/shared/types';
import { recordId } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { t } from '@i18n/index';
import { NotFoundError, ValidationError } from '@js/errors';
import Accounts from '@models/accounts.model';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { withAccountSyncLock } from '@root/services/bank-data-providers/connection/sync-transactions-for-account';
import { bankProviderRegistry } from '@root/services/bank-data-providers/registry';
import { addYears, max, min } from 'date-fns';
import { z } from 'zod';

export default createController(
  z.object({
    params: z.object({
      connectionId: recordId(),
    }),
    body: z.object({
      accountId: recordId(),
      from: z
        .string()
        .refine((val) => !isNaN(Date.parse(val)), { message: t({ key: 'bankDataProviders.fromMustBeValidDate' }) }),
      to: z
        .string()
        .refine((val) => !isNaN(Date.parse(val)), { message: t({ key: 'bankDataProviders.toMustBeValidDate' }) }),
      allHistory: z.boolean().optional(),
    }),
  }),
  async ({ user, params, body }) => {
    const { connectionId } = params;
    const { accountId, from, to, allHistory } = body;

    // Verify connection belongs to user
    const connection = await BankDataProviderConnections.findOne({
      where: {
        id: connectionId,
        userId: user.id,
      },
    });

    if (!connection) {
      throw new NotFoundError({
        message: t({ key: 'errors.connectionNotFound' }),
        code: API_ERROR_CODES.notFound,
      });
    }

    // Verify account belongs to user and is linked to this connection
    const account = await Accounts.findOne({
      where: {
        id: accountId,
        userId: user.id,
        bankDataProviderConnectionId: connectionId,
      },
    });

    if (!account) {
      throw new NotFoundError({
        message: t({ key: 'bankDataProviders.accountNotLinkedToConnection' }),
        code: API_ERROR_CODES.notFound,
      });
    }

    // Check if account was linked using forward-only strategy and block historical loads before linkedAt
    const accountExternalData = account.externalData || {};
    const bankConnectionMetadata = accountExternalData.bankConnection;
    let fromDate = new Date(from);

    if (bankConnectionMetadata?.linkedAt && bankConnectionMetadata?.linkingStrategy === 'forward-only') {
      const linkedAt = new Date(bankConnectionMetadata.linkedAt);

      // "All available" on a forward-only account means everything since the link.
      if (allHistory) fromDate = max([fromDate, linkedAt]);
      else if (fromDate < linkedAt) {
        throw new ValidationError({
          message: t({
            key: 'bankDataProviders.cannotLoadBeforeLinkDate',
            variables: { linkedAt: linkedAt.toISOString() },
          }),
        });
      }
    }

    const isMonobank = connection.providerType === BANK_PROVIDER_TYPE.MONOBANK;
    // Monobank chunk count scales with the range, so a future `to` must not inflate it.
    let toDate = isMonobank ? min([new Date(to), new Date()]) : new Date(to);
    // "All available" with nothing older to fetch is an empty window, not an error.
    if (allHistory) toDate = max([toDate, fromDate]);
    // Monobank loads through a rate-limited queue, so any range since its launch is allowed;
    // inline providers stay capped at 1 year.
    if (isMonobank) {
      if (fromDate < new Date(MONOBANK_HISTORY_START)) {
        throw new ValidationError({
          message: t({
            key: 'bankDataProviders.monobank.fromBeforeHistoryStart',
            variables: { date: MONOBANK_HISTORY_START.slice(0, 10) },
          }),
        });
      }
    } else if (toDate > addYears(fromDate, 1)) {
      throw new ValidationError({
        message: t({ key: 'bankDataProviders.dateRangeExceedsLimit' }),
      });
    }

    if (fromDate > toDate) {
      throw new ValidationError({
        message: t({ key: 'bankDataProviders.fromAfterTo' }),
      });
    }

    // Dispatch to the provider. Only providers that support date-range
    // historical loads implement loadTransactionsForPeriod — Monobank via a
    // job queue, SimpleFIN inline. Providers without it reject the request.
    const provider = bankProviderRegistry.get(connection.providerType);
    const loadTransactionsForPeriod = provider.loadTransactionsForPeriod?.bind(provider);

    if (!loadTransactionsForPeriod) {
      throw new ValidationError({
        message: t({ key: 'bankDataProviders.periodLoadNotSupported' }),
      });
    }

    const result = await withAccountSyncLock({
      accountIds: [accountId],
      fn: () =>
        loadTransactionsForPeriod({
          connectionId,
          systemAccountId: accountId,
          userId: user.id,
          from: fromDate,
          to: toDate,
          allHistory,
        }),
    });

    // `jobGroupId === null` is the explicit marker for an inline provider
    // (e.g. SimpleFIN) that already finished — report the real created count.
    // A non-null jobGroupId means the work was queued (e.g. Monobank) and
    // progress arrives asynchronously.
    const isInlineLoad = result.jobGroupId === null;

    // A bare "loaded 0" is ambiguous, so when the provider reported how many
    // rows the window actually contained, distinguish "everything was already
    // imported" from "the provider has no data for this period".
    const inlineMessage = () => {
      const created = result.createdCount ?? 0;
      if (created > 0 || result.fetchedCount === undefined) {
        return t({ key: 'bankDataProviders.transactionsLoadedCount', variables: { count: created } });
      }
      return result.fetchedCount > 0
        ? t({ key: 'bankDataProviders.transactionsAllDuplicates', variables: { count: result.fetchedCount } })
        : t({ key: 'bankDataProviders.transactionsNoneInPeriod' });
    };

    return {
      data: {
        jobGroupId: result.jobGroupId,
        totalBatches: result.totalBatches,
        estimatedMinutes: result.estimatedMinutes,
        createdCount: result.createdCount,
        fetchedCount: result.fetchedCount,
        message: isInlineLoad
          ? inlineMessage()
          : t({
              key: 'bankDataProviders.transactionLoadingQueued',
              variables: { minutes: result.estimatedMinutes },
            }),
      },
    };
  },
);
