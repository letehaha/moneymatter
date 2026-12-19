import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_TYPES,
  BLANK_FILTER_VALUE,
  CategorizationMeta,
  CATEGORIZATION_SOURCE,
  type Cents,
  FILTER_OPERATION,
  PAYMENT_TYPES,
  RecordId,
  SORT_DIRECTIONS,
  TRANSACTION_SORT_FIELD,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  TransactionCreatorSnapshot,
  TransactionDeletionReason,
  TransactionLocation,
  TransactionModel,
  isValueTrackedCategory,
} from '@bt/shared/types';
import { CURRENCY_CODE_MAX_LENGTH } from '@common/lib/currency-code-columns';
import { roundTransactionMoney } from '@common/lib/round-transaction-money';
import { IdColumn } from '@common/types/id-column';
import { Money } from '@common/types/money';
import { MoneyField, toMoneyColumnValue } from '@common/types/money-column';
import { parseSearchAmount } from './transactions-search-amount';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import { removeUndefinedKeys } from '@js/helpers';
import { logger } from '@js/utils/logger';
import Accounts, { getAccountOwnerUserId } from '@models/accounts.model';
import Balances from '@models/balances.model';
import Categories from '@models/categories.model';
import Currencies from '@models/currencies.model';
import LoanDetails from '@models/loan-details.model';
import Payees from '@models/payees.model';
import Tags from '@models/tags.model';
import TrackerTransactions from '@models/tracker-transactions.model';
import Trackers from '@models/trackers.model';
import TransactionGroupItems from '@models/transaction-group-items.model';
import TransactionGroups, { dissolveUndersizedGroups } from '@models/transaction-groups.model';
import TransactionSplits, { tagsInclude } from '@models/transaction-splits.model';
import TransactionTags from '@models/transaction-tags.model';
import { hasBalanceRelevantChange } from '@models/transactions-balance-relevance';
import {
  liveOrExternalTransactionSql,
  liveTransactionExistsSql,
  trashedWhere,
} from '@models/transactions-query/deletion-where';
import {
  BalanceAdjustmentsPolicy,
  CompletenessPolicy,
  ExcludedAccountsPolicy,
  PlannedPolicy,
  WhereAccessPolicy,
} from '@models/transactions-query/policies';
// `where-builders` is model-free by design, so the model can share the boundary's policy
// clauses without an import cycle through `transactions-query/index`.
import {
  balanceAdjustmentsWhere,
  callerFrame,
  capPolicy,
  completenessToPagination,
  isEmptyFragment,
  plannedWhere,
} from '@models/transactions-query/where-builders';
import Users from '@models/users.model';
import { SEAM_ACCOUNT_ATTRIBUTES, assertRowDeletableOnAccount } from '@services/accounts/seam';
import { updateAccountBalanceForChangedTx } from '@services/accounts/update-balance-for-changed-tx';
import { getValuationTarget } from '@services/accounts/valuation-row';
import {
  Op,
  FindAttributeOptions,
  Includeable,
  Order,
  ProjectionAlias,
  WhereOptions,
  literal,
  where as sequelizeWhere,
} from 'sequelize';
import {
  Table,
  BeforeCreate,
  AfterCreate,
  AfterUpdate,
  AfterDestroy,
  BeforeDestroy,
  BeforeUpdate,
  Column,
  Model,
  Length,
  ForeignKey,
  DataType,
  BelongsTo,
  BelongsToMany,
  HasMany,
} from 'sequelize-typescript';

export const prepareTXInclude = ({
  includeSplits,
  includeTags,
}: {
  includeSplits?: boolean;
  includeTags?: boolean;
}) => {
  const include: Includeable[] = [];

  if (includeSplits) {
    include.push({
      model: TransactionSplits,
      as: 'splits',
      include: [{ model: Categories, as: 'category' }, tagsInclude()],
    });
  }

  if (includeTags) include.push(tagsInclude());

  return include;
};

// Top-level only: the literal hardcodes the "transactionGroups" alias. transactionCount is the
// group's live membership size (trashed members excluded), not the members in the current fetch window.
const groupsInclude = (): Includeable => ({
  model: TransactionGroups,
  through: { attributes: [] },
  attributes: [
    'id',
    'name',
    [
      literal(`(
        SELECT COUNT(*)::int
        FROM "TransactionGroupItems"
        WHERE "TransactionGroupItems"."groupId" = "transactionGroups"."id"
          AND ${liveTransactionExistsSql({ idColumnSql: '"TransactionGroupItems"."transactionId"' })}
      )`),
      'transactionCount',
    ],
  ],
  required: false,
});

export const fullTransactionIncludes = () => [
  ...prepareTXInclude({ includeSplits: true, includeTags: true }),
  groupsInclude(),
];

/** Money is stored as exact decimal strings. */
interface ManualMatchValues {
  note: string | null;
  location: TransactionLocation | null;
  externalUrl: string | null;
  externalReference: string | null;
  originalAmount: string | null;
  originalCurrencyCode: string | null;
}

/** Set when a bank row merged into a hand-typed row: what Unmatch needs to split them again. */
export interface ManualMatchMarker {
  matchedAt: string;
  /** The user's row before the merge. */
  original: ManualMatchValues & {
    time: string;
    amount: string;
    transactionType: TRANSACTION_TYPES;
    commissionRate: string;
    cashbackAmount: string;
    payeeId: string | null;
    externalData: Record<string, unknown> | null;
    /** A file-imported row's own id, such as an OFX FITID. Missing on markers stored before it was kept. */
    originalId?: string | null;
  };
  /** What the bank sent for the fields the merge kept from the user's row. */
  bank: ManualMatchValues & { rawMerchantName: string | null };
}

export interface TransactionsAttributes {
  id: string;
  amount: Money;
  /** Amount in user's base currency */
  refAmount: Money;
  note: string;
  externalUrl: string | null;
  externalReference: string | null;
  location: TransactionLocation | null;
  time: Date;
  userId: number;
  transactionType: TRANSACTION_TYPES;
  paymentType: PAYMENT_TYPES;
  accountId: string;
  categoryId: string;
  currencyCode: string;
  accountType: ACCOUNT_TYPES;
  refCurrencyCode: string;

  // is transaction transfer?
  transferNature: TRANSACTION_TRANSFER_NATURE;
  // (hash, used to connect two transactions, to easily search the opposite tx)
  transferId: string;

  originalId: string; // Stores the original id from external source
  // JSON of any addition fields
  externalData: {
    operationAmount?: Cents;
    balance?: Cents;
    hold?: boolean;
    receiptId?: string;
    /** Set on transactions created by the balance-adjustment flow. */
    balanceAdjustment?: boolean;
    /** On a value-tracked account's adjustment: the value, in the account currency, the account holds at the end of the row's UTC date. */
    balanceAdjustmentTarget?: number;
    /** On a valuation: seeded from the asset's purchase price and date, and kept in step with them. */
    purchaseValuation?: boolean;
    /** Set when the row was created with `applyAutomations`; keeps it automation-eligible. */
    applyAutomations?: boolean;
    /**
     * Written by unlink on rows a provider synced. `importedFrom` is null once
     * the row changes account, so a relink of that account never retypes it.
     */
    originalSource?: { originalId: string; importedFrom: string | null; accountType: ACCOUNT_TYPES };
    plaidAccountId?: string;
    manualMatch?: ManualMatchMarker;
  } & Record<string, unknown>;
  commissionRate: Money;
  refCommissionRate: Money;
  cashbackAmount: Money;
  originalAmount: Money | null;
  originalCurrencyCode: string | null;
  refundLinked: boolean;
  isPlanned: boolean;
  /** Set by the user to keep this row out of the reports: one-off movements such as a property sale. */
  excludeFromStats: boolean;
  /** Asset or vehicle account this income or expense is about. Informational: no balance reads it. */
  linkedAssetId: string | null;
  /** Leaves a linked row out of its asset's money in and out totals. Always false without a link. */
  excludeFromAssetTotals: boolean;
  /**
   * False on the cash leg of a same-currency loan payment leaves its principal (the loan leg) out
   * of spending. True on any row that isn't a loan-payment cash leg; the transfer create and update
   * paths reset a cross-currency payment to true.
   */
  countPrincipalAsSpending: boolean;
  /** Interest part of a same-currency loan payment, on its loan leg only. Null when not split. */
  interestAmount: Money | null;
  categorizationMeta: CategorizationMeta | null;
  payeeId: string | null;
  payeeLocked: boolean;
  paymentParentId: string | null;
  paymentAmount: Money | null;
  paymentLinkSnapshot: PaymentLinkSnapshot | null;
  deletionReason: TransactionDeletionReason | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * The fields an existing row takes from the main row when linked into a payment (plus its tags).
 * `excludeFromStats` covers the whole payment, so every leg follows the main row.
 */
export const PAYMENT_LINK_FIELDS = [
  'categoryId',
  'payeeId',
  'payeeLocked',
  'note',
  'categorizationMeta',
  'excludeFromStats',
] as const;

export type PaymentLinkFields = Pick<TransactionsAttributes, (typeof PAYMENT_LINK_FIELDS)[number]>;

/** `excludeFromStats`, `linkedAssetId` and `excludeFromAssetTotals` are absent on snapshots stored before their columns existed. */
export type PaymentLinkSnapshot = Omit<PaymentLinkFields, 'excludeFromStats'> & {
  excludeFromStats?: boolean;
  tagIds: string[];
  linkedAssetId?: string | null;
  excludeFromAssetTotals?: boolean;
};

@Table({
  timestamps: true,
  // Hard deletes must pass `force: true` (or go through destroyTransactions / deleteTransactionById);
  // without it Sequelize only sets `deletedAt`.
  paranoid: true,
  tableName: 'Transactions',
  freezeTableName: true,
})
export default class Transactions extends Model {
  @Column(IdColumn())
  declare id: RecordId;

