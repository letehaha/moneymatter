import { isAfter } from 'date-fns';

import { FORM_TYPES, type TransactionPrefill, type UI_FORM_STRUCT } from '../types';

// The next entry starts as a plain row, which can't be dated in the future.
export const formToCreateMorePrefill = ({ form, now }: { form: UI_FORM_STRUCT; now: Date }): TransactionPrefill => ({
  type: form.type,
  account: form.account,
  toAccount: form.type === FORM_TYPES.transfer ? (form.toAccount ?? null) : null,
  amount: null,
  time: isAfter(form.time, now) ? now : form.time,
  paymentType: form.paymentType,
});
