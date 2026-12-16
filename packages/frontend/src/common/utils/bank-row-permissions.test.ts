import { OUT_OF_WALLET_ACCOUNT_MOCK } from '@/common/const';
import { ACCOUNT_TYPES } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import {
  formatBankSeamDay,
  getBankRowPermissions,
  isBankAccount,
  isBankLockedLeg,
  isOnBankAccount,
} from './bank-row-permissions';

const SEAM = '2026-11-01T00:00:00.000Z';
const BEFORE_SEAM = new Date(new Date(SEAM).getTime() - 1);
const AT_SEAM = new Date(SEAM);
const FUTURE = new Date('2099-01-01T00:00:00.000Z');

const linkedAccount = { type: ACCOUNT_TYPES.monobank, bankSeamAt: SEAM };
const noSeamAccount = { type: ACCOUNT_TYPES.monobank, bankSeamAt: null };
const manualRow = ({ time }: { time: Date }) => ({ accountType: ACCOUNT_TYPES.system, time });
const bankRow = ({ time }: { time: Date }) => ({ accountType: ACCOUNT_TYPES.monobank, time });

const LOCKED = { canEditLockedFields: false, canDelete: false };
const OPEN = { canEditLockedFields: true, canDelete: true };

describe('getBankRowPermissions', () => {
  it('opens a manual row on a bank account at any date, with or without a seam', () => {
    for (const account of [linkedAccount, noSeamAccount]) {
      for (const time of [BEFORE_SEAM, AT_SEAM, FUTURE]) {
        expect(getBankRowPermissions({ transaction: manualRow({ time }), account })).toEqual(OPEN);
      }
    }
  });

  it('locks a bank-delivered row on either side of the seam, delete included', () => {
    expect(getBankRowPermissions({ transaction: bankRow({ time: BEFORE_SEAM }), account: linkedAccount })).toEqual(
      LOCKED,
    );
    expect(getBankRowPermissions({ transaction: bankRow({ time: AT_SEAM }), account: linkedAccount })).toEqual(LOCKED);
    expect(getBankRowPermissions({ transaction: bankRow({ time: AT_SEAM }), account: noSeamAccount })).toEqual(LOCKED);
  });

  it('leaves a manual account fully open, also for a row typed by a provider', () => {
    const account = { type: ACCOUNT_TYPES.system, bankSeamAt: null };
    expect(getBankRowPermissions({ transaction: manualRow({ time: AT_SEAM }), account })).toEqual(OPEN);
    expect(getBankRowPermissions({ transaction: bankRow({ time: AT_SEAM }), account })).toEqual(OPEN);
  });

  it('falls back to the row accountType when the account is unknown', () => {
    expect(getBankRowPermissions({ transaction: manualRow({ time: AT_SEAM }), account: undefined })).toEqual(OPEN);
    expect(getBankRowPermissions({ transaction: bankRow({ time: BEFORE_SEAM }), account: undefined })).toEqual(LOCKED);
  });

  it('locks a row whose account is unknown and whose accountType is missing', () => {
    const transaction = { accountType: undefined as unknown as ACCOUNT_TYPES, time: BEFORE_SEAM };
    expect(getBankRowPermissions({ transaction, account: undefined })).toEqual(LOCKED);
    expect(
      getBankRowPermissions({ transaction: { ...transaction, accountType: '' as ACCOUNT_TYPES }, account: undefined }),
    ).toEqual(LOCKED);
  });

  it('locks a balance adjustment the server refuses to edit or delete, and opens one it accepts', () => {
    const adjustment = { ...manualRow({ time: AT_SEAM }), isLockedBalanceAdjustment: true };
    expect(getBankRowPermissions({ transaction: adjustment, account: linkedAccount })).toEqual(LOCKED);
    expect(getBankRowPermissions({ transaction: adjustment, account: undefined })).toEqual(LOCKED);
    expect(isBankLockedLeg({ transaction: adjustment, account: linkedAccount })).toBe(true);
    expect(
      getBankRowPermissions({
        transaction: { ...adjustment, isLockedBalanceAdjustment: false },
        account: linkedAccount,
      }),
    ).toEqual(OPEN);
  });

  it('opens a planned row on a bank account, also one typed by the provider and when the account is unknown', () => {
    const transaction = { ...bankRow({ time: AT_SEAM }), isPlanned: true };
    expect(getBankRowPermissions({ transaction, account: noSeamAccount })).toEqual(OPEN);
    expect(getBankRowPermissions({ transaction, account: undefined })).toEqual(OPEN);
  });
});

describe('isBankLockedLeg', () => {
  it('locks only a bank row, whatever its date', () => {
    expect(isBankLockedLeg({ transaction: bankRow({ time: BEFORE_SEAM }), account: linkedAccount })).toBe(true);
    expect(isBankLockedLeg({ transaction: manualRow({ time: AT_SEAM }), account: linkedAccount })).toBe(false);
    expect(isBankLockedLeg({ transaction: manualRow({ time: BEFORE_SEAM }), account: linkedAccount })).toBe(false);
  });

  it('falls back to the row accountType when the account is unknown, and leaves a missing leg unlocked', () => {
    expect(isBankLockedLeg({ transaction: manualRow({ time: AT_SEAM }), account: undefined })).toBe(false);
    expect(isBankLockedLeg({ transaction: bankRow({ time: BEFORE_SEAM }), account: undefined })).toBe(true);
    expect(isBankLockedLeg({ transaction: undefined, account: linkedAccount })).toBe(false);
  });
});

describe('isBankAccount', () => {
  it('tells bank accounts from manual ones and from an account without a type', () => {
    expect(isBankAccount({ account: { type: ACCOUNT_TYPES.monobank } })).toBe(true);
    expect(isBankAccount({ account: { type: ACCOUNT_TYPES.system } })).toBe(false);
    expect(isBankAccount({ account: {} as { type: ACCOUNT_TYPES } })).toBe(false);
    expect(isBankAccount({ account: OUT_OF_WALLET_ACCOUNT_MOCK })).toBe(false);
  });
});

describe('isOnBankAccount', () => {
  it('trusts a known account over the row accountType', () => {
    expect(isOnBankAccount({ transaction: bankRow({ time: AT_SEAM }), account: { type: ACCOUNT_TYPES.system } })).toBe(
      false,
    );
    expect(isOnBankAccount({ transaction: manualRow({ time: AT_SEAM }), account: linkedAccount })).toBe(true);
  });

  it('treats an unknown account as manual only when the row says system', () => {
    expect(isOnBankAccount({ transaction: manualRow({ time: AT_SEAM }), account: undefined })).toBe(false);
    expect(isOnBankAccount({ transaction: bankRow({ time: AT_SEAM }), account: undefined })).toBe(true);
    expect(isOnBankAccount({ transaction: { accountType: '' as ACCOUNT_TYPES }, account: undefined })).toBe(true);
  });
});

describe('formatBankSeamDay', () => {
  it('names only the day when the seam falls on local midnight', () => {
    expect(formatBankSeamDay({ seamAt: new Date(2026, 10, 1) })).toBe('01 Nov 2026');
  });

  it('adds the local time when the seam falls inside a local day', () => {
    expect(formatBankSeamDay({ seamAt: new Date(2026, 9, 31, 19, 0) })).toBe('31 Oct 2026, 19:00');
  });
});