  @MoneyField()
  declare amount: Money;

  // Amount in curreny of account
  @MoneyField()
  declare refAmount: Money;

  @Length({ max: 2000 })
  @Column({ allowNull: true, type: DataType.STRING })
  note!: string;

  @Column({ allowNull: true, type: DataType.STRING(2048) })
  externalUrl!: string | null;

  @Column({ allowNull: true, type: DataType.STRING(255) })
  externalReference!: string | null;

  @Column({ allowNull: true, type: DataType.JSONB })
  location!: TransactionLocation | null;

  @Column({
    defaultValue: Date.now(),
    allowNull: false,
    type: DataType.DATE,
  })
  time!: Date;

  @ForeignKey(() => Users)
  @Column({ type: DataType.INTEGER })
  userId!: number;

  @Column({ type: DataType.JSONB, allowNull: true, defaultValue: null })
  creatorSnapshot!: TransactionCreatorSnapshot | null;

  @BelongsToMany(() => Trackers, {
    through: { model: () => TrackerTransactions, unique: false },
    foreignKey: 'transactionId',
    otherKey: 'trackerId',
  })
  trackers!: Trackers[];

  @BelongsToMany(() => Tags, {
    through: { model: () => TransactionTags, unique: false },
    foreignKey: 'transactionId',
    otherKey: 'tagId',
  })
  tags!: Tags[];

  @BelongsToMany(() => TransactionGroups, {
    through: { model: () => TransactionGroupItems, unique: false },
    foreignKey: 'transactionId',
    otherKey: 'groupId',
  })
  transactionGroups!: TransactionGroups[];

  @HasMany(() => TransactionSplits)
  splits!: TransactionSplits[];

  @Column({
    allowNull: false,
    defaultValue: TRANSACTION_TYPES.income,
    type: DataType.ENUM(...Object.values(TRANSACTION_TYPES)),
  })
  transactionType!: TRANSACTION_TYPES;

  @Column({
    allowNull: false,
    defaultValue: PAYMENT_TYPES.creditCard,
    type: DataType.ENUM(...Object.values(PAYMENT_TYPES)),
  })
  paymentType!: PAYMENT_TYPES;

  @ForeignKey(() => Accounts)
  @Column({ allowNull: true, type: DataType.UUID })
  accountId!: RecordId;

  @BelongsTo(() => Accounts)
  account!: Accounts;

  @ForeignKey(() => Categories)
  @Column({ allowNull: true, type: DataType.UUID })
  categoryId!: RecordId;

  @BelongsTo(() => Categories)
  category!: Categories;

  @ForeignKey(() => Currencies)
  @Column({ allowNull: true, type: DataType.STRING(CURRENCY_CODE_MAX_LENGTH) })
  currencyCode!: string;

  @Column({
    allowNull: false,
    defaultValue: ACCOUNT_TYPES.system,
    type: DataType.ENUM(...Object.values(ACCOUNT_TYPES)),
  })
  accountType!: ACCOUNT_TYPES;

  @ForeignKey(() => Currencies)
  @Column({ allowNull: true, defaultValue: null, type: DataType.STRING(CURRENCY_CODE_MAX_LENGTH) })
  refCurrencyCode!: string;

  @Column({
    type: DataType.STRING(50),
    allowNull: false,
    defaultValue: TRANSACTION_TRANSFER_NATURE.not_transfer,
    validate: { isIn: [Object.values(TRANSACTION_TRANSFER_NATURE)] },
  })
  transferNature!: TRANSACTION_TRANSFER_NATURE;

  // (hash, used to connect two transactions)
  @Column({ allowNull: true, defaultValue: null, type: DataType.STRING })
  transferId!: RecordId;

  // Stores the original id from external source
  @Column({
    allowNull: true,
    type: DataType.STRING,
  })
  originalId!: string;

  // Stores the data from external source
  @Column({
    type: DataType.JSONB,
    allowNull: true,
  })
  externalData!: TransactionsAttributes['externalData'];

  @MoneyField()
  declare commissionRate: Money;

  @MoneyField()
  declare refCommissionRate: Money;

  @MoneyField()
  declare cashbackAmount: Money;

  // Metadata only: no balance, statistics, tracker or budget-plan path reads these. What the user spent in a
  // foreign currency, with its ISO 4217 code. Both hold a value or both stay null.
  @MoneyField({ allowNull: true })
  declare originalAmount: Money | null;

  @ForeignKey(() => Currencies)
  @Column({ allowNull: true, defaultValue: null, type: DataType.STRING(CURRENCY_CODE_MAX_LENGTH) })
  originalCurrencyCode!: string | null;

