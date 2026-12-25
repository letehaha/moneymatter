import {
  ACCOUNT_CATEGORIES,
  type AccountModel,
  type OppositeLegDetails,
  type RecordId,
  TRANSACTION_TYPES,
  type TransactionModel,
  isTwoLegTransfer,
} from '@bt/shared/types';
import { isEqual, omit, pick, pickBy, xor } from 'lodash-es';

import { getFormLoanPayment, isOutOfWalletAccount, isTxEditableAsManual } from '../helpers';
import { FORM_TYPES, type TransferSide, type TransferSideValues, type UI_FORM_STRUCT } from '../types';
import { resolveFormLocation } from './resolve-form-location';

/** Form keys behind each detail that can differ between the two sides of a transfer. */
const SIDE_FIELD_KEYS = {
  paymentType: ['paymentType'],
  category: ['transferCategory'],
  payee: ['payeeId'],
  note: ['note'],
  tags: ['tagIds'],
  externalUrl: ['externalUrl'],
  externalReference: ['externalReference'],
  location: ['latitude', 'longitude'],
  excludeFromStats: ['excludeFromStats'],
} as const satisfies Record<string, readonly (keyof TransferSideValues)[]>;

export type SideField = keyof typeof SIDE_FIELD_KEYS;

type SidesForm = Pick<UI_FORM_STRUCT, 'type' | 'account' | 'toAccount' | 'toPortfolio' | 'loan'>;

const ALL_SIDE_FIELDS = Object.keys(SIDE_FIELD_KEYS) as SideField[];
/** These belong to one user, so a side on another user's account can't take the caller's. */
const OWNER_SCOPED_FIELDS: SideField[] = ['category', 'payee', 'tags', 'excludeFromStats'];
/** Only the cash side of a loan payment counts anywhere, so the rest would have no effect on the loan side. */
const LOAN_PAYMENT_SIDE_FIELDS: SideField[] = ['note'];
const OWNER_SCOPED_DETAILS: (keyof OppositeLegDetails)[] = ['categoryId', 'payeeId', 'tagIds', 'excludeFromStats'];

const isOwnAccount = ({ account }: { account: AccountModel }) => !account.share || account.share.isOwner === true;
const isLoanAccount = ({ account }: { account: AccountModel }) => account.accountCategory === ACCOUNT_CATEGORIES.loan;

/** The accounts of the two sides, or null when the form describes a single row. */
export const getFormSideAccounts = ({ form }: { form: SidesForm }): Record<TransferSide, AccountModel> | null => {
  if (!form.account) return null;
  const loanPayment = getFormLoanPayment({ form });
  if (loanPayment) return { from: form.account, to: loanPayment.account };
  if (form.type !== FORM_TYPES.transfer || !form.toAccount || form.toPortfolio) return null;
  if (isOutOfWalletAccount(form.account) || isOutOfWalletAccount(form.toAccount)) return null;
  return { from: form.account, to: form.toAccount };
};

export const getSplittableFields = ({ form }: { form: SidesForm }): SideField[] => {
  const accounts = getFormSideAccounts({ form });
  if (!accounts) return [];
  if (isLoanAccount({ account: accounts.to })) return LOAN_PAYMENT_SIDE_FIELDS;
  if (Object.values(accounts).every((account) => isOwnAccount({ account }))) return ALL_SIDE_FIELDS;
  return ALL_SIDE_FIELDS.filter((field) => !OWNER_SCOPED_FIELDS.includes(field));
};

export const isFieldSplit = ({
  form,
  field,
}: {
  form: SidesForm & Pick<UI_FORM_STRUCT, 'toSide'>;
  field: SideField;
}): boolean =>
  SIDE_FIELD_KEYS[field].some((key) => key in (form.toSide ?? {})) && getSplittableFields({ form }).includes(field);

const getFieldKeys = ({ fields }: { fields: SideField[] }) =>
  fields.flatMap((field): readonly (keyof TransferSideValues)[] => SIDE_FIELD_KEYS[field]);

/** Form keys the "To" side has its own value of. */
export const getSplitKeys = ({ form }: { form: SidesForm & Pick<UI_FORM_STRUCT, 'toSide'> }) =>
  getFieldKeys({ fields: getSplittableFields({ form }) }).filter((key) => key in (form.toSide ?? {}));

const pickSideValues = ({ values, fields }: { values: TransferSideValues; fields: SideField[] }): TransferSideValues =>
  pick(values, getFieldKeys({ fields }));

