import LoanDetails from '@models/loan-details.model';
import { loanViewInclude } from '@root/serializers/loans.serializer';

export const getLoans = async ({ userId }: { userId: number }) => {
  return LoanDetails.findAll({
    where: { userId },
    include: loanViewInclude(),
    order: [['createdAt', 'DESC']],
  });
};
