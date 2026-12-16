import {
  ACCOUNT_TYPES,
  API_ERROR_CODES,
  type AccountExternalData,
  BANK_PROVIDER_TYPE,
  type LinkResidualTarget,
  type RecordId,
  isDebtStyleAccount,
} from '@bt/shared/types';
import { roundToCurrency } from '@common/lib/currency-precision';
import { Money } from '@common/types/money';
import { t } from '@i18n/index';
import { NotFoundError, ValidationError } from '@js/errors';
import { logger } from '@js/utils/logger';
import AccountGrouping from '@models/accounts-groups/account-grouping.model';
import AccountGroup from '@models/accounts-groups/account-groups.model';
import Accounts, { getAccountById } from '@models/accounts.model';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { namespace } from '@models/connection';
import Subscriptions from '@models/subscriptions.model';
import { updateAccount } from '@services/accounts.service';
import { absorbLinkResidualWithRateFallback } from '@services/accounts/absorb-link-residual';
import { assertNotDerivedBalanceAccount, assertNotValueTracked } from '@services/accounts/derived-balance-guard';
import { lockAccountRow } from '@services/accounts/lock-account-row';
import { restoreRelinkedTransactionsAccountType } from '@services/accounts/restore-relinked-transactions-account-type';
import { forgetSeamAccount, stampSeamBalance } from '@services/balances/revalue-balance-history.service';
import { PROVIDER_TO_ACCOUNT_TYPE, bankProviderRegistry } from '@services/bank-data-providers';
import {
  assertExternalAccountNotLinkedElsewhere,
  requireProviderBalance,
} from '@services/bank-data-providers/connection/connect-selected-accounts';
import { syncTransactionsForAccount } from '@services/bank-data-providers/connection/sync-transactions-for-account';
import { SyncStatus, setAccountSyncStatus } from '@services/bank-data-providers/sync/sync-status-tracker';
import { writeBankBalanceWithHistory } from '@services/bank-data-providers/utils/write-bank-balance-with-history';
import { withTransaction } from '@services/common/with-transaction';
import { assertNoUnfinishedImport } from '@services/import-export/core/unfinished-import';
import { getUserSettings } from '@services/user-settings/get-user-settings';

interface LinkAccountToBankConnectionPayload {
  accountId: string;
  connectionId: string;
  externalAccountId: string;
  userId: number;
  residualTarget?: LinkResidualTarget;
}

interface LinkResult {
  account: Accounts;
  balanceDifference: number;
}

const assertLinkable = ({ account, accountId }: { account: Accounts | null; accountId: string }): Accounts => {
  if (!account) {
    throw new NotFoundError({
      message: t({ key: 'errors.accountIdNotFound', variables: { accountId } }),
      code: API_ERROR_CODES.notFound,
    });
  }
  if (account.type !== ACCOUNT_TYPES.system) {
    throw new ValidationError({
      message: t({ key: 'accounts.onlySystemAccountsCanBeLinked' }),
    });
  }
  return account;
};

/**
 * Swaps a system account to the provider's type, syncs the provider's
 * transactions, and puts the unexplained balance residual where
 * `residualTarget` says (opening balance or one adjustment row). Queue-synced
 * providers (metadata.features.queuedSync) get the bank balance written inline
 * and the sync plus residual absorb deferred to the queue via the
 * `pendingAbsorb` marker.
 */
