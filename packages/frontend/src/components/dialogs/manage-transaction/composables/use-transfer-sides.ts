import { TRANSACTION_TYPES, type TransactionModel } from '@bt/shared/types';
import { type Ref, computed, watch } from 'vue';

import { isOutOfWalletAccount } from '../helpers';
import type { TransferSide, UI_FORM_STRUCT } from '../types';
import {
  type MergedField,
  type SideField,
  captureMergedField,
  getFormSideAccounts,
  getSplittableFields,
  isFieldSplit,
  mergeField,
  resolveSideForm,
  splitField,
  swapSides,
} from '../utils/transfer-sides';

/** Which details of the form's transfer are set for each side, and which side the top-level ones belong to. */
export const useTransferSides = ({
  form,
  transaction,
  linkedTransaction,
  isDisabled,
}: {
  form: Ref<UI_FORM_STRUCT>;
  transaction: Ref<TransactionModel | undefined>;
  linkedTransaction: Ref<TransactionModel | null>;
  isDisabled: Ref<boolean>;
}) => {
  // Linking two existing rows saves neither row's details.
  const sideAccounts = computed(() => (linkedTransaction.value ? null : getFormSideAccounts({ form: form.value })));
  const splittableFields = computed(() => (sideAccounts.value ? getSplittableFields({ form: form.value }) : []));

  const mergedFields = new Map<SideField, MergedField>();
  const toggle = ({ field }: { field: SideField }) => {
    const params = { form: form.value, field };
    if (isFieldSplit(params)) {
      mergedFields.set(field, captureMergedField(params));
      form.value.toSide = mergeField(params);
    } else {
      form.value.toSide = splitField({ ...params, merged: mergedFields.get(field) });
    }
  };
  const sideFieldProps = ({ field }: { field: SideField }) => ({
    accounts: splittableFields.value.includes(field) ? sideAccounts.value : null,
    isSplit: isFieldSplit({ form: form.value, field }),
    disabled: isDisabled.value,
    onToggle: () => toggle({ field }),
  });

  const isSideExcluded = ({ side }: { side: TransferSide }) =>
    Boolean(resolveSideForm({ form: form.value, side }).excludeFromStats);
  const setSideExcluded = ({ side, isExcluded }: { side: TransferSide; isExcluded: boolean }) => {
    // Read before the "From" write: a shared flag would carry it over to the "To" side.
    const isToExcluded = side === 'to' ? isExcluded : isSideExcluded({ side: 'to' });
    if (side === 'from') form.value.excludeFromStats = isExcluded;
    form.value.toSide = { ...form.value.toSide, excludeFromStats: isToExcluded };
  };

  // An income row is the "To" side of its pair, so its own values have to be the top-level ones once
  // the pair ends, by a type switch or by an account. "Out of wallet" as "To" leaves the "From" row.
  const isToSideAlone = computed(
    () =>
      transaction.value?.transactionType === TRANSACTION_TYPES.income &&
      !getFormSideAccounts({ form: form.value }) &&
      !(form.value.toAccount && isOutOfWalletAccount(form.value.toAccount)),
  );
  let areSidesSwapped = false;
  watch(isToSideAlone, (isAlone) => {
    if (areSidesSwapped === isAlone) return;
    areSidesSwapped = isAlone;
    Object.assign(form.value, swapSides({ form: form.value }));
  });

  /** Forgets what belonged to the form's previous values. */
  const resetSides = () => {
    mergedFields.clear();
    areSidesSwapped = false;
  };

  return { sideAccounts, splittableFields, sideFieldProps, isSideExcluded, setSideExcluded, resetSides };
};