/** The form as one side sees it: the "To" side's own values replace the shared ones. */
export const resolveSideForm = ({ form, side }: { form: UI_FORM_STRUCT; side: TransferSide }): UI_FORM_STRUCT =>
  side === 'to' && form.toSide
    ? { ...form, ...pickSideValues({ values: form.toSide, fields: getSplittableFields({ form }) }) }
    : form;

/** What a merge hides: the "To" side's own values, and the shared one they gave way to. */
export interface MergedField {
  shared: string;
  toSide: TransferSideValues;
}

export const captureMergedField = ({ form, field }: { form: UI_FORM_STRUCT; field: SideField }): MergedField => ({
  shared: toComparable({ values: form, field }),
  toSide: pickSideValues({ values: form.toSide ?? {}, fields: [field] }),
});

/**
 * Gives the "To" side its own value of the field: the one an earlier merge hid while the shared
 * value is still the same, otherwise a copy of the shared value.
 */
export const splitField = ({
  form,
  field,
  merged,
}: {
  form: UI_FORM_STRUCT;
  field: SideField;
  merged?: MergedField;
}): TransferSideValues => ({
  ...form.toSide,
  ...(merged && merged.shared === toComparable({ values: form, field })
    ? merged.toSide
    : Object.fromEntries(
        SIDE_FIELD_KEYS[field].map((key) => [key, key === 'tagIds' ? [...(form.tagIds ?? [])] : form[key]]),
      )),
});

/** Drops the "To" side's own value, so the "From" one covers both sides again. */
export const mergeField = ({
  form,
  field,
}: {
  form: Pick<UI_FORM_STRUCT, 'toSide'>;
  field: SideField;
}): TransferSideValues => omit(form.toSide, getFieldKeys({ fields: [field] }));

/**
 * Exchanges the two sides' values. A single row shows the top-level ones, so a row on the "To" side
 * has to be swapped when its form stops describing a pair, and again when it describes one.
 */
export const swapSides = ({ form }: { form: UI_FORM_STRUCT }): Partial<UI_FORM_STRUCT> => {
  const { toSide } = form;
  if (!toSide) return {};
  const keys = Object.keys(toSide) as (keyof TransferSideValues)[];
  return { ...toSide, toSide: Object.fromEntries(keys.map((key) => [key, form[key]])) };
};

const toComparable = ({ values, field }: { values: TransferSideValues; field: SideField }): string => {
  switch (field) {
    case 'tags':
      return JSON.stringify([...(values.tagIds ?? [])].sort());
    case 'excludeFromStats':
      return String(Boolean(values.excludeFromStats));
    case 'category':
      return values.transferCategory === undefined ? 'unresolved' : (values.transferCategory?.id ?? '');
    case 'paymentType':
      return values.paymentType?.value ?? '';
    case 'location':
      return JSON.stringify([values.latitude ?? null, values.longitude ?? null]);
    case 'payee':
      return values.payeeId ?? '';
    default:
      return values[field] || '';
  }
};

export const hasSideValue = ({
  form,
  field,
}: {
  form: TransferSideValues & Pick<UI_FORM_STRUCT, 'toSide'>;
  field: SideField;
}): boolean =>
  [form, form.toSide ?? {}].some((values) => toComparable({ values, field }) !== toComparable({ values: {}, field }));

/** The rows of a pair by side. A row without its partner is `from`, whatever its type. */
export const getPairSides = ({
  transaction,
  oppositeTransaction,
}: {
  transaction: TransactionModel;
  oppositeTransaction: TransactionModel | null | undefined;
}): { from: TransactionModel; to: TransactionModel | null | undefined } =>
  oppositeTransaction && transaction.transactionType === TRANSACTION_TYPES.income
    ? { from: oppositeTransaction, to: transaction }
    : { from: transaction, to: oppositeTransaction };

/** Form values for a stored pair: what the sides share stays top-level, what differs goes to `toSide`. */
export const buildSideValues = ({
  form,
  from,
  to,
}: {
  form: SidesForm;
  from: TransferSideValues;
  to: TransferSideValues;
}): Partial<UI_FORM_STRUCT> => {
  const fields = getSplittableFields({ form });
  const differing = fields.filter(
    (field) => toComparable({ values: from, field }) !== toComparable({ values: to, field }),
  );
  return {
    ...pickSideValues({ values: from, fields }),
    ...(differing.length ? { toSide: pickSideValues({ values: to, fields: differing }) } : {}),
  };
};

