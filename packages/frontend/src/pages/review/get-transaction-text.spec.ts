import { describe, expect, it } from 'vitest';

import { getTransactionText } from './get-transaction-text';

describe('getTransactionText', () => {
  it.each([
    { payeeName: 'Lidl', note: 'LIDL 0042', title: 'Lidl', subtitle: 'Everyday' },
    { payeeName: undefined, note: 'LIDL 0042', title: 'LIDL 0042', subtitle: 'Everyday' },
    { payeeName: undefined, note: ' ', title: 'Everyday', subtitle: undefined },
    { payeeName: undefined, note: null, title: 'Everyday', subtitle: undefined },
  ])('payee $payeeName, note $note', ({ payeeName, note, title, subtitle }) => {
    expect(getTransactionText({ payeeName, note, accountName: 'Everyday' })).toEqual({ title, subtitle });
  });
});
