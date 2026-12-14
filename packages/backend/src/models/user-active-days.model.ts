import { Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';

import Users from './users.model';

@Table({ tableName: 'UserActiveDays', timestamps: false, freezeTableName: true })
export default class UserActiveDays extends Model {
  @ForeignKey(() => Users)
  @Column({ primaryKey: true, allowNull: false, type: DataType.INTEGER })
  userId!: number;

  /** UTC calendar day. */
  @Column({ primaryKey: true, allowNull: false, type: DataType.DATEONLY })
  date!: string;
}