  // Represents if the transaction refunds another tx, or is being refunded by other. Added only for
  // optimization purposes. All the related refund information is tored in the "RefundTransactions"
  // table
  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  })
  refundLinked!: boolean;

  // `defaultValue` is required here, not just in SQL: backup restore rejects an archive that
  // omits a NOT NULL column unless the model supplies a default.
  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  })
  declare isPlanned: boolean;

  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  })
  declare excludeFromStats: boolean;

  // `references` instead of `@ForeignKey`: a second foreign key to Accounts would make the
  // `account` association ambiguous.
  @Column({
    allowNull: true,
    type: DataType.UUID,
    references: { model: 'Accounts', key: 'id' },
    onDelete: 'SET NULL',
  })
  linkedAssetId!: RecordId | null;

  @Column({ allowNull: false, type: DataType.BOOLEAN, defaultValue: false })
  declare excludeFromAssetTotals: boolean;

  @Column({ allowNull: false, type: DataType.BOOLEAN, defaultValue: true })
  declare countPrincipalAsSpending: boolean;

  @MoneyField({ allowNull: true })
  declare interestAmount: Money | null;

  // Metadata about how this transaction was categorized (manual, ai, user_rule, subscription_rule, payee_rule)
  @Column({
    type: DataType.JSONB,
    allowNull: true,
  })
  categorizationMeta!: CategorizationMeta | null;

  @ForeignKey(() => Payees)
  @Column({ allowNull: true, type: DataType.UUID })
  payeeId!: RecordId | null;

  @BelongsTo(() => Payees)
  payee!: Payees;

  // True when the user explicitly assigned or cleared payeeId; both the inline
  // sync-time extraction and the post-sync note fuzzy backfill skip rows with
  // this flag set so manual overrides survive resyncs.
  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  })
  payeeLocked!: boolean;

  @Column({ allowNull: true, type: DataType.UUID })
  mergedIntoId!: RecordId | null;

  // Set on the extra rows of a multi-account payment. No `@ForeignKey`, same as
  // `mergedIntoId`: backup restore relinks it through the registry's self-ref pass.
  @Column({ allowNull: true, type: DataType.UUID })
  paymentParentId!: RecordId | null;

  // The row's share in the main row's currency; null when both currencies match.
  @MoneyField({ allowNull: true })
  declare paymentAmount: Money | null;

  // A linked row's own values from before the link, restored on unlink. Null on rows the payment created.
  @Column({ allowNull: true, type: DataType.JSONB })
  paymentLinkSnapshot!: PaymentLinkSnapshot | null;

  // Required whenever `deletedAt` is set (DB CHECK): 'trash' for user deletes, 'reconciliation' for rows it hid.
  @Column({ allowNull: true, type: DataType.STRING(20) })
  deletionReason!: TransactionDeletionReason | null;

  // Managed by Sequelize (timestamps: true)
  declare createdAt: Date;
  declare updatedAt: Date;
  declare deletedAt: Date | null;

  @BeforeCreate
  @BeforeUpdate
  static validateTransferRelatedFields(instance: Transactions) {
    const { transferNature, transferId, refAmount, refCurrencyCode } = instance;

    switch (transferNature) {
      case TRANSACTION_TRANSFER_NATURE.common_transfer:
      case TRANSACTION_TRANSFER_NATURE.transfer_to_loan: {
        // Loan payments are two-leg transfers between user-owned Accounts, so they
        // need the same paired-row fields as common_transfer; the distinct nature
        // exists only so reporting can isolate loan payments without an account join.
        const requiredFields = [transferId, refCurrencyCode, refAmount];
        if (requiredFields.some((item) => item === undefined)) {
          throw new ValidationError({
            message: `All these fields should be passed (${requiredFields}) for transfer transaction.`,
          });
        }
        return;
      }
      case TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio:
      case TRANSACTION_TRANSFER_NATURE.transfer_to_venture: {
        // Single-leg transfer: no paired transferId, but ref fields must still be set so
        // downstream aggregations can find the row. `refAmount == null` matches both null
        // and undefined returned by the Money getter when the underlying value is null.
        if (!refCurrencyCode || refAmount == null) {
          throw new ValidationError({
            message: t({ key: 'transactions.refFieldsRequiredForTransferToPortfolio' }),
          });
        }
        return;
      }
      case TRANSACTION_TRANSFER_NATURE.not_transfer:
      case TRANSACTION_TRANSFER_NATURE.transfer_out_wallet:
        return;
      default: {
        // oxlint-disable-next-line no-underscore-dangle
        const _exhaustiveCheck: never = transferNature;
        throw new Error(`Unhandled transferNature in validateTransferRelatedFields: ${_exhaustiveCheck}`);
      }
    }
  }

  /**
   * Vehicle- and asset-account write invariant — enforced at the lowest funnel every
   * transaction write passes through.
   *
   * A vehicle is a regular `Accounts` row (accountCategory: 'vehicle') whose
   * balance is owned by the lazy-depreciation model plus manual overrides. Its
   * value may ONLY change through the override flow, which records a
   * `transfer_out_wallet` row AND keeps `Vehicle.valueAnchor` in sync. Any other
   * transaction (income/expense, transfers in or out, transfer-to-portfolio or
   * -venture) would move `Account.currentBalance` without touching the anchor —
   * so the next lazy refresh recomputes from the stale anchor and silently
   * discards the change. That is data loss, not just a confusing UI state.
   *
   * Rejecting every other nature here covers every path
   * that creates or moves a transaction row: the manage-transaction UI, MCP
   * tools, bank sync, CSV import, direct API calls and any future endpoint all
   * funnel through this model (bulk updates skip it). The override path passes: it
   * IS a `transfer_out_wallet`. (Note: a vehicle's `currentBalance` can also move
   * WITHOUT a transaction row — via `accountsService.updateAccount` — so that
   * path is guarded separately in the service; this hook is not the whole story.)
   *
   * A value-tracked account (an asset) holds only its valuations.
   */
  @BeforeCreate
  @BeforeUpdate
  static async enforceManagedValueInvariant(instance: Transactions) {
    const account = await Accounts.findByPk(instance.accountId, {
      attributes: ['accountCategory'],
    });
    // FK validation rejects orphan rows.
    if (!account) return;

    if (
      account.accountCategory === ACCOUNT_CATEGORIES.vehicle &&
      instance.transferNature !== TRANSACTION_TRANSFER_NATURE.transfer_out_wallet
    ) {
      throw new ValidationError({ message: t({ key: 'transactions.vehicleAccountReadonly' }) });
    }

    if (
      isValueTrackedCategory({ category: account.accountCategory }) &&
      !getValuationTarget({ transaction: instance })
    ) {
      throw new ValidationError({ message: t({ key: 'transactions.assetAccountReadonly' }) });
    }
  }

  /** Only a standalone income or expense can be about an asset. Bulk updates skip this hook and must null the link and the flag themselves. */
  @BeforeCreate
  @BeforeUpdate
  static clearLinkedAsset(instance: Transactions) {
    if (
      instance.linkedAssetId &&
      (instance.transferNature !== TRANSACTION_TRANSFER_NATURE.not_transfer || instance.paymentParentId)
    ) {
      instance.linkedAssetId = null;
    }
    if (instance.linkedAssetId === null && instance.excludeFromAssetTotals) instance.excludeFromAssetTotals = false;
  }

  /** Bulk updates skip this hook and must reset the flag themselves. */
  @BeforeCreate
  @BeforeUpdate
  static resetCountPrincipalAsSpending(instance: Transactions) {
    const isLoanCashLeg =
      instance.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan &&
      instance.transactionType === TRANSACTION_TYPES.expense;
    if (!isLoanCashLeg && instance.countPrincipalAsSpending === false) instance.countPrincipalAsSpending = true;
  }

  /** Bulk updates skip this hook and must clear the interest themselves. */
  @BeforeCreate
  @BeforeUpdate
  static clearInterestOffLoanLeg(instance: Transactions) {
    const isLoanLeg =
      instance.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan &&
      instance.transactionType === TRANSACTION_TYPES.income;
    if (!isLoanLeg && instance.interestAmount !== null && instance.interestAmount !== undefined) {
      instance.interestAmount = null;
    }
  }

  /**
   * Loan-account write invariant. A managed loan (accountCategory 'loan' with a
   * `LoanDetails` sidecar) accepts exactly one write: the INCOME leg of a
   * `transfer_to_loan` payment, already overpay-checked by
   * `assertLoanPaymentAllowed`. Anything else would move the balance while
   * staying invisible to `recomputeLoanBalance` (which sums only income legs),
   * corrupting the payoff projection. Loan-category accounts WITHOUT a sidecar
   * stay unrestricted. Enforced at the model so every write path (UI, MCP,
   * bank sync, CSV import, direct API) funnels through it.
   */
  @BeforeCreate
  @BeforeUpdate
  static async enforceLoanAccountInvariant(instance: Transactions) {
    // Only the income leg short-circuits. The expense-side leg of the same pair
    // must NOT: it belongs on the cash account, and landing on the loan account
    // would move the balance invisibly to the recompute (income legs only).
    if (
      instance.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan &&
      instance.transactionType === TRANSACTION_TYPES.income
    ) {
      return;
    }

    const account = await Accounts.findByPk(instance.accountId, {
      attributes: ['accountCategory'],
    });
    // Orphan accountIds are rejected by FK validation; only loans are locked down here.
    if (account?.accountCategory !== ACCOUNT_CATEGORIES.loan) return;

    // Enforcement applies only to managed loans; the sidecar lookup runs solely
    // for loan-category accounts, keeping it off the hot path of ordinary writes.
    const loanDetails = await LoanDetails.findOne({
      where: { accountId: instance.accountId },
      attributes: ['id'],
    });
    if (!loanDetails) return;

    throw new ValidationError({
      message: t({ key: 'transactions.loanAccountReadonly' }),
    });
  }

  // Lazy-imported to avoid a model→service import cycle (same approach as the
  // vehicle anchor reconcile hook). recomputeLoanBalance no-ops for non-loan
  // accounts, so callers only need the cheap transfer-nature gate.
  private static async triggerLoanBalanceRecompute(accountId: string): Promise<void> {
    const { recomputeLoanBalance } = await import('@services/loans/recompute-loan-balance.service');
    await recomputeLoanBalance({ loanAccountId: accountId });
  }

  /**
   * True when a manual row sits on a bank account, whose balance the bank owns, so the caller skips
   * its own writes. Times before the account's seam schedule its rebuild, for bank rows too.
   * Lazy-imported to avoid a model→service cycle.
   */
  private static async isBalanceOwnedByBank({
    accountId,
    accountType,
    times,
    excludeTransactionId,
  }: {
    accountId: string;
    accountType: ACCOUNT_TYPES;
    times: Date[];
    excludeTransactionId?: string;
  }): Promise<boolean> {
    const { schedulePreSeamRebuild } = await import('@services/balances/revalue-balance-history.service');
    const isBankAccount = await schedulePreSeamRebuild({ accountId, times, excludeTransactionId });
    return isBankAccount && accountType === ACCOUNT_TYPES.system;
  }

  /**
   * A manual row moving between accounts when at least one side is a bank account: each manual
   * side moves its own balance, a bank side only rebuilds its days before the seam.
   * False when neither side is a bank account.
   */
  private static async applyMoveTouchingBankAccount({
    newData,
    prevData,
  }: {
    newData: Transactions;
    prevData: Transactions;
  }): Promise<boolean> {
    if (newData.accountType !== ACCOUNT_TYPES.system) return false;

    const leavesBankAccount = await Transactions.isBalanceOwnedByBank({
      accountId: prevData.accountId,
      accountType: prevData.accountType,
      times: [prevData.time],
    });
    const entersBankAccount = await Transactions.isBalanceOwnedByBank({
      accountId: newData.accountId,
      accountType: newData.accountType,
      times: [newData.time],
    });
    if (!leavesBankAccount && !entersBankAccount) return false;

    if (!leavesBankAccount) {
      await updateAccountBalanceForChangedTx({
        accountId: prevData.accountId,
        prevAmount: prevData.amount,
        transactionType: prevData.transactionType,
      });
      await Balances.handleTransactionChange({ data: prevData, isDelete: true });
    }
    if (!entersBankAccount) {
      await updateAccountBalanceForChangedTx({
        accountId: newData.accountId,
        amount: newData.amount,
        transactionType: newData.transactionType,
      });
      await Balances.handleTransactionChange({ data: newData });
    }
    return true;
  }

  @AfterCreate
  static async updateAccountBalanceAfterCreate(instance: Transactions) {
    const { accountType, accountId, amount, transactionType } = instance;

    // A planned row records money that hasn't moved yet.
    if (instance.isPlanned) return;

    if (await Transactions.isBalanceOwnedByBank({ accountId, accountType, times: [instance.time] })) {
      return;
    }

    if (accountType === ACCOUNT_TYPES.system) {
      await updateAccountBalanceForChangedTx({
        accountId,
        amount,
        transactionType,
      });
    }

    await Balances.handleTransactionChange({ data: instance });
    // Gate on the nature to keep the recompute off the non-loan hot path.
    if (instance.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan) {
      await Transactions.triggerLoanBalanceRecompute(instance.accountId);
    }
  }

  /**
   * Balance effect of an `isPlanned` flip: becoming real applies the amount exactly as
   * `@AfterCreate` does, going back to planned withdraws it exactly as `@BeforeDestroy`
   * does. The reverse works off `prevData` — the money sat on the pre-update account.
   */
  private static async applyPlannedFlipBalanceChange({
    newData,
    prevData,
    becameReal,
  }: {
    newData: Transactions;
    prevData: Transactions;
    becameReal: boolean;
  }): Promise<void> {
    if (becameReal) {
      if (
        await Transactions.isBalanceOwnedByBank({
          accountId: newData.accountId,
          accountType: newData.accountType,
          times: [newData.time],
        })
      ) {
        return;
      }

      if (newData.accountType === ACCOUNT_TYPES.system) {
        await updateAccountBalanceForChangedTx({
          accountId: newData.accountId,
          amount: newData.amount,
          transactionType: newData.transactionType,
        });
      }

      await Balances.handleTransactionChange({ data: newData });
      return;
    }

    if (
      await Transactions.isBalanceOwnedByBank({
        accountId: prevData.accountId,
        accountType: prevData.accountType,
        times: [prevData.time],
        excludeTransactionId: newData.id,
      })
    ) {
      return;
    }

    if (prevData.accountType === ACCOUNT_TYPES.system) {
      await updateAccountBalanceForChangedTx({
        accountId: prevData.accountId,
        prevAmount: prevData.amount,
        transactionType: prevData.transactionType,
        // The row survives the flip, so the ledger-boundary lookup has to be told to
        // ignore it the same way a delete would.
        removedTransactionId: newData.id,
      });
    }

    await Balances.handleTransactionChange({ data: prevData, isDelete: true });
  }

  @AfterUpdate
  static async updateAccountBalanceAfterUpdate(instance: Transactions) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const newData: Transactions = (instance as any).dataValues;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const prevData: Transactions = (instance as any)._previousDataValues;

    // Must run while the money fields are still raw decimal strings — the conversion below
    // replaces them with Money instances, which no longer compare by value.
    if (!hasBalanceRelevantChange({ next: newData, prev: prevData })) return;

    // dataValues/previousDataValues are raw DB values (decimal strings), not Money.
    // Convert in-place so downstream code that expects Money objects works correctly.
    const MONEY_FIELDS = ['amount', 'refAmount', 'commissionRate', 'refCommissionRate', 'cashbackAmount'] as const;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const newRaw = newData as any,
      prevRaw = prevData as any;
    for (const field of MONEY_FIELDS) {
      newRaw[field] = Money.fromDecimal(newRaw[field]);
      prevRaw[field] = Money.fromDecimal(prevRaw[field]);
    }

    const wasPlanned = Boolean(prevData.isPlanned);
    const isPlanned = Boolean(newData.isPlanned);

    if (wasPlanned !== isPlanned) {
      await Transactions.applyPlannedFlipBalanceChange({ newData, prevData, becameReal: wasPlanned });
      return;
    }

    // Editing a planned row moves nothing: the money still hasn't happened.
    if (isPlanned) return;

    const isAccountChanged = newData.accountId !== prevData.accountId;

    if (isAccountChanged) {
      if (await Transactions.applyMoveTouchingBankAccount({ newData, prevData })) return;
    } else if (
      await Transactions.isBalanceOwnedByBank({
        accountId: newData.accountId,
        accountType: newData.accountType,
        times: [prevData.time, newData.time],
      })
    ) {
      return;
    }

    if (newData.accountType === ACCOUNT_TYPES.system) {
      if (isAccountChanged) {
        // Update old tx
        await updateAccountBalanceForChangedTx({
          accountId: prevData.accountId,
          prevAmount: prevData.amount,
          transactionType: prevData.transactionType,
        });

        // Update new tx
        await updateAccountBalanceForChangedTx({
          accountId: newData.accountId,
          amount: newData.amount,
          transactionType: newData.transactionType,
        });
      } else {
        await updateAccountBalanceForChangedTx({
          accountId: newData.accountId,
          amount: newData.amount,
          prevAmount: prevData.amount,
          transactionType: newData.transactionType,
          prevTransactionType: prevData.transactionType,
        });
      }
    }

    const originalData = {
      accountId: prevData.accountId,
      amount: prevData.amount,
      refAmount: prevData.refAmount,
      time: prevData.time,
      transactionType: prevData.transactionType,
      currencyCode: prevData.currencyCode,
    } as Transactions;

    await Balances.handleTransactionChange({
      data: newData,
      prevData: originalData,
    });

    // Either side of the edit may be a loan-transfer leg (amount/date edits, or
    // a leg moving onto/off a loan account). Non-loan edits skip entirely.
    if (
      newData.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan ||
      prevData.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan
    ) {
      await Transactions.triggerLoanBalanceRecompute(newData.accountId);
      if (newData.accountId !== prevData.accountId) {
        await Transactions.triggerLoanBalanceRecompute(prevData.accountId);
      }
    }
  }

  /**
   * Re-applies the balance effect of a trashed row once its `deletedAt` is cleared,
   * the same way creating it did.
   */
  static async applyRestoredBalance(instance: Transactions) {
    await Transactions.updateAccountBalanceAfterCreate(instance);
    await Transactions.reconcileVehicleAnchorOnDelete(instance);
  }

  @BeforeDestroy
  static async updateAccountBalanceBeforeDestroy(instance: Transactions) {
    const { accountType, accountId, amount, transactionType } = instance;

    // Planned rows never moved a balance, so there is nothing to take back. A row that is
    // already soft-deleted had its balance taken back then. Group bookkeeping below still
    // has to run so groups keep auto-dissolving.
    if (
      !instance.isPlanned &&
      !instance.deletedAt &&
      !(await Transactions.isBalanceOwnedByBank({
        accountId,
        accountType,
        times: [instance.time],
        excludeTransactionId: instance.id,
      }))
    ) {
      if (accountType === ACCOUNT_TYPES.system) {
        await updateAccountBalanceForChangedTx({
          accountId,
          prevAmount: amount,
          transactionType,
          removedTransactionId: instance.id,
        });
      }

      await Balances.handleTransactionChange({ data: instance, isDelete: true });
    }

    // Capture group membership BEFORE CASCADE deletes the join rows.
    // Stored on the instance so @AfterDestroy can check only the affected groups.
    const groupItems = await TransactionGroupItems.findAll({
      where: { transactionId: instance.id },
      attributes: ['groupId'],
      raw: true,
    });
    // oxlint-disable-next-line no-underscore-dangle
    (instance as unknown as Record<string, unknown>)._affectedGroupIds = groupItems.map((item) => item.groupId);
  }

  @AfterDestroy
  static async reconcileVehicleAnchorOnDelete(instance: Transactions) {
    // When a balance-adjustment ("transfer_out_wallet") tx on a vehicle account
    // is deleted, the user's manual override is being undone. Re-derive the
    // vehicle's depreciation anchor by walking the REMAINING overrides forward
    // from purchase. The flat Account.currentBalance decremented by
    // BeforeDestroy is not the right anchor value — once the override chain has
    // more than one entry, the prior override's post-tx value depends on the
    // curve between it and the deleted one, not on a flat subtraction.
    if (instance.transferNature !== TRANSACTION_TRANSFER_NATURE.transfer_out_wallet) return;

    const account = await Accounts.findByPk(instance.accountId);
    if (!account || account.accountCategory !== ACCOUNT_CATEGORIES.vehicle) return;

    // Lazy-imported to avoid circular dep (Vehicles model is in the same model layer).
    const { default: Vehicles } = await import('@models/vehicles.model');
    const vehicle = await Vehicles.findOne({ where: { accountId: instance.accountId } });
    if (!vehicle) return;

    const { reconstructVehicleAnchor } = await import('@services/vehicles/reconstruct-vehicle-anchor');
    const reconstructed = await reconstructVehicleAnchor({ vehicle });

    if (reconstructed.hasOverrides) {
      await vehicle.update({
        valueAnchor: reconstructed.value,
        valueAnchorDate: reconstructed.date,
        valueLastComputedAt: null,
      });
    } else {
      await vehicle.update({
        valueAnchor: null,
        valueAnchorDate: null,
        valueLastComputedAt: null,
      });
    }

    // Recompute synchronously so the response (and any immediate cache refetch)
    // reflects today's curve-derived value, not the BeforeDestroy intermediate.
    const { refreshVehicleValueIfStale } = await import('@services/vehicles/refresh-vehicle-value.service');
    await refreshVehicleValueIfStale({ vehicleId: vehicle.id, force: true });
  }

  @AfterDestroy
  static async recomputeLoanBalanceAfterDestroy(instance: Transactions) {
    // Runs after the row is gone so the deleted leg is excluded from the
    // post-anchor sum. Gated on the nature so non-loan deletes skip the lookup.
    if (instance.transferNature !== TRANSACTION_TRANSFER_NATURE.transfer_to_loan) return;
    await Transactions.triggerLoanBalanceRecompute(instance.accountId);
  }

  @AfterDestroy
  static async autoDissolveEmptyGroups(instance: Transactions) {
    // After CASCADE removes the join row, check only the groups this transaction belonged to.
    // oxlint-disable-next-line no-underscore-dangle
    const affectedGroupIds = (instance as unknown as Record<string, unknown>)._affectedGroupIds as string[] | undefined;

    if (!affectedGroupIds || affectedGroupIds.length === 0) return;

    await dissolveUndersizedGroups({ groupIds: affectedGroupIds });
  }
}

