import { RecordId } from '@bt/shared/types';
import Tags from '@models/tags.model';
import { Table, Column, Model, ForeignKey, DataType } from 'sequelize-typescript';

import TransactionSplits from './transaction-splits.model';

@Table({ tableName: 'TransactionSplitTags', timestamps: false, freezeTableName: true })
export default class TransactionSplitTags extends Model {
  @ForeignKey(() => TransactionSplits)
  @Column({ primaryKey: true, allowNull: false, type: DataType.UUID })
  splitId!: RecordId;

  @ForeignKey(() => Tags)
  @Column({ primaryKey: true, allowNull: false, type: DataType.UUID })
  tagId!: RecordId;
}
