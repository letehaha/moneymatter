import { Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';

import Users from './users.model';

export const FEEDBACK_EMAIL_TYPES = {
  wentQuiet: 'went_quiet',
  trialEnded: 'trial_ended',
} as const;

export type FeedbackEmailType = (typeof FEEDBACK_EMAIL_TYPES)[keyof typeof FEEDBACK_EMAIL_TYPES];

/** Any row means the user is never emailed again; `sentAt` null records a send that failed. */
@Table({ tableName: 'UserFeedbackEmails', timestamps: false, freezeTableName: true })
export default class UserFeedbackEmails extends Model {
  @ForeignKey(() => Users)
  @Column({ primaryKey: true, allowNull: false, type: DataType.INTEGER })
  userId!: number;

  @Column({ allowNull: false, type: DataType.STRING(20) })
  type!: FeedbackEmailType;

  @Column({ allowNull: true, type: DataType.DATE })
  sentAt!: Date | null;

  @Column({ allowNull: false, type: DataType.DATE, defaultValue: DataType.NOW })
  createdAt!: Date;
}