/** The side the edited row ends up on. A row the bank owns keeps its direction; any other is saved as the "From" one. */
export const getBaseSide = ({
  transaction,
  isRecordBankLocked,
}: {
  transaction: TransactionModel;
  isRecordBankLocked: boolean;
}): TransferSide =>
  !isTxEditableAsManual({ transaction, isRecordBankLocked }) && transaction.transactionType === TRANSACTION_TYPES.income
    ? 'to'
    : 'from';

/** A category missing from the caller's list stays `undefined`: it is unknown, so it must not be written. */
const toSideDetails = ({ values }: { values: TransferSideValues }): OppositeLegDetails => ({
  note: values.note || null,
  externalUrl: values.externalUrl?.trim() || null,
  externalReference: values.externalReference?.trim() || null,
  location: resolveFormLocation(values) ?? null,
  paymentType: values.paymentType?.value,
  categoryId: values.transferCategory === undefined ? undefined : (values.transferCategory?.id ?? null),
  payeeId: (values.payeeId as RecordId | null | undefined) ?? null,
  tagIds: values.tagIds ?? [],
  excludeFromStats: Boolean(values.excludeFromStats),
});

const toStoredDetails = ({ transaction }: { transaction: TransactionModel }): OppositeLegDetails => ({
  note: transaction.note || null,
  externalUrl: transaction.externalUrl || null,
  externalReference: transaction.externalReference || null,
  location: transaction.location ?? null,
  paymentType: transaction.paymentType,
  categoryId: transaction.categoryId ?? null,
  payeeId: transaction.payeeId ?? null,
  tagIds: transaction.tags?.map((tag) => tag.id) ?? [],
  excludeFromStats: Boolean(transaction.excludeFromStats),
});

/** Details whose form value differs from the stored row; `null` or an empty list clears one. */
export const getChangedDetails = ({
  values,
  transaction,
}: {
  values: TransferSideValues;
  transaction: TransactionModel;
}): OppositeLegDetails => {
  const next = toSideDetails({ values });
  const stored = toStoredDetails({ transaction });
  return pickBy(next, (value, key) => {
    if (key === 'tagIds') return xor(next.tagIds, stored.tagIds).length > 0;
    return value !== undefined && !isEqual(value, stored[key as keyof OppositeLegDetails]);
  });
};

export const isStoredPair = ({ transaction }: { transaction: TransactionModel }): boolean =>
  isTwoLegTransfer(transaction.transferNature) && !!transaction.transferId;

/**
 * Details of the side the request does not address, or undefined when they simply follow the other
 * side. Sending them, even empty, stops the API from copying: a new pair gets every detail of that
 * side, a stored one only what changed.
 */
export const buildOppositeLeg = ({
  form,
  side,
  transaction,
  oppositeTransaction,
}: {
  form: UI_FORM_STRUCT;
  /** The side these details are for. */
  side: TransferSide;
  /** The edited row; unset for a new one. */
  transaction?: TransactionModel;
  oppositeTransaction?: TransactionModel | null;
}): OppositeLegDetails | undefined => {
  const accounts = getFormSideAccounts({ form });
  if (!accounts) return undefined;

  const isLoanPayment = isLoanAccount({ account: accounts.to });
  const sideForm = resolveSideForm({ form, side });
  // A loan payment's category is in `category`, and the API refuses to clear it.
  const values = isLoanPayment ? { ...sideForm, transferCategory: form.category ?? undefined } : sideForm;
  const unavailable = [
    ...(Object.values(accounts).every((account) => isOwnAccount({ account })) ? [] : OWNER_SCOPED_DETAILS),
    ...(isLoanPayment ? (['payeeId', 'tagIds'] as const) : []),
  ];

  if (transaction && isStoredPair({ transaction })) {
    if (!oppositeTransaction) return {};
    const changed = getChangedDetails({ values, transaction: oppositeTransaction });
    if (!isLoanPayment) return omit(changed, unavailable);
    // Only the note is set for the loan side; the rest follows an edit of the cash side.
    const cashChanges = getChangedDetails({ values, transaction });
    return omit({ ...omit(cashChanges, 'note'), ...pick(changed, 'note') }, unavailable);
  }

  if (isLoanPayment && !isFieldSplit({ form, field: 'note' })) return undefined;
  return omit(toSideDetails({ values }), unavailable);
};
