/* eslint-disable @typescript-eslint/no-explicit-any */
import { BANK_PROVIDER_TYPE, type RecordId } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { parseProviderDate } from '@common/utils/date';
import { t } from '@i18n/index';
import {
  BadRequestError,
  CustomError,
  ForbiddenError,
  NotAllowedError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '@js/errors';
import { logger } from '@js/utils';
import Accounts from '@models/accounts.model';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { connection as dbConnection, runOutsideTransaction } from '@models/connection';
import { BaseBankDataProvider, type ProviderAccount, type ProviderMetadata } from '@services/bank-data-providers';
import { getUserTimezone } from '@services/user-settings/get-user-timezone';

import { PROVIDER_TO_ACCOUNT_TYPE } from '../types';
import { clampSyncStartToLink } from '../utils/clamp-sync-start-to-link';
import { encryptCredentials } from '../utils/credential-encryption';
import { findSyncAnchor } from '../utils/find-sync-anchor';
import { mergeAccountExternalData } from '../utils/merge-account-external-data';
import { persistSyncedTransactions } from '../utils/persist-synced-transactions';
import { writeBankBalanceWithHistory } from '../utils/write-bank-balance-with-history';
import { SynciApiClient } from './api-client';
import { isManagedConnection } from './is-managed-connection';
import { createManagedToken, deleteManagedUser, reauthorizeManagedSynci } from './managed-connection.service';
import type { SynciApiAccount, SynciApiConnection, SynciCredentials, SynciMetadata } from './types';

/** Banks book rows days late under earlier dates; `originalId` dedup absorbs the refetched overlap. */
const INCREMENTAL_OVERLAP_MS = 14 * 24 * 60 * 60 * 1000;

const isSyncableAccount = ({ account }: { account: SynciApiAccount }): boolean =>
  account.live && account.account_category === 'BANK';

/** Synci loads history newest first, one window of up to 90 days at a time, so older rows keep appearing for a while. */
const isHistoryLoading = ({ account }: { account: SynciApiAccount }): boolean =>
  !!account.transactions_backfill_cursor || account.transactions_last_synced_at === null;

const baseAccountName = ({ account }: { account: SynciApiAccount }): string =>
  account.custom_name || account.display_name || account.name || '';

const accountCurrency = ({ account }: { account: SynciApiAccount }): string | undefined =>
  (account.currency || account.balance?.currency)?.toUpperCase() || undefined;

/**
 * A card's `available` includes the unused limit, so it never stands in for the balance there.
 * ponytail: limit = available − cleared also nets pending holds out of the limit; read it from
 * the card details if Synci ever exposes one.
 */
const readBalances = ({ account }: { account: SynciApiAccount }): { balance: Money | null; creditLimit: Money } => {
  const { cleared, available } = account.balance ?? {};
  const isCard = account.cash_account_type === 'CARD';
  const balance =
    cleared != null ? Money.fromDecimal(cleared) : !isCard && available != null ? Money.fromDecimal(available) : null;
  const limit =
    isCard && cleared != null && available != null
      ? Money.fromDecimal(available).subtract(Money.fromDecimal(cleared))
      : Money.zero();
  return { balance, creditLimit: limit.isPositive() ? limit : Money.zero() };
};

export class SynciProvider extends BaseBankDataProvider {
  readonly metadata: ProviderMetadata = {
    type: BANK_PROVIDER_TYPE.SYNCI,
    name: 'Synci',
    description: 'Sync transactions from European and UK banks via Synci',
    features: {
      supportsWebhooks: false,
      supportsRealtime: false,
      requiresReauth: false,
      supportsManualSync: true,
      supportsAutoSync: true,
      defaultSyncInterval: 12 * 60 * 60 * 1000,
      minSyncInterval: 5 * 60 * 1000,
    },
  };

  async connect(userId: number, credentials: unknown): Promise<string> {
    if (!this.isValidCredentials(credentials)) {
      throw new ValidationError({ message: t({ key: 'bankDataProviders.synci.invalidCredentialsFormat' }) });
    }

    const apiKey = credentials.apiKey.trim();
    if (!(await this.validateCredentials({ apiKey }))) {
      throw new ForbiddenError({ message: t({ key: 'bankDataProviders.synci.invalidToken' }) });
    }

    const accounts = await new SynciApiClient(apiKey).getAccounts();

    const connection = await BankDataProviderConnections.create({
      userId,
      providerType: this.metadata.type,
      providerName: await this.nextConnectionName({ userId, label: 'Synci' }),
      isActive: true,
      credentials: encryptCredentials({ apiKey }),
      metadata: {
        accountCount: accounts.filter((account) => isSyncableAccount({ account }) && accountCurrency({ account }))
          .length,
        consecutiveAuthFailures: 0,
        deactivationReason: null,
      } as SynciMetadata,
    } as any);

    return connection.id;
  }

  async validateCredentials(credentials: unknown): Promise<boolean> {
    if (!this.isValidCredentials(credentials)) return false;
    return new SynciApiClient(credentials.apiKey).testConnection();
  }

  async refreshCredentials(connectionId: string, newCredentials: unknown): Promise<void> {
    if (!this.isValidCredentials(newCredentials)) {
      throw new ValidationError({ message: t({ key: 'bankDataProviders.synci.invalidCredentialsFormat' }) });
    }

    const connection = await this.getConnection(connectionId);
    this.validateProviderType(connection);
    if (isManagedConnection({ connection })) {
      throw new NotAllowedError({ message: t({ key: 'bankDataProviders.providerNotAvailable' }) });
    }

    const apiKey = newCredentials.apiKey.trim();
    if (!(await this.validateCredentials({ apiKey }))) {
      throw new ForbiddenError({ message: t({ key: 'bankDataProviders.synci.invalidToken' }) });
    }

    connection.setEncryptedCredentials({ apiKey });
    this.reactivateConnection({ connection });
    await connection.save();
  }

  /** Portal link where the user adds, renews and removes banks. Managed connections only. */
  async reauthorize(connectionId: string): Promise<string> {
    return reauthorizeManagedSynci({ connection: await this.getConnection(connectionId) });
  }

  async disconnect(connectionId: string): Promise<void> {
    const connection = await this.getConnection(connectionId);
    if (isManagedConnection({ connection })) await deleteManagedUser({ connection });
    await super.disconnect(connectionId);
  }

  /** Only the user's own token counts auth failures: replacing a rejected managed one is our job, not theirs. */
  private async openClient({ connection }: { connection: BankDataProviderConnections }): Promise<{
    apiClient: SynciApiClient;
    request: <T>(run: () => Promise<T>) => Promise<T>;
  }> {
    if (isManagedConnection({ connection })) {
      return {
        apiClient: new SynciApiClient(await createManagedToken({ connection })),
        request: (run) => run().catch((error) => this.rethrowForManagedUser({ error })),
      };
    }
    const { apiKey } = this.getValidatedCredentials({ connection });
    return {
      apiClient: new SynciApiClient(apiKey),
      request: (run) => this.withAuthTracking({ connectionId: connection.id, request: run }),
    };
  }

  /** The API client's messages send the user to their own Synci account and token, which a managed user doesn't have. */
  private rethrowForManagedUser({ error }: { error: unknown }): never {
    if (error instanceof NotFoundError) {
      throw new NotFoundError({ message: t({ key: 'bankDataProviders.synci.managedAccountNotShared' }) });
    }
    if (error instanceof ForbiddenError) {
      throw new ServiceUnavailableError({ message: t({ key: 'bankDataProviders.synci.managedUnavailable' }) });
    }
    throw error;
  }

  async fetchAccounts(connectionId: string): Promise<ProviderAccount[]> {
    const { apiClient, request } = await this.openClient({ connection: await this.getConnection(connectionId) });

    const [accounts, connections] = await request(() =>
      Promise.all([apiClient.getAccounts(), apiClient.getConnections()]),
    );

    const connectionsById = new Map(connections.map((c) => [String(c.id), c]));
    // The connector has no currency picker, so a currency-less account would fail the whole import.
    const syncable = accounts.flatMap((account) => {
      if (!isSyncableAccount({ account })) return [];
      const currency = accountCurrency({ account });
      if (currency) return [{ account, currency }];
      logger.warn('[Synci] Skipped an account without a currency', { synciAccountId: String(account.id) });
      return [];
    });
    const nameCounts = new Map<string, number>();
    for (const { account } of syncable) {
      const name = baseAccountName({ account });
      nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    }

    return syncable.map(({ account, currency }) =>
      this.toProviderAccount({
        account,
        currency,
        connection: connectionsById.get(String(account.financial_connection_id)),
        disambiguate: (nameCounts.get(baseAccountName({ account })) ?? 0) > 1,
      }),
    );
  }

  private toProviderAccount({
    account,
    currency,
    connection,
    disambiguate,
  }: {
    account: SynciApiAccount;
    currency: string;
    connection: SynciApiConnection | undefined;
    disambiguate: boolean;
  }): ProviderAccount {
    const name = baseAccountName({ account });
    return {
      externalId: String(account.id),
      name: disambiguate && account.mask ? `${name} ••${account.mask}` : name,
      type: 'bank' as const,
      ...readBalances({ account }),
      currency,
      metadata: {
        institutionName: connection?.institution?.name ?? null,
        institutionLogo: connection?.institution?.logo ?? null,
        iban: account.iban,
        mask: account.mask,
        cashAccountType: account.cash_account_type,
        productName: account.product_name ?? null,
        synciConnectionId: String(account.financial_connection_id),
      },
    };
  }

  async syncTransactions({
    connectionId,
    systemAccountId,
    userId,
  }: {
    connectionId: string;
    systemAccountId: RecordId;
    userId: number;
  }): Promise<void> {
    await this.runSyncWithStatus({
      systemAccountId,
      userId,
      connectionId,
      errorLogMessage: '[Synci] Sync error:',
      work: async () => {
        const account = await this.getSystemAccount(systemAccountId);
        const connection = await this.getConnection(connectionId);
        this.validateProviderType(connection);

        if (!account.externalId) {
          throw new BadRequestError({ message: t({ key: 'bankDataProviders.synci.accountNoExternalId' }) });
        }

        const { apiClient, request } = await this.openClient({ connection });
        const externalId = account.externalId;

        // Read before the rows: once this says the history is complete, the fetch below holds all of it.
        const synciAccount = await request(() => apiClient.getAccount({ accountId: externalId }));
        const historyLoading = isHistoryLoading({ account: synciAccount });
        const wasHistoryLoading = account.externalData?.synciHistoryLoading === true;

        // No anchor means a backfill: fetch the whole feed and don't consume plans.
        const anchor = await findSyncAnchor({ account, to: new Date() });
        const bookedAfter =
          anchor && !historyLoading && !wasHistoryLoading
            ? new Date(anchor.getTime() - INCREMENTAL_OVERLAP_MS).toISOString().slice(0, 10)
            : undefined;

        const fetched = await request(() => apiClient.getTransactions({ accountId: externalId, bookedAfter }));

        await this.refreshConsentExpiry({
          connectionId,
          apiClient,
          account,
          synciConnectionId: String(synciAccount.financial_connection_id),
        });

        const timezone = await getUserTimezone({ userId: connection.userId });
        const dropped = { pending: 0, nonProvider: 0, foreignCurrency: 0, badDate: 0 };
        const keep = ({ reason, ok }: { reason: keyof typeof dropped; ok: boolean }): boolean => {
          if (!ok) dropped[reason]++;
          return ok;
        };
        const badDateIds: string[] = [];
        const rows = fetched
          // ponytail: pending rows wait until booked; persisting skips known ids, so a pending row would keep its pending amount and date.
          .filter((tx) => keep({ reason: 'pending', ok: tx.booked }))
          // Rows Synci or the user wrote (rules, loan model, balance checkpoints, imports) aren't bank transactions.
          .filter((tx) => keep({ reason: 'nonProvider', ok: tx.origin === 'PROVIDER' }))
          .filter((tx) => keep({ reason: 'foreignCurrency', ok: tx.currency?.toUpperCase() === account.currencyCode }))
          .map((tx) => ({
            originalId: String(tx.id),
            time: parseProviderDate({ value: tx.booking_datetime || tx.booking_date, timezone }),
            amount: tx.amount,
            note: tx.mapped_fields?.description || tx.remittance_information?.unstructured || '',
            rawMerchantName: tx.mapped_fields?.payee?.trim() || null,
            externalData: {
              payee: tx.mapped_fields?.payee ?? null,
              synciAccountId: String(tx.financial_account_id),
              bookingDate: tx.booking_date,
              valueDate: tx.value_date ?? null,
              creditorName: tx.creditor?.name ?? null,
              debtorName: tx.debtor?.name ?? null,
              remittanceUnstructured: tx.remittance_information?.unstructured ?? null,
              remittanceStructured: tx.remittance_information?.structured ?? null,
              integratorTransactionId: tx.external_identifiers?.integrator_transaction_id ?? null,
              institutionTransactionId: tx.external_identifiers?.institution_transaction_id ?? null,
              bankTransactionCode: tx.codes?.bank_transaction_code ?? null,
              currencyExchange: tx.currency_exchange ?? null,
            },
          }))
          .filter((row) => {
            if (!Number.isNaN(row.time.getTime())) return true;
            badDateIds.push(row.originalId);
            return keep({ reason: 'badDate', ok: false });
          })
          .toSorted((a, b) => a.time.getTime() - b.time.getTime());

        if (badDateIds.length > 0) {
          logger.warn('[Synci] Skipped transactions with an unparseable booking date', {
            accountId: account.id,
            synciTransactionIds: badDateIds.join(','),
          });
        }
        if (Object.values(dropped).some((count) => count > 0)) {
          logger.info(
            `[Synci] Sync dropped rows for account ${account.id}: ${dropped.pending} pending, ${dropped.nonProvider} non-provider, ${dropped.foreignCurrency} foreign-currency, ${dropped.badDate} bad-date`,
          );
        }

        const hasHistory = anchor !== null;
        const counters = await persistSyncedTransactions({
          account,
          userId: connection.userId,
          accountType: PROVIDER_TO_ACCOUNT_TYPE[this.metadata.type],
          checkpoint: this.createBaseCurrencyLockCheckpoint({ userId: connection.userId }),
          rows,
          matchPlanned: hasHistory,
          createFromDate: hasHistory ? clampSyncStartToLink({ account, from: new Date(0) }) : new Date(0),
        });

        if (
          counters.createdTransactionIds.length > 0 ||
          counters.mergedIntoPlannedCount > 0 ||
          counters.skippedPreLinkCount > 0
        ) {
          logger.info(
            `[Synci] Sync: ${counters.createdTransactionIds.length} transactions created, ${counters.mergedIntoPlannedCount} planned confirmed, ${counters.skippedPreLinkCount} pre-link rows skipped for account ${account.id}`,
          );
        }

        if (historyLoading !== wasHistoryLoading) {
          await mergeAccountExternalData({
            accountId: account.id,
            patch: { synciHistoryLoading: historyLoading || undefined },
          });
        }

        const { balance } = readBalances({ account: synciAccount });
        if (balance) {
          await writeBankBalanceWithHistory({ account, balance });
        } else {
          logger.warn('[Synci] Account balance missing, balance not updated', { accountId: account.id });
        }

        return { transactionIds: counters.createdTransactionIds };
      },
    });
  }

  /**
   * Keeps the account's Synci connection id current (a consent renewal can change it) and stores
   * the earliest bank-consent expiry among the Synci connections feeding linked accounts.
   * Advisory: a failure keeps the stored values and must not fail the sync.
   */
  private async refreshConsentExpiry({
    connectionId,
    apiClient,
    account,
    synciConnectionId,
  }: {
    connectionId: string;
    apiClient: SynciApiClient;
    account: Accounts;
    synciConnectionId: string;
  }): Promise<void> {
    try {
      // Outside the sync transaction so a failed write can't abort it; the sync hasn't locked this row yet.
      if (account.externalData?.synciConnectionId !== synciConnectionId) {
        await runOutsideTransaction(() =>
          mergeAccountExternalData({ accountId: account.id, patch: { synciConnectionId } }),
        );
      }

      const [connections, linked] = await Promise.all([
        apiClient.getConnections(),
        Accounts.findAll({
          where: { bankDataProviderConnectionId: connectionId },
          attributes: ['id', 'externalData'],
        }),
      ]);
      const linkedSynciIds = new Set(
        linked.map((a) => (a.id === account.id ? synciConnectionId : a.externalData?.synciConnectionId)),
      );
      const matched = connections.filter((c) => linkedSynciIds.has(String(c.id)));
      if (matched.length === 0) {
        logger.warn('[Synci] No linked bank connection found upstream, consent expiry kept', { connectionId });
        return;
      }
      // ponytail: earliest bank wins for the whole token; store consent per account for per-bank warnings.
      const expiries = matched.map((c) => Date.parse(c.consent_expires_at ?? '')).filter(Number.isFinite);
      const validUntil = expiries.length > 0 ? new Date(Math.min(...expiries)).toISOString() : null;

      // Atomic jsonb edit: a whole-metadata save() would race with auth-failure tracking.
      await dbConnection.sequelize.query(
        `UPDATE "BankDataProviderConnections"
            SET "metadata" = ${
              validUntil
                ? `jsonb_set(COALESCE("metadata", '{}'::jsonb), '{consentValidUntil}', to_jsonb(CAST(:validUntil AS text)), true)`
                : `COALESCE("metadata", '{}'::jsonb) - 'consentValidUntil'`
            },
                "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = :connectionId
            AND "metadata"->>'consentValidUntil' IS DISTINCT FROM :validUntil`,
        { replacements: { connectionId, validUntil }, transaction: null },
      );
    } catch (error) {
      if (error instanceof CustomError) {
        logger.warn('[Synci] Consent expiry refresh skipped', { connectionId, error: error.message });
      } else {
        logger.error({ message: '[Synci] Consent expiry refresh failed', error: error as Error }, { connectionId });
      }
    }
  }

  private isValidCredentials(credentials: unknown): credentials is SynciCredentials {
    if (typeof credentials !== 'object' || credentials === null) return false;
    const { apiKey } = credentials as Record<string, unknown>;
    return typeof apiKey === 'string' && apiKey.trim().length > 0;
  }

  private getValidatedCredentials({ connection }: { connection: BankDataProviderConnections }): SynciCredentials {
    const credentials = connection.getDecryptedCredentials();
    if (!this.isValidCredentials(credentials)) {
      throw new ValidationError({ message: t({ key: 'bankDataProviders.synci.invalidCredentialsFormat' }) });
    }
    return credentials;
  }
}
