import Securities from '@models/investments/securities.model';

import { visibleSecurityWhere } from './visible-security';

export const getSecurities = ({ userId }: { userId: number }) =>
  Securities.findAll({ where: visibleSecurityWhere({ userId }) });
