import { VENTURE_EVENT_TYPE } from '@bt/shared/types/venture';
import { Money } from '@common/types/money';
import { describe, expect, it } from '@jest/globals';
import Big from 'big.js';

import { createDealValueCursor } from './calculate-venture-balance-history';

const event = ({
  eventDate,
  type,
  grossAmount = null,
  lpNetAmount = null,
  navAfter = null,
}: {
  eventDate: string;
  type: VENTURE_EVENT_TYPE;
  grossAmount?: string | null;
  lpNetAmount?: string | null;
  navAfter?: string | null;
}) => ({
  eventDate,
  type,
  grossAmount: grossAmount === null ? null : Money.fromDecimal(grossAmount),
  lpNetAmount: lpNetAmount === null ? null : Money.fromDecimal(lpNetAmount),
  navAfter: navAfter === null ? null : Money.fromDecimal(navAfter),
});

const deal = {
  investmentDate: '2026-01-03',
  baseCost: new Big('1000'),
  events: [
    event({ eventDate: '2026-01-04', type: VENTURE_EVENT_TYPE.capital_call, grossAmount: '200' }),
    event({ eventDate: '2026-01-06', type: VENTURE_EVENT_TYPE.distribution, lpNetAmount: '150' }),
    event({ eventDate: '2026-01-06', type: VENTURE_EVENT_TYPE.capital_refund, grossAmount: '50' }),
    event({ eventDate: '2026-01-09', type: VENTURE_EVENT_TYPE.nav_update, navAfter: '1400' }),
    event({ eventDate: '2026-01-11', type: VENTURE_EVENT_TYPE.distribution, lpNetAmount: '100' }),
  ],
} as unknown as Parameters<typeof createDealValueCursor>[0]['deal'];

describe('createDealValueCursor', () => {
  it('returns the value a fresh replay gives on each ascending date', () => {
    const dates = ['2026-01-01', '2026-01-03', '2026-01-04', '2026-01-05', '2026-01-06', '2026-01-09', '2026-01-12'];
    const cursor = createDealValueCursor({ deal });

    const values = dates.map((dateStr) => cursor({ dateStr }).toString());
    const replayed = dates.map((dateStr) => createDealValueCursor({ deal })({ dateStr }).toString());

    expect(values).toEqual(replayed);
    expect(values).toEqual(['0', '1000', '1200', '1200', '1000', '1400', '1400']);
  });
});
