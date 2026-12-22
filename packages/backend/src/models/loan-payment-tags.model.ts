import { RecordId } from '@bt/shared/types';
import Tags from '@models/tags.model';
import { Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';

import LoanDetails from './loan-details.model';

@Table({ tableName: 'LoanPaymentTags', timestamps: false, freezeTableName: true })
export default class LoanPaymentTags extends Model {
  @ForeignKey(() => LoanDetails)
  @Column({ primaryKey: true, allowNull: false, type: DataType.UUID })
  loanDetailsId!: RecordId;

  @ForeignKey(() => Tags)
  @Column({ primaryKey: true, allowNull: false, type: DataType.UUID })
  tagId!: RecordId;
}
