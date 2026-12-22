import { LOAN_TYPE, type LoanEvent, RecordId } from '@bt/shared/types';
import { IdColumn } from '@common/types/id-column';
import { Money } from '@common/types/money';
import { MoneyField } from '@common/types/money-column';
import Accounts from '@models/accounts.model';
import Categories from '@models/categories.model';
import Tags from '@models/tags.model';
import Users from '@models/users.model';
import { BelongsTo, BelongsToMany, Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';

import LoanPaymentTags from './loan-payment-tags.model';

@Table({
  tableName: 'LoanDetails',
  timestamps: true,
  freezeTableName: true,
})
export default class LoanDetails extends Model {
  @Column(IdColumn())
  declare id: RecordId;

  @ForeignKey(() => Accounts)
  @Column({
    type: DataType.UUID,
    allowNull: false,
    unique: true,
  })
  accountId!: RecordId;

  @ForeignKey(() => Users)
  @Column({
    type: DataType.INTEGER,
    allowNull: false,
  })
  userId!: number;

  @Column({
    type: DataType.STRING(100),
    allowNull: false,
    validate: { isIn: [Object.values(LOAN_TYPE)] },
  })
  loanType!: LOAN_TYPE;

  @MoneyField()
  declare originalPrincipal: Money;

  @MoneyField()
  declare refOriginalPrincipal: Money;

  // Postgres returns DECIMAL columns as strings; parse at the model boundary
  // so every consumer sees a number and no call site needs its own `Number()`.
  @Column({
    type: DataType.DECIMAL(7, 4),
    allowNull: false,
  })
  get interestRate(): number {
    return Number(this.getDataValue('interestRate'));
  }
  set interestRate(val: number | string) {
    this.setDataValue('interestRate', typeof val === 'number' ? val.toFixed(4) : val);
  }

  @Column({
    type: DataType.INTEGER,
    allowNull: true,
  })
  termMonths!: number | null;

  @Column({
    type: DataType.DATEONLY,
    allowNull: false,
  })
  startDate!: string;

  // Date the outstanding balance (Account.initialBalance) is asserted as-of;
  // distinct from startDate, the contractual origination date.
  @Column({
    type: DataType.DATEONLY,
    allowNull: false,
  })
  balanceAnchorDate!: string;

  @MoneyField({ allowNull: true })
  declare minPayment: Money | null;

  @MoneyField({ allowNull: true })
  declare refMinPayment: Money | null;

  @MoneyField({ allowNull: true })
  declare plannedPayment: Money | null;

  @MoneyField({ allowNull: true })
  declare refPlannedPayment: Money | null;

  @MoneyField({ allowNull: true })
  declare fixedPrincipal: Money | null;

  @Column({
    type: DataType.SMALLINT,
    allowNull: true,
  })
  paymentDayOfMonth!: number | null;

  @Column({
    type: DataType.STRING(200),
    allowNull: true,
  })
  lenderName!: string | null;

  @Column({
    type: DataType.STRING(100),
    allowNull: true,
  })
  accountNumber!: string | null;

  @ForeignKey(() => Accounts)
  @Column({
    type: DataType.UUID,
    allowNull: true,
  })
  securedByAccountId!: RecordId | null;

  /** Seeds `Transactions.countPrincipalAsSpending` on new payments to this loan. */
  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: true })
  declare countPrincipalAsSpending: boolean;

  /** Category of new payments to this loan saved without one; the owner's default category when null. */
  @ForeignKey(() => Categories)
  @Column({ type: DataType.UUID, allowNull: true })
  declare defaultCategoryId: RecordId | null;

  @Column({
    type: DataType.JSONB,
    allowNull: false,
    defaultValue: [],
  })
  events!: LoanEvent[];

  declare createdAt: Date;
  declare updatedAt: Date;

  @BelongsTo(() => Accounts, { as: 'account', foreignKey: 'accountId' })
  account!: Accounts;

  @BelongsTo(() => Accounts, { as: 'securedByAccount', foreignKey: 'securedByAccountId', onDelete: 'SET NULL' })
  securedByAccount!: Accounts | null;

  @BelongsTo(() => Users)
  user!: Users;

  @BelongsTo(() => Categories, { as: 'defaultCategory', foreignKey: 'defaultCategoryId', onDelete: 'SET NULL' })
  defaultCategory?: Categories | null;

  /** Added to a transaction when it becomes a payment on this loan. */
  @BelongsToMany(() => Tags, {
    through: () => LoanPaymentTags,
    foreignKey: 'loanDetailsId',
    otherKey: 'tagId',
    as: 'paymentTags',
  })
  paymentTags?: Tags[];
}
