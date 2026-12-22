import { MAX_EXTERNAL_URL_LENGTH } from '@bt/shared/const/entity-external-url';
import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_STATUSES,
  ACCOUNT_TYPES,
  type AccountExternalData,
  type EntityLogoPayload,
  PAYMENT_TYPES,
  RecordId,
} from '@bt/shared/types';
import { CURRENCY_CODE_MAX_LENGTH } from '@common/lib/currency-code-columns';
import { roundMoneyValues } from '@common/lib/currency-precision';
import { IdColumn } from '@common/types/id-column';
import { Money } from '@common/types/money';
import { MoneyField } from '@common/types/money-column';
import { UnexpectedError } from '@js/errors';
import { removeUndefinedKeys } from '@js/helpers';
import Balances from '@models/balances.model';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import Currencies from '@models/currencies.model';
import Transactions from '@models/transactions.model';
import Users from '@models/users.model';
import { Table, Column, Model, ForeignKey, BelongsTo, DataType, AfterCreate, HasMany } from 'sequelize-typescript';

interface AccountsAttributes {
  id: string;
  name: string;
  initialBalance: Money;
  refInitialBalance: Money;
  currentBalance: Money;
  refCurrentBalance: Money;
  creditLimit: Money;
  refCreditLimit: Money;
  type: ACCOUNT_TYPES;
  accountCategory: ACCOUNT_CATEGORIES;
  defaultPaymentType: PAYMENT_TYPES | null;
  currencyCode: string;
  userId: number;
  externalId: string; // represents id from the original external system if exists
  externalData: AccountExternalData | null; // JSON of any addition fields
  externalUrl: string | null;
  purchasePrice: Money | null;
  otherPurchaseCosts: Money | null;
  purchaseDate: string | null;
  // cashbackType: string; // move to additionalFields that will represent non-unified data
  // maskedPan: string; // move to additionalFields
  // type: string; // move to additionalFields
  // iban: string; // move to additionalFields
  status: ACCOUNT_STATUSES;
  excludeFromStats: boolean;
  bankDataProviderConnectionId?: string; // FK to BankDataProviderConnections
  logoDomain: string | null;
  logoInitials: string | null;
  logoColor: string | null;
  logoIcon: string | null;
  logoImageId: string | null;
}

@Table({
  timestamps: false,
  tableName: 'Accounts',
  freezeTableName: true,
})
export default class Accounts extends Model {
  @BelongsTo(() => Currencies, {
    as: 'currency',
    foreignKey: 'currencyCode',
  })
  @BelongsTo(() => BankDataProviderConnections, {
    as: 'bankDataProviderConnection',
    foreignKey: 'bankDataProviderConnectionId',
  })
  @HasMany(() => Transactions)
  transactions!: Transactions[];

  @Column(IdColumn())
  declare id: RecordId;

  @Column({ allowNull: false, type: DataType.STRING })
  name!: string;

  @MoneyField()
  declare initialBalance: Money;

  @MoneyField()
  declare refInitialBalance: Money;

  @MoneyField()
  declare currentBalance: Money;

  @MoneyField()
  declare refCurrentBalance: Money;

  @MoneyField()
  declare creditLimit: Money;

  @MoneyField()
  declare refCreditLimit: Money;

  /** Native balance at the start of the bank seam day; null when the account has no seam. */
  @MoneyField({ allowNull: true })
  declare seamBalance: Money | null;

  @MoneyField({ allowNull: true })
  declare purchasePrice: Money | null;

  @MoneyField({ allowNull: true })
  declare otherPurchaseCosts: Money | null;

