import { TRANSACTION_TYPES } from '@bt/shared/types';
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@models/accounts.model', () => ({ __esModule: true, default: {} }));
jest.mock('@models/transactions-query', () => ({ __esModule: true, findTransactions: jest.fn() }));

// eslint-disable-next-line import/first
import { type BankRowSide, type FileRowSide, pairFileRowsWithBankRows } from './match-bank-rows';

const ACCOUNT_ID = 'account-1';

const fileRow = ({ key, day, amountKey = '30.00' }: { key: number; day: string; amountKey?: string }): FileRowSide => ({
  key,
  accountId: ACCOUNT_ID,
  transactionType: TRANSACTION_TYPES.expense,
  amountKey,
  day,
  time: new Date(`${day}T12:00:00.000Z`),
});

const bankRow = ({ id, day, amountKey = '30.00' }: { id: string; day: string; amountKey?: string }): BankRowSide => ({
  id,
  accountId: ACCOUNT_ID,
  transactionType: TRANSACTION_TYPES.expense,
  amountKey,
  day,
  time: new Date(`${day}T09:00:00.000Z`),
});

const pair = ({
  fileRows,
  bankRows,
  seamStart = null,
}: {
  fileRows: FileRowSide[];
  bankRows: BankRowSide[];
  seamStart?: Date | null;
}) =>
  Object.fromEntries(
    [
      ...pairFileRowsWithBankRows({ fileRows, bankRows, bankSeamStartByAccountId: new Map([[ACCOUNT_ID, seamStart]]) }),
    ].map(([key, { bankRowId }]) => [key, bankRowId]),
  );

describe('pairFileRowsWithBankRows', () => {
  it('claims each bank row once, so the second of two identical file rows stays unpaired', () => {
    expect(
      pair({
        fileRows: [fileRow({ key: 0, day: '2026-03-10' }), fileRow({ key: 1, day: '2026-03-10' })],
        bankRows: [bankRow({ id: 'bank', day: '2026-03-11' })],
      }),
    ).toEqual({ 0: 'bank' });
  });

  it('gives the bank row to the nearest file row whatever the file order', () => {
    const near = fileRow({ key: 0, day: '2026-03-10' });
    const far = fileRow({ key: 1, day: '2026-03-07' });
    const bankRows = [bankRow({ id: 'bank', day: '2026-03-10' })];

    expect(pair({ fileRows: [far, near], bankRows })).toEqual({ 0: 'bank' });
    expect(
      pair({
        fileRows: [
          { ...far, key: 0 },
          { ...near, key: 1 },
        ],
        bankRows,
      }),
    ).toEqual({ 1: 'bank' });
  });

  it('pairs a same-day pair first even when the file row could also take another bank row', () => {
    expect(
      pair({
        fileRows: [fileRow({ key: 0, day: '2026-03-10' }), fileRow({ key: 1, day: '2026-03-12' })],
        bankRows: [bankRow({ id: 'late', day: '2026-03-12' }), bankRow({ id: 'early', day: '2026-03-09' })],
      }),
    ).toEqual({ 0: 'early', 1: 'late' });
  });

  it('pairs up to 7 calendar days apart and not 8, on either side', () => {
    const bankRows = [bankRow({ id: 'bank', day: '2026-03-10' })];

    expect(pair({ fileRows: [fileRow({ key: 0, day: '2026-03-17' })], bankRows })).toEqual({ 0: 'bank' });
    expect(pair({ fileRows: [fileRow({ key: 0, day: '2026-03-03' })], bankRows })).toEqual({ 0: 'bank' });
    expect(pair({ fileRows: [fileRow({ key: 0, day: '2026-03-18' })], bankRows })).toEqual({});
    expect(pair({ fileRows: [fileRow({ key: 0, day: '2026-03-02' })], bankRows })).toEqual({});
  });

  it('never pairs a file row before the seam with a bank row from the seam on, and allows the reverse', () => {
    const seamStart = new Date('2026-03-10T00:00:00.000Z');

    expect(
      pair({
        fileRows: [fileRow({ key: 0, day: '2026-03-09' })],
        bankRows: [bankRow({ id: 'from-seam', day: '2026-03-10' })],
        seamStart,
      }),
    ).toEqual({});
    expect(
      pair({
        fileRows: [fileRow({ key: 0, day: '2026-03-08' })],
        bankRows: [bankRow({ id: 'before-seam', day: '2026-03-09' })],
        seamStart,
      }),
    ).toEqual({ 0: 'before-seam' });
    expect(
      pair({
        fileRows: [fileRow({ key: 0, day: '2026-03-11' })],
        bankRows: [bankRow({ id: 'before-seam', day: '2026-03-09' })],
        seamStart,
      }),
    ).toEqual({ 0: 'before-seam' });
  });

  it('pairs only rows of the same account, type and amount', () => {
    const day = '2026-03-10';
    expect(
      pair({
        fileRows: [fileRow({ key: 0, day })],
        bankRows: [
          bankRow({ id: 'other-amount', day, amountKey: '30.01' }),
          { ...bankRow({ id: 'other-type', day }), transactionType: TRANSACTION_TYPES.income },
          { ...bankRow({ id: 'other-account', day }), accountId: 'account-2' },
        ],
      }),
    ).toEqual({});
  });
});
