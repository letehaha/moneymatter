import Securities from '@models/investments/securities.model';
import { Op, type WhereOptions } from 'sequelize';

/** The shared catalog plus the user's own custom securities. */
export const visibleSecurityWhere = ({ userId }: { userId: number }): WhereOptions => ({
  ownerUserId: { [Op.or]: [null, userId] },
});

/** Never `findByPk` an id that came from a request: it resolves another user's custom security. */
export const findVisibleSecurity = ({ userId, securityId }: { userId: number; securityId: string }) =>
  Securities.findOne({ where: { id: securityId, ...visibleSecurityWhere({ userId }) } });
