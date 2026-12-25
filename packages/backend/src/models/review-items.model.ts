import type { RecordId, ReviewItemType } from '@bt/shared/types';
import { IdColumn } from '@common/types/id-column';
import { Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';

import Accounts from './accounts.model';
import Payees from './payees.model';
import Transactions from './transactions.model';
import Users from './users.model';

@Table({ tableName: 'ReviewItems', freezeTableName: true, timestamps: true, updatedAt: false })
export default class ReviewItems extends Model {
  @Column(IdColumn())
  declare id: RecordId;

  @ForeignKey(() => Users)
  @Column({ type: DataType.INTEGER, allowNull: false })
  userId!: number;

  @Column({ type: DataType.STRING(32), allowNull: false })
  type!: ReviewItemType;

  @ForeignKey(() => Transactions)
  @Column({ type: DataType.UUID, allowNull: true })
  transactionId!: RecordId | null;

  @ForeignKey(() => Payees)
  @Column({ type: DataType.UUID, allowNull: true })
  payeeId!: RecordId | null;

  @ForeignKey(() => Accounts)
  @Column({ type: DataType.UUID, allowNull: true })
  suggestedAccountId!: RecordId | null;

  declare createdAt: Date;
}
