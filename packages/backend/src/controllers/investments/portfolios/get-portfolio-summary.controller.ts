import { recordId } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { getPortfolioSummary } from '@services/investments/portfolios/get-portfolio-summary.service';
import { z } from 'zod';

const schema = z.object({
  params: z.object({
    id: recordId(),
  }),
});

export default createController(schema, async ({ user, params }) => {
  const portfolioSummary = await getPortfolioSummary({
    userId: user.id,
    portfolioId: params.id,
  });

  return { data: portfolioSummary };
});
