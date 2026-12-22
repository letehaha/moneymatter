import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { NotFoundError } from '@js/errors';
import Portfolios from '@models/investments/portfolios.model';
import { withTransaction } from '@services/common/with-transaction';

import { getHoldingValues } from './get-holding-values.service';

const getHoldingsImpl = async ({
  userId,
  portfolioId,
  securityId,
}: {
  userId: number;
  portfolioId?: string;
  securityId?: string;
}) => {
  if (!portfolioId) {
    throw new NotFoundError({ message: t({ key: 'investments.portfolioIdRequired' }) });
  }

  await findOrThrowNotFound({
    query: Portfolios.findOne({ where: { id: portfolioId, userId } }),
    message: t({ key: 'investments.portfolioNotFound' }),
  });

  // Get holdings with calculated market values
  const holdingValues = (await getHoldingValues({ portfolioId, userId })).map(
    ({ baseRate: _baseRate, ...holding }) => holding,
  );

  // Filter by securityId if provided
  if (securityId) {
    return holdingValues.filter((h) => h.securityId === securityId);
  }

  return holdingValues;
};

export const getHoldings = withTransaction(getHoldingsImpl);
