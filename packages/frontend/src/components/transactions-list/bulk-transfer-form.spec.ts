import { OUT_OF_WALLET_ACCOUNT_MOCK } from '@/common/const';
import type { AccountModel, PortfolioModel } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { getEmptyBulkTransferForm, toBulkTransferTarget } from './bulk-transfer-form';

const account = { id: 'account-1' } as AccountModel;
const portfolio = { id: 'portfolio-1' } as PortfolioModel;

describe('toBulkTransferTarget', () => {
  it('is null until the active tab has a pick', () => {
    const form = getEmptyBulkTransferForm();
    expect(toBulkTransferTarget({ form: null })).toBeNull();
    expect(toBulkTransferTarget({ form })).toBeNull();
    expect(toBulkTransferTarget({ form: { ...form, type: 'portfolio', account } })).toBeNull();
    expect(toBulkTransferTarget({ form: { ...form, portfolio } })).toBeNull();
  });

  it('maps an account, out of wallet and a portfolio', () => {
    const form = getEmptyBulkTransferForm();
    expect(toBulkTransferTarget({ form: { ...form, account } })).toEqual({ kind: 'account', accountId: 'account-1' });
    expect(toBulkTransferTarget({ form: { ...form, account: OUT_OF_WALLET_ACCOUNT_MOCK } })).toEqual({
      kind: 'out_of_wallet',
    });
    expect(toBulkTransferTarget({ form: { ...form, type: 'portfolio', portfolio } })).toMatchObject({
      affectsCash: true,
    });
    expect(
      toBulkTransferTarget({ form: { ...form, type: 'portfolio', portfolio, cashAlreadyReflected: true } }),
    ).toEqual({ kind: 'portfolio', portfolioId: 'portfolio-1', affectsCash: false });
  });
});