export const linkAccountToBankConnection = withTransaction(
  async ({
    accountId,
    connectionId,
    externalAccountId,
    userId,
    residualTarget = 'opening-balance',
  }: LinkAccountToBankConnectionPayload): Promise<LinkResult> => {
    const account = assertLinkable({ account: await getAccountById({ id: accountId, userId }), accountId });

    assertNotDerivedBalanceAccount({ account, actionPhrase: 'be linked to a bank connection' });
    assertNotValueTracked({ category: account.accountCategory, errorKey: 'accounts.valueTrackedBankLinkNotAllowed' });

    const bankConnection = await BankDataProviderConnections.findOne({
      where: {
        id: connectionId,
        userId,
      },
    });

    if (!bankConnection) {
      throw new NotFoundError({
        message: `Bank connection with id "${connectionId}" not found.`,
        code: API_ERROR_CODES.notFound,
      });
    }

    if (!bankConnection.isActive) {
      throw new ValidationError({
        message: 'Cannot link to an inactive bank connection.',
      });
    }

    const provider = bankProviderRegistry.get(bankConnection.providerType as BANK_PROVIDER_TYPE);
    const externalAccounts = await provider.fetchAccounts(connectionId);

    const externalAccount = externalAccounts.find((acc) => acc.externalId === externalAccountId);

    if (!externalAccount) {
      throw new NotFoundError({
        message: `External account with id "${externalAccountId}" not found in this connection.`,
        code: API_ERROR_CODES.notFound,
      });
    }

    if (externalAccount.currency.toLowerCase() !== account.currencyCode.toLowerCase()) {
      throw new ValidationError({
        message: `Currency mismatch: System account uses ${account.currencyCode}, but external account uses ${externalAccount.currency}. Only accounts with matching currencies can be linked.`,
      });
    }

    await assertExternalAccountNotLinkedElsewhere({
      userId,
      providerType: bankConnection.providerType,
      externalId: externalAccountId,
    });

    const newAccountType = PROVIDER_TO_ACCOUNT_TYPE[bankConnection.providerType as BANK_PROVIDER_TYPE];
    const newCreditLimit = await roundToCurrency({
      money: externalAccount.creditLimit ?? Money.zero(),
      userId,
      currencyCode: account.currencyCode,
      mode: 'half-up',
    });
    const isDebtStyle = isDebtStyleAccount({ accountType: newAccountType });
    // Debt-style balances never include the limit, so only a reported limit replaces the user's.
    const creditLimit = isDebtStyle && !newCreditLimit.isPositive() ? account.creditLimit : newCreditLimit;
    // The stored balance swaps the limit it embeds for the one the new type embeds, so displayed history stays put.
    const embedsOldLimit = !isDebtStyle || (await getUserSettings({ userId })).includeCreditLimitInStats;
    const balanceShift = (isDebtStyle ? Money.zero() : creditLimit).subtract(
      embedsOldLimit ? account.creditLimit : Money.zero(),
    );
    if (!creditLimit.equals(account.creditLimit) || !balanceShift.isZero()) {
      await updateAccount({
        id: accountId,
        userId,
        creditLimit,
        currentBalance: account.currentBalance.add(balanceShift),
      });
      await account.reload();
    }

    // Locked before the import check: an import opening its batch now waits and sees this link.
    const lockedAccount = assertLinkable({
      account: await lockAccountRow({ accountId, userId, noKey: true }),
      accountId,
    });
    await assertNoUnfinishedImport({ userId });

    const systemBalance = lockedAccount.currentBalance;
    const bankBalance = await requireProviderBalance({
      providerAccount: externalAccount,
      userId,
      currencyCode: lockedAccount.currencyCode,
    });
    const balanceDifference = bankBalance.subtract(systemBalance).toNumber();

    const isQueuedSyncProvider = provider.metadata.features.queuedSync === true;

    const existingExternalData = lockedAccount.externalData || {};
    const linkedAt = new Date().toISOString();

    // External account metadata (iban, ...) is stored so reconnection
    // flows can match accounts by IBAN.
    const updatedExternalData: AccountExternalData = {
      ...existingExternalData,
      ...externalAccount.metadata,
      bankConnection: {
        linkedAt,
        linkingStrategy: 'forward-only' as const,
        balanceReconciliation: {
          systemBalance: systemBalance.toNumber(),
          externalBalance: bankBalance.toNumber(),
          difference: balanceDifference,
          adjustmentTransactionId: null,
          residualTarget,
          ...(isQueuedSyncProvider ? { pendingAbsorb: true } : {}),
        },
      },
    };

    await lockedAccount.update({
      type: newAccountType,
      externalId: externalAccountId,
      externalData: updatedExternalData,
      bankDataProviderConnectionId: connectionId,
    });
    forgetSeamAccount({ accountId });

    await Subscriptions.update({ autoRecord: false }, { where: { accountId, autoRecord: true } });

    await restoreRelinkedTransactionsAccountType({
      accountId,
      providerType: bankConnection.providerType as BANK_PROVIDER_TYPE,
    });

    const connectionGroup = await AccountGroup.findOne({
      where: { bankDataProviderConnectionId: connectionId, userId },
    });

    if (connectionGroup) {
      const existingGrouping = await AccountGrouping.findOne({
        where: { accountId },
      });

      if (!existingGrouping) {
        await AccountGrouping.create({ accountId, groupId: connectionGroup.id });
      }
    }

    if (isQueuedSyncProvider) {
      await bankConnection.update({ lastSyncAt: new Date() });

      // The bank balance is already in hand from fetchAccounts; write it now
      // or the account keeps the stale pre-link figure while the queue drains,
      // forever when the sync window returns nothing.
      await writeBankBalanceWithHistory({ account: lockedAccount, balance: bankBalance });

      // Enqueue only after this transaction commits: the first queue batch
      // runs immediately, and a worker racing an uncommitted link would read
      // pre-link account state and commit rows that corrupt the residual math.
      const sequelizeTx = namespace.get('transaction');
      const startPostLinkSync = () => {
        syncTransactionsForAccount({ connectionId, userId, accountId }).catch(async (error: Error) => {
          logger.error(
            { message: 'Post-link transaction sync failed to start', error },
            { code: 'ACCOUNT_LINK_POST_COMMIT_SYNC_FAILED', accountId, connectionId, userId },
          );
          // The link already returned 200; without this the account shows no
          // sync state at all and the failure is invisible until the next sync.
          await setAccountSyncStatus({
            accountId: accountId as RecordId,
            status: SyncStatus.FAILED,
            error: error.message,
            userId,
          }).catch((statusError: Error) => {
            logger.warn('Failed to record FAILED sync status after the post-link sync failed', {
              accountId,
              error: statusError.message,
            });
          });
        });
      };
      if (sequelizeTx) {
        sequelizeTx.afterCommit(startPostLinkSync);
      } else {
        startPostLinkSync();
      }

      const updatedAccount = (await Accounts.findByPk(accountId))!;

      return {
        account: updatedAccount,
        balanceDifference,
      };
    }

    // The inline sync's SYNCING lands at once, its COMPLETED only on commit: a rollback would leave SYNCING.
    let updatedAccount: Accounts;
    try {
      // Don't write the connection row before this: auth tracking updates it outside this transaction and would block on our lock.
      await syncTransactionsForAccount({
        connectionId,
        userId,
        accountId,
      });

      // The sync's own balance write is best-effort; without it S would anchor on the pre-link balance.
      await lockedAccount.reload();
      await writeBankBalanceWithHistory({ account: lockedAccount, balance: bankBalance });

      const residualOutcome = await absorbLinkResidualWithRateFallback({ accountId, userId, residualTarget });
      await stampSeamBalance({ accountId });

      updatedAccount = (await Accounts.findByPk(accountId))!;

      if (Object.keys(residualOutcome).length > 0) {
        const currentExternalData = (updatedAccount.externalData || {}) as AccountExternalData;
        const connectionMeta = currentExternalData.bankConnection ?? updatedExternalData.bankConnection!;

        await updatedAccount.update({
          externalData: {
            ...currentExternalData,
            bankConnection: {
              ...connectionMeta,
              balanceReconciliation: { ...connectionMeta.balanceReconciliation, ...residualOutcome },
            },
          },
        });
      }
    } catch (error) {
      await setAccountSyncStatus({ accountId: accountId as RecordId, status: SyncStatus.IDLE, userId }).catch(
        (statusError: Error) => {
          logger.warn('Failed to reset sync status after a failed inline link', {
            accountId,
            error: statusError.message,
          });
        },
      );
      throw error;
    }

    return {
      account: updatedAccount,
      balanceDifference,
    };
  },
);
