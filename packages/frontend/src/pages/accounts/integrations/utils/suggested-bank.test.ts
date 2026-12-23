import { describe, expect, it } from 'vitest';

import { getSuggestedBank } from './suggested-bank';

const account = ({ bank, logoDomain = null }: { bank?: string | null; logoDomain?: string | null }) => ({
  metadata: { institutionName: bank },
  bankLogoDomain: logoDomain,
});

describe('getSuggestedBank', () => {
  it('suggests the one bank every account belongs to', () => {
    const swedbank = account({ bank: 'Swedbank', logoDomain: 'swedbank.se' });
    expect(getSuggestedBank({ accounts: [swedbank, swedbank] })).toEqual({
      name: 'Swedbank',
      logoDomain: 'swedbank.se',
    });
    expect(getSuggestedBank({ accounts: [account({ bank: 'Tiny Bank' })] })).toEqual({
      name: 'Tiny Bank',
      logoDomain: null,
    });
  });

  it('suggests nothing without a single named bank', () => {
    expect(getSuggestedBank({ accounts: [] })).toBeNull();
    expect(getSuggestedBank({ accounts: [account({ bank: null })] })).toBeNull();
    expect(getSuggestedBank({ accounts: [account({ bank: 'Swedbank' }), account({ bank: 'Revolut' })] })).toBeNull();
    expect(getSuggestedBank({ accounts: [account({ bank: 'Swedbank' }), account({})] })).toBeNull();
  });
});
