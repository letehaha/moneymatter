import { RecordId } from '@bt/shared/types';
import { IdColumn } from '@common/types/id-column';
import { Table, Column, Model, ForeignKey, BelongsTo, DataType } from 'sequelize-typescript';

import Users from '../users.model';
import Securities from './securities.model';

/** Securities a user follows on the dashboard, independent of any portfolio. */
@Table({
  tableName: 'TrackedSecurities',
  timestamps: true,
  freezeTableName: true,
  indexes: [
    { unique: true, fields: ['userId', 'securityId'], name: 'TrackedSecurities_userId_securityId_unique' },
    { fields: ['securityId'] },
  ],
})
export default class TrackedSecurities extends Model {
  @Column(IdColumn())
  declare id: RecordId;

  @ForeignKey(() => Users)
  @Column({ type: DataType.INTEGER, allowNull: false })
  userId!: number;

  @ForeignKey(() => Securities)
  @Column({ type: DataType.UUID, allowNull: false })
  securityId!: RecordId;

  declare createdAt: Date;
  declare updatedAt: Date;

  @BelongsTo(() => Users, { foreignKey: 'userId', onDelete: 'CASCADE' })
  user?: Users;

  @BelongsTo(() => Securities, { foreignKey: 'securityId', onDelete: 'CASCADE' })
  security?: Securities;
}