function buildTransferCondition(filter: FILTER_OPERATION | undefined): Record<string, unknown> | null {
  if (filter === FILTER_OPERATION.exclude) return { transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer };
  if (filter === FILTER_OPERATION.only)
    return { transferNature: { [Op.ne]: TRANSACTION_TRANSFER_NATURE.not_transfer } };
  return null;
}

/**
 * Builds the ORDER BY clause for `findWithFilters`. Name-based sorts resolve the
 * related record's name via a correlated subquery instead of a JOIN so the result
 * shape stays identical regardless of sort field. `NULLS LAST` keeps rows without
 * the related record (e.g. no payee assigned) at the bottom in both directions.
 * `time` + `id` act as stable tie-breakers so pagination never duplicates rows.
 */
export function buildOrderClause({
  sortBy,
  order,
}: {
  sortBy: TRANSACTION_SORT_FIELD | undefined;
  order: SORT_DIRECTIONS;
}): Order {
  if (!sortBy || sortBy === TRANSACTION_SORT_FIELD.time) {
    return [
      ['time', order],
      ['id', order],
    ];
  }

  const sortExpressions: Record<Exclude<TRANSACTION_SORT_FIELD, TRANSACTION_SORT_FIELD.time>, string> = {
    [TRANSACTION_SORT_FIELD.refAmount]: '"Transactions"."refAmount"',
    [TRANSACTION_SORT_FIELD.accountName]:
      '(SELECT "name" FROM "Accounts" WHERE "Accounts"."id" = "Transactions"."accountId")',
    [TRANSACTION_SORT_FIELD.categoryName]:
      '(SELECT "name" FROM "Categories" WHERE "Categories"."id" = "Transactions"."categoryId")',
    [TRANSACTION_SORT_FIELD.payeeName]: '(SELECT "name" FROM "Payees" WHERE "Payees"."id" = "Transactions"."payeeId")',
    // NULLIF: notes saved as an empty string must land with the NULL ones, not first.
    [TRANSACTION_SORT_FIELD.note]: `NULLIF("Transactions"."note", '')`,
    [TRANSACTION_SORT_FIELD.categorizationSource]: `("Transactions"."categorizationMeta"->>'source')`,
    [TRANSACTION_SORT_FIELD.createdAt]: '"Transactions"."createdAt"',
  };

  // `order` is a validated SORT_DIRECTIONS enum value ('ASC'/'DESC') — safe to interpolate.
  return [
    literal(`${sortExpressions[sortBy]} ${order} NULLS LAST`),
    ['time', SORT_DIRECTIONS.desc],
    ['id', SORT_DIRECTIONS.desc],
  ];
}

