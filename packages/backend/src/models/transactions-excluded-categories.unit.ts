import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { ValidationError } from '@js/errors';
import Transactions, { findWithFilters } from '@models/transactions.model';
import { Op } from 'sequelize';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';

describe('findWithFilters excludedCategoryIds', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('excludes matching main categoryId while keeping NULL categoryId rows', async () => {
    const spy = jest.spyOn(Transactions, 'findAll').mockResolvedValue([]);

    await findWithFilters({
      access: 'pre-scoped',
      planned: 'exclude',
      completeness: 'all',
      balanceAdjustments: 'include',
      fullShape: false,
      excludedCategoryIds: [ID_1, ID_2],
    });

    const where = spy.mock.calls[0]![0]!.where as Record<symbol, unknown[]>;
    const literals = (where[Op.and] ?? []).map((item) => (item as { val?: string }).val).filter(Boolean);
    expect(literals).toContain(
      `("Transactions"."categoryId" IS NULL OR "Transactions"."categoryId" NOT IN ('${ID_1}', '${ID_2}'))`,
    );
  });

  it('rejects non-UUID excludedCategoryIds before building SQL', async () => {
    const spy = jest.spyOn(Transactions, 'findAll').mockResolvedValue([]);

    await expect(
      findWithFilters({
        access: 'pre-scoped',
        planned: 'exclude',
        completeness: 'all',
        balanceAdjustments: 'include',
        fullShape: false,
        excludedCategoryIds: ['not-a-uuid'],
      }),
    ).rejects.toThrow(ValidationError);
    expect(spy).not.toHaveBeenCalled();
  });
});