  /** yyyy-MM-dd. With `purchasePrice`, seeds the asset's value history (`syncPurchaseValuation`). */
  @Column({ type: DataType.DATEONLY, allowNull: true })
  declare purchaseDate: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: ACCOUNT_TYPES.system,
  })
  type!: ACCOUNT_TYPES;

  @Column({
    allowNull: false,
    defaultValue: ACCOUNT_CATEGORIES.general,
    type: DataType.STRING(50),
    validate: { isIn: [Object.values(ACCOUNT_CATEGORIES)] },
  })
  accountCategory!: ACCOUNT_CATEGORIES;

  @Column({
    allowNull: true,
    type: DataType.ENUM(...Object.values(PAYMENT_TYPES)),
  })
  defaultPaymentType!: PAYMENT_TYPES | null;

  @ForeignKey(() => Currencies)
  @Column({ type: DataType.STRING(CURRENCY_CODE_MAX_LENGTH) })
  currencyCode!: string;

  @ForeignKey(() => Users)
  @Column({ type: DataType.INTEGER })
  userId!: number;

  // represents id from the original external system if exists
  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  externalId!: string;

  @Column({
    type: DataType.JSONB,
    allowNull: true,
  })
  externalData!: AccountExternalData | null; // JSON of any addition fields

  @Column({
    type: DataType.STRING(MAX_EXTERNAL_URL_LENGTH),
    allowNull: true,
  })
  externalUrl!: string | null;
  // cashbackType: string;
  // maskedPan: string;
  // type: string;
  // iban: string;

  @Column({
    type: DataType.ENUM({ values: Object.values(ACCOUNT_STATUSES) }),
    allowNull: false,
    defaultValue: ACCOUNT_STATUSES.active,
  })
  status!: ACCOUNT_STATUSES;

  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  })
  excludeFromStats!: boolean;

  @ForeignKey(() => BankDataProviderConnections)
  @Column({
    type: DataType.UUID,
    allowNull: true,
  })
  bankDataProviderConnectionId!: RecordId;

  @Column({
    type: DataType.STRING(253),
    allowNull: true,
  })
  logoDomain!: string | null;

  // 1-2 graphemes rendered as a monogram instead of a logo.dev image. 16 chars
  // because one grapheme can span many code points; the count is enforced in Zod.
  @Column({
    type: DataType.STRING(16),
    allowNull: true,
  })
  logoInitials!: string | null;

  // '#rrggbb' lowercase, the monogram background. Only meaningful alongside
  // logoInitials; null there falls back to the primary tint.
  @Column({
    type: DataType.STRING(7),
    allowNull: true,
  })
  logoColor!: string | null;

  @Column({
    type: DataType.STRING(64),
    allowNull: true,
  })
  logoIcon!: string | null;

  @Column({
    type: DataType.UUID,
    allowNull: true,
  })
  logoImageId!: string | null;

  @AfterCreate
  static async updateAccountBalanceAfterCreate(instance: Accounts) {
    await Balances.handleAccountChange({ account: instance });
  }

  // A hook, not a call inside `createAccount`: bank sync inserts accounts with
  // `Accounts.create()` directly. Lazy import, because a static one would close
  // a model -> service -> model cycle at load time.
  @AfterCreate
  static async attachAccountToBudgetPlans(instance: Accounts) {
    const { attachEligibleAccounts } = await import('@services/budget-plans/auto-attach-account');
    await attachEligibleAccounts({ userId: instance.userId, accountIds: [instance.id] });
  }
}

export interface GetAccountsPayload {
  userId: AccountsAttributes['userId'];
  type?: AccountsAttributes['type'];
}

export const getAccounts = async (payload: GetAccountsPayload) => {
  const { userId, type } = payload;
  const where: {
    userId: AccountsAttributes['userId'];
    type?: AccountsAttributes['type'];
  } = { userId };

  if (type) where.type = type;

  const accounts = await Accounts.findAll({
    where,
  });

  return accounts;
};

export const getAccountById = async ({
  userId,
  id,
  raw,
}: {
  userId: AccountsAttributes['userId'];
  id: AccountsAttributes['id'];
  raw?: boolean;
}) => {
  const account = await Accounts.findOne({
    where: { userId, id },
    raw,
  });

  return account;
};

export interface CreateAccountPayload extends EntityLogoPayload {
  externalId?: AccountsAttributes['externalId'];
  externalData?: AccountsAttributes['externalData'];
  externalUrl?: AccountsAttributes['externalUrl'];
  purchasePrice?: AccountsAttributes['purchasePrice'];
  otherPurchaseCosts?: AccountsAttributes['otherPurchaseCosts'];
  purchaseDate?: AccountsAttributes['purchaseDate'];
  status?: AccountsAttributes['status'];
  excludeFromStats?: AccountsAttributes['excludeFromStats'];
  accountCategory: AccountsAttributes['accountCategory'];
  defaultPaymentType?: AccountsAttributes['defaultPaymentType'];
  currencyCode: AccountsAttributes['currencyCode'];
  name: AccountsAttributes['name'];
  initialBalance: AccountsAttributes['initialBalance'];
  refInitialBalance: AccountsAttributes['refInitialBalance'];
  creditLimit: AccountsAttributes['creditLimit'];
  refCreditLimit: AccountsAttributes['refCreditLimit'];
  userId: AccountsAttributes['userId'];
  type: AccountsAttributes['type'];
}