function buildRefundCondition(filter: FILTER_OPERATION | undefined): Record<string, unknown> | null {
  if (filter === FILTER_OPERATION.exclude) return { refundLinked: false };
  if (filter === FILTER_OPERATION.only) return { refundLinked: true };
  return null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Ids are interpolated into raw SQL, so the UUID check is what keeps it injection-safe.
function toSqlIdList({ ids, paramName }: { ids: string[]; paramName: string }) {
  if (ids.some((id) => !UUID_PATTERN.test(id))) {
    throw new ValidationError({ message: `"${paramName}" must contain valid record ids` });
  }
  return ids.map((id) => `'${id}'`).join(', ');
}

// Correlated subqueries instead of a required include: an include can't express "in none",
// and joining the junction table would duplicate rows matching several ids.
function buildNoneOrAnyJunctionCondition({
  ids,
  paramName,
  junctionTable,
  alias,
  column,
  allowNone = true,
}: {
  ids: string[];
  paramName: string;
  junctionTable: string;
  alias: string;
  column: string;
  allowNone?: boolean;
}) {
  const idList = toSqlIdList({ ids, paramName });
  const junction = `SELECT 1 FROM "${junctionTable}" ${alias} WHERE ${alias}."transactionId" = "Transactions"."id"`;
  const inNone = `NOT EXISTS (${junction})`;
  if (!ids.length) return literal(inNone);
  const inAny = `EXISTS (${junction} AND ${alias}."${column}" IN (${idList}))`;
  return literal(allowNone ? `(${inNone} OR ${inAny})` : inAny);
}

/**
 * A row matches when one of its legs passes every category and tag filter: the primary leg (while
 * the splits leave part of the native `amount` over) or a split leg, tagged with the transaction's
 * tags plus its own. Must agree with `legMatchesFilters`; transaction-level tag exclusion is applied apart.
 */
function buildMatchingLegCondition({
  categoryIds,
  tagIds,
  includeUntagged,
  excludedTagIds,
}: {
  categoryIds?: string[];
  tagIds: string[];
  includeUntagged: boolean;
  excludedTagIds?: string[];
}) {
  const categoryList = categoryIds?.length ? toSqlIdList({ ids: categoryIds, paramName: 'categoryIds' }) : null;
  const tagList = tagIds.length ? toSqlIdList({ ids: tagIds, paramName: 'tagIds' }) : null;
  const excludedList = excludedTagIds?.length
    ? toSqlIdList({ ids: excludedTagIds, paramName: 'excludedTagIds' })
    : null;

  const txTags = `SELECT 1 FROM "TransactionTags" lt WHERE lt."transactionId" = "Transactions"."id"`;
  const splitTags = `SELECT 1 FROM "TransactionSplitTags" lst WHERE lst."splitId" = ls."id"`;
  const tagMatch = ({ onSplit }: { onSplit: boolean }) => {
    const anyOf: string[] = [];
    if (tagList) {
      anyOf.push(`EXISTS (${txTags} AND lt."tagId" IN (${tagList}))`);
      if (onSplit) anyOf.push(`EXISTS (${splitTags} AND lst."tagId" IN (${tagList}))`);
    }
    if (includeUntagged) {
      anyOf.push(onSplit ? `(NOT EXISTS (${txTags}) AND NOT EXISTS (${splitTags}))` : `NOT EXISTS (${txTags})`);
    }
    return anyOf.length ? `(${anyOf.join(' OR ')})` : null;
  };

  const primaryLeg = [
    `(NOT EXISTS (SELECT 1 FROM "TransactionSplits" ps WHERE ps."transactionId" = "Transactions"."id")
      OR "Transactions"."amount" > (SELECT SUM(ps."amount") FROM "TransactionSplits" ps WHERE ps."transactionId" = "Transactions"."id"))`,
    categoryList && `"Transactions"."categoryId" IN (${categoryList})`,
    tagMatch({ onSplit: false }),
  ].filter(Boolean);
  const splitLeg = [
    `ls."transactionId" = "Transactions"."id"`,
    categoryList && `ls."categoryId" IN (${categoryList})`,
    tagMatch({ onSplit: true }),
    excludedList && `NOT EXISTS (${splitTags} AND lst."tagId" IN (${excludedList}))`,
  ].filter(Boolean);

  return literal(
    `((${primaryLeg.join(' AND ')}) OR EXISTS (SELECT 1 FROM "TransactionSplits" ls WHERE ${splitLeg.join(' AND ')}))`,
  );
}

// A row linked to `keepLinksWith` stays even when it also has links to other transactions.
function noLinksOrLinkedToSql({
  column,
  otherColumn,
  keepLinksWith,
}: {
  column: 'originalTxId' | 'refundTxId';
  otherColumn: 'originalTxId' | 'refundTxId';
  keepLinksWith?: string;
}) {
  const links = `SELECT 1 FROM "RefundTransactions" rt WHERE rt."${column}" = "Transactions"."id"
    AND ${liveOrExternalTransactionSql({ idColumnSql: `rt."${otherColumn}"` })}`;
  const noLinks = `NOT EXISTS (${links})`;
  if (!keepLinksWith) return noLinks;
  if (!UUID_PATTERN.test(keepLinksWith)) {
    throw new ValidationError({ message: '"keepRefundsForTxId" must be a valid record id' });
  }
  return `(${noLinks} OR EXISTS (${links} AND rt."${otherColumn}" = '${keepLinksWith}'))`;
}

// `refundLinked` can't express this filter: it is true for BOTH sides of a link, while
// only the refund side is barred from being linked again.
function notARefundSql({ keepLinksWith }: { keepLinksWith?: string }) {
  return noLinksOrLinkedToSql({ column: 'refundTxId', otherColumn: 'originalTxId', keepLinksWith });
}

function notRefundedSql({ keepLinksWith }: { keepLinksWith?: string }) {
  return noLinksOrLinkedToSql({ column: 'originalTxId', otherColumn: 'refundTxId', keepLinksWith });
}

// Rows before the pivot day, and same-day expenses, are candidate originals and must not already
// be a refund; everything else is a candidate refund and must not already be refunded.
// `:refundPivotFrom` / `:refundPivotTo` are bound through the query's replacements.
function buildRefundPivotCondition({ pivotTxId }: { pivotTxId?: string }) {
  const isOriginal = `"Transactions"."time" < :refundPivotFrom OR ("Transactions"."time" <= :refundPivotTo AND "Transactions"."transactionType" = '${TRANSACTION_TYPES.expense}')`;
  return literal(
    `CASE WHEN ${isOriginal} THEN ${notARefundSql({ keepLinksWith: pivotTxId })} ELSE ${notRefundedSql({ keepLinksWith: pivotTxId })} END`,
  );
}

function buildExcludePaymentLegsCondition({ mainAccountIds }: { mainAccountIds: string[] }) {
  const ids = toSqlIdList({ ids: mainAccountIds, paramName: 'accountIds' });
  return literal(
    `("Transactions"."paymentParentId" IS NULL OR NOT EXISTS (SELECT 1 FROM "Transactions" pm WHERE pm."id" = "Transactions"."paymentParentId" AND pm."deletedAt" IS NULL AND pm."accountId" IN (${ids})))`,
  );
}

const HAS_ATTACHMENTS_SQL = `EXISTS (SELECT 1 FROM "TransactionAttachments" ta WHERE ta."transactionId" = "Transactions"."id")`;

export const findWithFilters = async ({
  planned,
  access,
  completeness,
  balanceAdjustments,
  excludedAccounts = 'include',
  accountType,
  accountIds,
  excludeAccountIds,
  trackerIds,
  excludedTrackerIds,
  tagIds: requestedTagIds,
  excludedTagIds,
  order = SORT_DIRECTIONS.desc,
  sortBy,
  transferNatures,
  transactionType,
  fullShape,
  isRaw = false,
  excludeTransfer,
  excludeRefunds,
  excludeRefundTxs,
  keepRefundsForTxId,
  excludeRefundedTxs,
  refundPivotFrom,
  refundPivotTo,
  hasAttachment,
  excludePaymentLegsWithMainIn,
  transferFilter,
  refundFilter,
  startDate,
  endDate,
  amountGte,
  amountLte,
  refAmountGte,
  refAmountLte,
  categoryIds,
  excludedCategoryIds,
  payeeIds,
  noteSearch,
  search,
  attributes,
  categorizationSource,
  categorizedAt,
  batchId,
  linkedAssetId,
}: {
  /** How planned rows are treated. `{ visibleTo }` keeps other users' plans out while leaving the caller's own visible. */
  planned: PlannedPolicy;
  /** Row-visibility scope; `'pre-scoped'` when the caller narrowed the rows upstream. */
  access: WhereAccessPolicy;
  /** Result completeness. No default: every caller states whether it needs the full set. */
  completeness: CompletenessPolicy;
  /** Whether balance-adjustment rows (`externalData.balanceAdjustment`) count. No default. */
  balanceAdjustments: BalanceAdjustmentsPolicy;
  /** `'exclude'` INNER JOINs Accounts to drop rows on accounts flagged `excludeFromStats`. */
  excludedAccounts?: ExcludedAccountsPolicy;
  accountType?: ACCOUNT_TYPES;
  transactionType?: TRANSACTION_TYPES;
  accountIds?: string[];
  /** Filter: exclude transactions from these account IDs */
  excludeAccountIds?: string[];
  trackerIds?: string[];
  excludedTrackerIds?: string[];
  tagIds?: string[];
  excludedTagIds?: string[];
  order?: SORT_DIRECTIONS;
  /** Sort field; defaults to `time`. Name-based fields sort via correlated subqueries. */
  sortBy?: TRANSACTION_SORT_FIELD;
  /**
   * Exact set of transfer natures to include (e.g. `not_transfer` + selected transfer
   * kinds). When present, supersedes `transferFilter`/`excludeTransfer` — the caller
   * fully describes which natures it wants.
   */
  transferNatures?: TRANSACTION_TRANSFER_NATURE[];
  /** Adds splits, tags, groups and a `hasAttachments` flag. The flag costs an EXISTS
   *  subquery per row, so only client-facing reads ask for it. */
  fullShape?: boolean;
  isRaw?: boolean;
  excludeTransfer?: boolean;
  excludeRefunds?: boolean;
  /** Excludes the refund side of refund links — those rows can never be linked again.
   *  Originals that merely HAVE refunds stay (partial refunds are allowed). */
  excludeRefundTxs?: boolean;
  /** With `excludeRefundTxs`: keep refunds linked to this original, so an edit dialog
   *  can still list and deselect its own links. */
  keepRefundsForTxId?: string;
  /** Excludes the original side of refund links: a row picked as a refund can't also be
   *  an original (`validateRefundLinks` rejects refund-of-refund). */
  excludeRefundedTxs?: boolean;
  /** Local-day bounds of the transaction being linked (always both). Rows dated on or before
   *  that day are kept only if they can still be an original, later rows only if they can
   *  still be a refund; `keepRefundsForTxId` names the pivot tx so its own links don't count. */
  refundPivotFrom?: string;
  refundPivotTo?: string;
  /** Absent = both, `true` = only rows carrying attachments, `false` = only rows without. */
  hasAttachment?: boolean;
  /** Account ids: drops a multi-account payment's legs whose main row sits on one of
   *  them, leaving the main row to stand for the whole payment. */
  excludePaymentLegsWithMainIn?: string[];
  transferFilter?: FILTER_OPERATION;
  refundFilter?: FILTER_OPERATION;
  startDate?: string;
  endDate?: string;
  /** Filter: amount >= this value */
  amountGte?: Money;
  /** Filter: amount <= this value */
  amountLte?: Money;
  /** Filter: refAmount >= this value - for cross-currency matching */
  refAmountGte?: Money;
  /** Filter: refAmount <= this value - for cross-currency matching */
  refAmountLte?: Money;
  categoryIds?: string[];
  /**
   * Exclude rows whose main `categoryId` is one of these ids, matched literally; uncategorized rows and splits are kept.
   * Callers must pass descendants themselves (`getTransactions` expands them).
   */
  excludedCategoryIds?: string[];
  payeeIds?: string[];
  noteSearch?: string[]; // array of keywords
  /** Free-text search over note, payee name, tag names, and exact amount. Words are AND-ed, each matched case-insensitively. */
  search?: string;
  attributes?: (keyof Transactions)[];
  categorizationSource?: CATEGORIZATION_SOURCE;
  /** Exact `categorizationMeta.categorizedAt` stamp, which identifies one categorization run. */
  categorizedAt?: string;
  /** Filter to only transactions from one import batch (`externalData.importDetails.batchId`). */
  batchId?: string;
  linkedAssetId?: string;
}) => {
  const cap = capPolicy({ completeness });
  // Created before the first await so the stack still holds the frames of the site that
  // set the cap; only read when the result comes back full.
  const truncationProbe = cap ? new Error() : null;

  const queryInclude: Includeable[] = fullShape ? fullTransactionIncludes() : [];

  if (excludedAccounts === 'exclude') {
    queryInclude.push({ model: Accounts, where: { excludeFromStats: false }, attributes: [], required: true });
  }

  // New enum params take priority over legacy booleans
  const resolvedTransferFilter = transferFilter ?? (excludeTransfer ? FILTER_OPERATION.exclude : undefined);
  const resolvedRefundFilter = refundFilter ?? (excludeRefunds ? FILTER_OPERATION.exclude : undefined);

  // An explicit nature list fully describes which transferNature values to include,
  // so it replaces the coarse all/exclude/only condition.
  const transferCondition = transferNatures?.length
    ? { transferNature: { [Op.in]: transferNatures } }
    : buildTransferCondition(resolvedTransferFilter);
  const refundCondition = buildRefundCondition(resolvedRefundFilter);

  const whereClause: WhereOptions<Transactions> = {
    ...(access === 'pre-scoped' ? {} : { userId: access.creator }),
    ...removeUndefinedKeys({
      accountType,
      transactionType,
      linkedAssetId,
    }),
  };

  const pushAndCondition = (condition: WhereOptions<Transactions>) => {
    const andConditions = (whereClause[Op.and as unknown as string] as unknown[] | undefined) ?? [];
    andConditions.push(condition);
    whereClause[Op.and as unknown as string] = andConditions;
  };

  // When both filters are "only", use OR logic so the user can see
  // "refunds OR transfers" instead of the impossible "refunds AND transfers"
  if (
    transferCondition &&
    refundCondition &&
    resolvedTransferFilter === FILTER_OPERATION.only &&
    resolvedRefundFilter === FILTER_OPERATION.only
  ) {
    // Wrap in Op.and to avoid conflicting with category filter's Op.or
    pushAndCondition({ [Op.or]: [transferCondition, refundCondition] });
  } else {
    if (transferCondition) Object.assign(whereClause, transferCondition);
    if (refundCondition) Object.assign(whereClause, refundCondition);
  }

  if (excludeRefundTxs) {
    pushAndCondition(literal(notARefundSql({ keepLinksWith: keepRefundsForTxId })));
  }

  if (excludeRefundedTxs) {
    pushAndCondition(literal(notRefundedSql({})));
  }

  const refundPivotReplacements =
    refundPivotFrom && refundPivotTo
      ? { refundPivotFrom: new Date(refundPivotFrom), refundPivotTo: new Date(refundPivotTo) }
      : undefined;
  if (refundPivotReplacements) {
    pushAndCondition(buildRefundPivotCondition({ pivotTxId: keepRefundsForTxId }));
  }

  if (excludePaymentLegsWithMainIn?.length) {
    pushAndCondition(buildExcludePaymentLegsCondition({ mainAccountIds: excludePaymentLegsWithMainIn }));
  }

  if (hasAttachment !== undefined) {
    pushAndCondition(literal(`${hasAttachment ? '' : 'NOT '}${HAS_ATTACHMENTS_SQL}`));
  }

  if (payeeIds && payeeIds.length > 0) {
    const realPayeeIds = payeeIds.filter((id) => id !== BLANK_FILTER_VALUE);
    if (realPayeeIds.length === payeeIds.length) {
      whereClause.payeeId = { [Op.in]: realPayeeIds };
    } else {
      pushAndCondition({
        [Op.or]: [{ payeeId: null }, ...(realPayeeIds.length ? [{ payeeId: { [Op.in]: realPayeeIds } }] : [])],
      });
    }
  }

  if (accountIds && accountIds.length > 0) {
    whereClause.accountId = {
      [Op.in]: accountIds,
    };
  }

  if (excludeAccountIds && excludeAccountIds.length > 0) {
    whereClause.accountId = {
      ...(whereClause.accountId as object | undefined),
      [Op.notIn]: excludeAccountIds,
    };
  }

  if (startDate || endDate) {
    whereClause.time = {};
    if (startDate && endDate) {
      whereClause.time = {
        [Op.between]: [new Date(startDate), new Date(endDate)],
      };
    } else if (startDate) {
      whereClause.time[Op.gte] = new Date(startDate);
    } else if (endDate) {
      whereClause.time[Op.lte] = new Date(endDate);
    }
  }

  if (amountGte || amountLte) {
    whereClause.amount = {};
    if (amountGte && amountLte) {
      whereClause.amount = {
        [Op.between]: [toMoneyColumnValue({ money: amountGte }), toMoneyColumnValue({ money: amountLte })],
      };
    } else if (amountGte) {
      whereClause.amount[Op.gte] = toMoneyColumnValue({ money: amountGte });
    } else if (amountLte) {
      whereClause.amount[Op.lte] = toMoneyColumnValue({ money: amountLte });
    }
  }

  if (refAmountGte || refAmountLte) {
    whereClause.refAmount = {};
    if (refAmountGte && refAmountLte) {
      whereClause.refAmount = {
        [Op.between]: [toMoneyColumnValue({ money: refAmountGte }), toMoneyColumnValue({ money: refAmountLte })],
      };
    } else if (refAmountGte) {
      whereClause.refAmount[Op.gte] = toMoneyColumnValue({ money: refAmountGte });
    } else if (refAmountLte) {
      whereClause.refAmount[Op.lte] = toMoneyColumnValue({ money: refAmountLte });
    }
  }

  const hasBlankTracker = !!trackerIds?.includes(BLANK_FILTER_VALUE);
  if (hasBlankTracker) {
    pushAndCondition(
      buildNoneOrAnyJunctionCondition({
        ids: trackerIds!.filter((id) => id !== BLANK_FILTER_VALUE),
        paramName: 'trackerIds',
        junctionTable: 'TrackerTransactions',
        alias: 'bt',
        column: 'trackerId',
      }),
    );
  } else if (trackerIds?.length) {
    const trackerTransactionIds = await TrackerTransactions.findAll({
      attributes: ['transactionId'],
      where: {
        trackerId: { [Op.in]: trackerIds },
      },
      raw: true,
    }).then((results) => results.map((r) => r.transactionId));

    whereClause.id = {
      ...(whereClause.id as object),
      [Op.in]: trackerTransactionIds,
    };
  }

  if (excludedTrackerIds?.length) {
    const excludedTransactionIds = await TrackerTransactions.findAll({
      attributes: ['transactionId'],
      where: {
        trackerId: {
          [Op.in]: excludedTrackerIds,
        },
      },
      raw: true,
    }).then((results) => results.map((r) => r.transactionId));

    if (excludedTransactionIds.length > 0) {
      whereClause.id = {
        ...(whereClause.id as object),
        [Op.notIn]: excludedTransactionIds,
      };
    }
  }

  const hasBlankTag = !!requestedTagIds?.includes(BLANK_FILTER_VALUE);
  const tagIds = requestedTagIds?.filter((id) => id !== BLANK_FILTER_VALUE) ?? [];
  if (excludedTagIds?.length) {
    pushAndCondition(
      literal(
        `NOT EXISTS (SELECT 1 FROM "TransactionTags" xt WHERE xt."transactionId" = "Transactions"."id" AND xt."tagId" IN (${toSqlIdList({ ids: excludedTagIds, paramName: 'excludedTagIds' })}))`,
      ),
    );
  }
  if (excludedCategoryIds?.length) {
    pushAndCondition(
      literal(
        `("Transactions"."categoryId" IS NULL OR "Transactions"."categoryId" NOT IN (${toSqlIdList({ ids: excludedCategoryIds, paramName: 'excludedCategoryIds' })}))`,
      ),
    );
  }
  if (categoryIds?.length || tagIds.length || hasBlankTag || excludedTagIds?.length) {
    pushAndCondition(buildMatchingLegCondition({ categoryIds, tagIds, includeUntagged: hasBlankTag, excludedTagIds }));
  }

  // Free-text search: every word must match the note, the payee name, one of the tag names
  // (split tags included), or exact transaction amount / reference amount. Correlated subqueries
  // keep rows unique (a join on tags would duplicate them). Each word adds three subplans;
  // past ~6 words Postgres JIT-compiles the plan and a search takes seconds.
  const searchWords = [...new Set((search ?? '').split(/\s+/).filter(Boolean))].slice(0, 6);
  // Scoping the subqueries by owner lets them use the userId indexes instead of scanning every user's rows.
  const ownerScope = ({ alias }: { alias: string }) =>
    access === 'pre-scoped' ? '' : ` AND ${alias}."userId" = ${Number(access.creator)}`;
  for (const word of searchWords) {
    const pattern = Transactions.sequelize!.escape(`%${word.replace(/[\\%_]/g, '\\$&')}%`);
    const parsedAmount = parseSearchAmount({ term: word });
    const amountClause = parsedAmount
      ? (() => {
          const escapedAmount = Transactions.sequelize!.escape(toMoneyColumnValue({ money: parsedAmount }));
          return `\n        OR "Transactions"."amount" = ${escapedAmount}\n        OR "Transactions"."refAmount" = ${escapedAmount}`;
        })()
      : '';
    pushAndCondition(
      literal(`(
        "Transactions"."note" ILIKE ${pattern}
        OR EXISTS (SELECT 1 FROM "Payees" sp WHERE sp."id" = "Transactions"."payeeId" AND sp."name" ILIKE ${pattern}${ownerScope({ alias: 'sp' })})
        OR EXISTS (
          SELECT 1 FROM "TransactionTags" stt
          JOIN "Tags" st ON st."id" = stt."tagId"
          WHERE stt."transactionId" = "Transactions"."id" AND st."name" ILIKE ${pattern}${ownerScope({ alias: 'st' })}
        )
        OR EXISTS (
          SELECT 1 FROM "TransactionSplits" sps
          JOIN "TransactionSplitTags" spt ON spt."splitId" = sps."id"
          JOIN "Tags" spg ON spg."id" = spt."tagId"
          WHERE sps."transactionId" = "Transactions"."id" AND spg."name" ILIKE ${pattern}${ownerScope({ alias: 'spg' })}
        )${amountClause}
      )`),
    );
  }

  // Add note search condition if provided
  if (noteSearch && noteSearch.length > 0) {
    whereClause.note = {
      [Op.or]: noteSearch.map((term) => ({
        [Op.iLike]: `%${term}%`,
      })),
    };
  }

  // Op.and, never a bare key: the policy clauses must not collide with (or be clobbered
  // by) the caller's own keys and Op.or branches built above.
  for (const fragment of [plannedWhere({ policy: planned }), balanceAdjustmentsWhere({ policy: balanceAdjustments })]) {
    if (isEmptyFragment(fragment)) continue;

    const existingAnd = whereClause[Op.and as unknown as string] as unknown[] | undefined;
    whereClause[Op.and as unknown as string] = existingAnd ? [...existingAnd, fragment] : [fragment];
  }

  // Filter by categorization source (stored in JSONB field)
  if (categorizationSource) {
    whereClause['categorizationMeta.source'] = categorizationSource;
  }

  if (categorizedAt) {
    whereClause['categorizationMeta.categorizedAt'] = categorizedAt;
  }

  if (batchId) {
    // Must match the index expression in migration
    // 20251229000000-add-index-external-data-import-details exactly
    // (`"externalData"->'importDetails'->>'batchId'`) - Sequelize's dotted-key
    // shorthand compiles to `#>>` instead and would skip the index.
    const batchIdMatch = sequelizeWhere(literal(`"Transactions"."externalData"->'importDetails'->>'batchId'`), batchId);
    const existingAnd = whereClause[Op.and as unknown as string] as unknown[] | undefined;
    whereClause[Op.and as unknown as string] = existingAnd ? [...existingAnd, batchIdMatch] : [batchIdMatch];
  }
  const { limit, offset } = completenessToPagination({ completeness });

  const hasAttachmentsAttribute: ProjectionAlias = [literal(HAS_ATTACHMENTS_SQL), 'hasAttachments'];
  const resolvedAttributes: FindAttributeOptions | undefined = !fullShape
    ? attributes
    : attributes
      ? [...attributes, hasAttachmentsAttribute]
      : { include: [hasAttachmentsAttribute] };

  const transactions = await Transactions.findAll({
    include: queryInclude,
    where: whereClause,
    offset,
    limit,
    order: buildOrderClause({ sortBy, order }),
    raw: isRaw,
    attributes: resolvedAttributes,
    replacements: refundPivotReplacements,
  });

  // `info`, not `warn`: warn ships every occurrence to Sentry as its own event.
  if (cap && truncationProbe && cap.onTruncated === 'log' && transactions.length === cap.limit) {
    logger.info(`[findWithFilters] read hit its cap of ${cap.limit} rows, the result is likely truncated`, {
      cap: cap.limit,
      caller: callerFrame({ probe: truncationProbe, ignoreFile: __filename }),
      ...cap.context,
    });
  }

  return transactions;
};

export const getTransactionById = ({
  id,
  userId,
  include = [],
}: {
  id: string;
  userId: number;
  include?: Includeable[];
}): Promise<Transactions | null> => {
  return Transactions.findOne({
    where: { id, userId },
    include,
  });
};

export const getTransactionsByTransferId = ({
  transferId,
  accountIds,
  include = [],
}: {
  transferId: string;
  accountIds: string[];
  include?: Includeable[];
}) => {
  if (accountIds.length === 0) return Promise.resolve([] as Transactions[]);
  return Transactions.findAll({
    where: { transferId, accountId: { [Op.in]: accountIds } },
    include,
  });
};

export const getTransactionsByArrayOfField = async <T extends keyof TransactionModel>({
  fieldValues,
  fieldName,
  userId,
}: {
  fieldValues: TransactionModel[T][];
  fieldName: T;
  userId: number;
}) => {
  return Transactions.findAll({
    where: {
      [fieldName]: {
        [Op.in]: fieldValues,
      },
      userId,
    },
  });
};

type CreateTxRequiredParams = Pick<
  TransactionsAttributes,
  | 'amount'
  | 'refAmount'
  | 'userId'
  | 'transactionType'
  | 'paymentType'
  | 'accountId'
  | 'currencyCode'
  | 'accountType'
  | 'transferNature'
>;
type CreateTxOptionalParams = Partial<
  Pick<
    TransactionsAttributes,
    | 'note'
    | 'externalUrl'
    | 'externalReference'
    | 'location'
    | 'time'
    | 'categoryId'
    | 'refCurrencyCode'
    | 'transferId'
    | 'originalId'
    | 'externalData'
    | 'commissionRate'
    | 'refCommissionRate'
    | 'cashbackAmount'
    | 'categorizationMeta'
    | 'payeeId'
    | 'payeeLocked'
    | 'isPlanned'
    | 'excludeFromStats'
    | 'linkedAssetId'
    | 'originalAmount'
    | 'originalCurrencyCode'
    | 'paymentParentId'
    | 'paymentAmount'
    | 'interestAmount'
  >
>;

export type CreateTransactionPayload = CreateTxRequiredParams &
  CreateTxOptionalParams & {
    /** Owner of the account; its definition of the currency governs the native amounts. */
    definitionOwnerUserId: number;
  };

export const createTransaction = async ({ userId, definitionOwnerUserId, ...rest }: CreateTransactionPayload) => {
  const { amount, commissionRate, cashbackAmount, originalAmount, refAmount, refCommissionRate } = rest;
  const rounded = await roundTransactionMoney({
    values: { amount, commissionRate, cashbackAmount, originalAmount, refAmount, refCommissionRate },
    userId,
    definitionOwnerUserId,
    currencyCode: rest.currencyCode,
    refCurrencyCode: rest.refCurrencyCode,
    originalCurrencyCode: rest.originalCurrencyCode,
  });

  const response = await Transactions.create({ userId, ...rest, ...rounded });

  return getTransactionById({
    id: response.get('id'),
    userId,
  });
};

export interface UpdateTransactionByIdParams {
  id: string;
  userId: number;
  /** Owner of the account; its definition of the currency governs the native amounts. Looked up when absent. */
  definitionOwnerUserId?: number;
  /** Whose definition of `originalCurrencyCode` rounds `originalAmount`: the caller. Defaults to `userId`. */
  originalCurrencyOwnerUserId?: number;
  amount?: Money;
  refAmount?: Money;
  note?: string | null;
  externalUrl?: string | null;
  externalReference?: string | null;
  location?: TransactionLocation | null;
  time?: Date;
  transactionType?: TRANSACTION_TYPES;
  paymentType?: PAYMENT_TYPES;
  accountId?: string;
  categoryId?: string;
  /** Moving a row between accounts moves it between account types; the hooks read this one. */
  accountType?: ACCOUNT_TYPES;
  currencyCode?: string;
  refCurrencyCode?: string;
  transferNature?: TRANSACTION_TRANSFER_NATURE;
  transferId?: string | null;
  refundLinked?: boolean;
  categorizationMeta?: CategorizationMeta | null;
  payeeId?: string | null;
  payeeLocked?: boolean;
  isPlanned?: boolean;
  excludeFromStats?: boolean;
  linkedAssetId?: string | null;
  excludeFromAssetTotals?: boolean;
  countPrincipalAsSpending?: boolean;
  interestAmount?: Money | null;
  originalAmount?: Money | null;
  originalCurrencyCode?: string | null;
  externalData?: TransactionsAttributes['externalData'];
  paymentParentId?: string | null;
  paymentAmount?: Money | null;
  paymentLinkSnapshot?: PaymentLinkSnapshot | null;
}

/**
 * Rounds the money fields of a single-row update. The currencies the fields are denominated in
 * come from the payload when it carries them, and from the stored row otherwise.
 */
const roundUpdatePayloadMoney = async ({
  id,
  userId,
  definitionOwnerUserId,
  originalCurrencyOwnerUserId = userId,
  payload,
}: {
  id: string;
  userId: number;
  definitionOwnerUserId?: number;
  originalCurrencyOwnerUserId?: number;
  payload: Omit<UpdateTransactionByIdParams, 'id' | 'userId' | 'definitionOwnerUserId' | 'originalCurrencyOwnerUserId'>;
}) => {
  const { amount, refAmount, originalAmount } = payload;

  if (amount === undefined && refAmount === undefined && (originalAmount === undefined || originalAmount === null)) {
    return {};
  }

  const needsStoredRow =
    payload.currencyCode === undefined ||
    (definitionOwnerUserId === undefined && payload.accountId === undefined) ||
    (refAmount !== undefined && payload.refCurrencyCode === undefined) ||
    (originalAmount !== undefined && originalAmount !== null && payload.originalCurrencyCode === undefined);

  const stored = needsStoredRow
    ? await Transactions.findOne({
        where: { id, userId },
        attributes: ['accountId', 'currencyCode', 'refCurrencyCode', 'originalCurrencyCode'],
        paranoid: false,
      })
    : null;

  const currencyCode = payload.currencyCode ?? stored?.currencyCode;

  const accountId = payload.accountId ?? stored?.accountId;
  const ownerUserId = definitionOwnerUserId ?? (accountId ? await getAccountOwnerUserId({ id: accountId }) : undefined);

  // No row and no currency: nothing to round against, and the update matches nothing anyway.
  if (!currencyCode || ownerUserId === undefined) return {};

  return roundTransactionMoney({
    values: { amount, refAmount, originalAmount },
    userId: originalCurrencyOwnerUserId,
    definitionOwnerUserId: ownerUserId,
    currencyCode,
    refCurrencyCode: payload.refCurrencyCode ?? stored?.refCurrencyCode,
    originalCurrencyCode: payload.originalCurrencyCode ?? stored?.originalCurrencyCode,
  });
};

export const updateTransactionById = async (
  { id, userId, definitionOwnerUserId, originalCurrencyOwnerUserId, ...payload }: UpdateTransactionByIdParams,
  {
    // For refunds we need to have an option to disable them. Otherwise there will be some kind of
    // deadlock - request stucks forever with no error message. TODO: consider removing this logic at all
    individualHooks = true,
  }: { individualHooks?: boolean } = {},
) => {
  const where = { id, userId };

  const rounded = await roundUpdatePayloadMoney({
    id,
    userId,
    definitionOwnerUserId,
    originalCurrencyOwnerUserId,
    payload,
  });

  await Transactions.update(removeUndefinedKeys({ ...payload, ...rounded }), {
    where,
    individualHooks,
  });

  // Return transactions exactly like that. Ading `returning: true` causes balances not being updated
  return getTransactionById({ id, userId }) as Promise<Transactions>;
};

export const updateTransactions = (
  payload: {
    amount?: Money;
    note?: string;
    time?: Date;
    transactionType?: TRANSACTION_TYPES;
    paymentType?: PAYMENT_TYPES;
    accountId?: string;
    categoryId?: string;
    accountType?: ACCOUNT_TYPES;
    currencyCode?: string;
    refCurrencyCode?: string;
    refundLinked?: boolean;
    payeeId?: string | null;
    payeeLocked?: boolean;
    excludeFromStats?: boolean;
    categorizationMeta?: CategorizationMeta | null;
  },
  where: Record<string, unknown> & { userId: number },
  {
    // For refunds we need to have an option to disable them. Otherwise there will be some kind of
    // deadlock - request stucks forever with no error message. TODO: consider removing this logic at all
    individualHooks = true,
  }: { individualHooks?: boolean } = {},
) => {
  return Transactions.update(removeUndefinedKeys(payload), {
    where,
    individualHooks,
  });
};

/**
 * `trash` soft-deletes the row into Trash; the destroy then runs without `force`, so the
 * destroy hooks still take the balance back.
 */
export const deleteTransactionById = async ({
  id,
  userId,
  trash = false,
}: {
  id: string;
  userId: number;
  trash?: boolean;
}) => {
  const tx = await getTransactionById({ id, userId });

  if (!tx) return true;

  if (!tx.isPlanned) {
    const account = await Accounts.findByPk(tx.accountId, { attributes: [...SEAM_ACCOUNT_ATTRIBUTES] });
    if (account) assertRowDeletableOnAccount({ account, transaction: tx });
  }

  if (trash) {
    await Transactions.update({ ...trashedWhere }, { where: { id, userId }, hooks: false });
  }

  return Transactions.destroy({
    where: { id, userId },
    // So that BeforeDestroy will be triggered
    individualHooks: true,
    force: !trash,
  });
};
