import { ACCOUNT_TYPES, type AccountModel, AccountOptionValue } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { getBankTargets, getCsvBankTargets } from './bank-targets';

const SEAM = new Date(2026, 10, 5).toISOString();
const makeAccount = (overrides: Partial<AccountModel>) => overrides as AccountModel;

const manual = makeAccount({ id: 'manual' as AccountModel['id'], type: ACCOUNT_TYPES.system, bankSeamAt: null });
const seam = makeAccount({ id: 'seam' as AccountModel['id'], type: ACCOUNT_TYPES.monobank, bankSeamAt: SEAM });
const bank = makeAccount({ id: 'bank' as AccountModel['id'], type: ACCOUNT_TYPES.enableBanking, bankSeamAt: null });
const accountsRecord = { manual, seam, bank };

describe('getBankTargets', () => {
  it('treats bank accounts with and without a link day as bank targets and ignores skipped sources', () => {
    expect(
      getBankTargets({
        accountMapping: {
          A: { action: 'link-existing', accountId: 'seam' },
          B: { action: 'link-existing', accountId: 'bank' },
          C: { action: 'skip' },
        },
        accountsRecord,
      }),
    ).toEqual({ hasBankTarget: true, isEveryTargetBank: true });
  });

  it('reports mixed targets when a source maps to a manual, new or unpicked account', () => {
    for (const other of [
      { action: 'link-existing', accountId: 'manual' },
      { action: 'create-new' },
      { action: 'link-existing', accountId: undefined },
    ] as const) {
      expect(
        getBankTargets({
          accountMapping: { A: { action: 'link-existing', accountId: 'bank' }, B: other },
          accountsRecord,
        }),
      ).toEqual({ hasBankTarget: true, isEveryTargetBank: false });
    }
  });

  it('has no bank target without targets or with manual ones only', () => {
    expect(getBankTargets({ accountMapping: {}, accountsRecord })).toEqual({
      hasBankTarget: false,
      isEveryTargetBank: false,
    });
    expect(
      getBankTargets({ accountMapping: { A: { action: 'link-existing', accountId: 'manual' } }, accountsRecord }),
    ).toEqual({ hasBankTarget: false, isEveryTargetBank: false });
  });
});

describe('getCsvBankTargets', () => {
  it('uses the single existing account when one is picked, whatever the account mapping holds', () => {
    expect(
      getCsvBankTargets({
        account: { option: AccountOptionValue.existingAccount, accountId: 'bank' },
        accountMapping: { A: { action: 'link-existing', accountId: 'manual' } },
        accountsRecord,
      }),
    ).toEqual({ hasBankTarget: true, isEveryTargetBank: true });

    expect(
      getCsvBankTargets({
        account: { option: AccountOptionValue.existingAccount, accountId: 'manual' },
        accountMapping: {},
        accountsRecord,
      }),
    ).toEqual({ hasBankTarget: false, isEveryTargetBank: false });
  });

  it('reads the account mapping for a source column', () => {
    expect(
      getCsvBankTargets({
        account: { option: AccountOptionValue.dataSourceColumn, columnName: 'Account' },
        accountMapping: {
          A: { action: 'link-existing', accountId: 'seam' },
          B: { action: 'create-new', currentBalance: null },
        },
        accountsRecord,
      }),
    ).toEqual({ hasBankTarget: true, isEveryTargetBank: false });
  });

  it('has no targets before the account is picked', () => {
    expect(getCsvBankTargets({ account: null, accountMapping: {}, accountsRecord })).toEqual({
      hasBankTarget: false,
      isEveryTargetBank: false,
    });
  });
});