export const createAccount = async ({
  userId,
  type = ACCOUNT_TYPES.system,
  status = ACCOUNT_STATUSES.active,
  excludeFromStats = false,
  ...rest
}: CreateAccountPayload) => {
  const { initialBalance, creditLimit } = await roundMoneyValues({
    values: { initialBalance: rest.initialBalance, creditLimit: rest.creditLimit },
    userId,
    currencyCode: rest.currencyCode,
    mode: 'half-up',
  });

  const response = await Accounts.create({
    userId,
    type,
    status,
    excludeFromStats,
    currentBalance: initialBalance,
    refCurrentBalance: rest.refInitialBalance,
    ...rest,
    initialBalance,
    creditLimit,
  });

  const account = await getAccountById({
    id: response.get('id'),
    userId,
  });

  return account;
};

export interface UpdateAccountByIdPayload extends EntityLogoPayload {
  id: AccountsAttributes['id'];
  userId: AccountsAttributes['userId'];
  externalId?: AccountsAttributes['externalId'];
  accountCategory?: AccountsAttributes['accountCategory'];
  defaultPaymentType?: AccountsAttributes['defaultPaymentType'];
  // currency updating is disabled
  // currencyCode?: AccountsAttributes['currencyCode'];
  name?: AccountsAttributes['name'];
  initialBalance?: AccountsAttributes['initialBalance'];
  refInitialBalance?: AccountsAttributes['refInitialBalance'];
  currentBalance?: AccountsAttributes['currentBalance'];
  refCurrentBalance?: AccountsAttributes['refCurrentBalance'];
  creditLimit?: AccountsAttributes['creditLimit'];
  refCreditLimit?: AccountsAttributes['refCreditLimit'];
  status?: AccountsAttributes['status'];
  excludeFromStats?: AccountsAttributes['excludeFromStats'];
  externalData?: AccountsAttributes['externalData'];
  externalUrl?: AccountsAttributes['externalUrl'];
  purchasePrice?: AccountsAttributes['purchasePrice'];
  otherPurchaseCosts?: AccountsAttributes['otherPurchaseCosts'];
  purchaseDate?: AccountsAttributes['purchaseDate'];
}

export async function updateAccountById({
  id,
  userId,
  currencyCode,
  ...payload
}: UpdateAccountByIdPayload & {
  /** The stored account currency, read from the row when omitted. Only rounds; it is never written. */
  currencyCode?: AccountsAttributes['currencyCode'];
}) {
  const where = { id, userId };

  const { initialBalance, currentBalance, creditLimit } = payload;
  let rounded = {};

  if (initialBalance !== undefined || currentBalance !== undefined || creditLimit !== undefined) {
    const code = currencyCode ?? (await Accounts.findOne({ where, attributes: ['currencyCode'] }))?.currencyCode;

    if (code) {
      rounded = await roundMoneyValues({
        values: { initialBalance, currentBalance, creditLimit },
        userId,
        currencyCode: code,
        mode: 'half-up',
      });
    }
  }

  await Accounts.update({ ...payload, ...removeUndefinedKeys(rounded) }, { where });

  const account = await getAccountById(where);

  return account;
}

export const deleteAccountById = ({ id, userId }: { id: string; userId: number }) => {
  return Accounts.destroy({ where: { id, userId } });
};

/** Reads the account's current `type`: a transaction's `accountType` is a snapshot of it. */
export const isBankLinkedAccount = async ({ id }: { id: string }) => {
  const account = await Accounts.findByPk(id, { attributes: ['type'] });

  return Boolean(account) && account!.type !== ACCOUNT_TYPES.system;
};

/** Owner of the account, whose definition of its currency governs every amount on it. */
export const getAccountOwnerUserId = async ({ id }: { id: string }): Promise<number> => {
  const account = await Accounts.findByPk(id, { attributes: ['userId'] });
  if (!account) throw new UnexpectedError({ message: `Account ${id} does not exist` });

  return account.userId;
};

export const getAccountCurrency = async ({ userId, id }: { userId: number; id: string }) => {
  const account = (await Accounts.findOne({
    where: { userId, id },
    include: {
      model: Currencies,
    },
  })) as Accounts & { currency: Currencies };

  return account;
};

export const getAccountsByCurrency = ({ userId, currencyCode }: { userId: number; currencyCode: string }) => {
  return Accounts.findAll({ where: { userId, currencyCode } });
};
