import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import LoanDetails from '@models/loan-details.model';
import { loanViewInclude } from '@root/serializers/loans.serializer';

export const getLoanById = ({ userId, accountId }: { userId: number; accountId: string }) => {
  return findOrThrowNotFound({
    query: LoanDetails.findOne({
      where: { accountId, userId },
      include: loanViewInclude(),
    }),
    message: t({ key: 'loans.loanNotFound' }),
  });
};
