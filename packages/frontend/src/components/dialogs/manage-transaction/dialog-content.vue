<script lang="ts" setup>
import AccountLogo from '@/components/common/account-logo.vue';
import CurrencyChip from '@/components/common/currency-chip.vue';
import { getExchangeRatePair } from '@/api/currencies';
import { loadTransactionById } from '@/api/transactions';
import { OUT_OF_WALLET_ACCOUNT_MOCK, VERBOSE_PAYMENT_TYPES, VUE_QUERY_CACHE_KEYS } from '@/common/const';
import type { FormattedCategory } from '@/common/types';
import { getMaxLoanPayment, isLoanPaymentPreAnchor } from '@/common/utils/loan-payment';
import { isBankAccount, isBankLockedLeg } from '@/common/utils/bank-row-permissions';
import { isHttpUrl } from '@/common/utils/external-url';
import { isValuation } from '@/common/utils/valuation-dates';
import { isMacPlatform } from '@/common/utils/platform';
import { findFirstFormattedCategory, getArchivedCategoryIds, getInitialCategory } from '@/stores/categories/helpers';
import { captureException } from '@/lib/sentry';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import CategorySelectField from '@/components/fields/category-select-field.vue';
import PayeeSelectField from '@/components/fields/payee-select-field.vue';
import DateField from '@/components/fields/date-field.vue';
import InputField from '@/components/fields/input-field.vue';
import AccountSelectField from '@/components/fields/account-select-field.vue';
import SelectField from '@/components/fields/select-field.vue';
import TagSelectField from '@/components/fields/tag-select-field.vue';
import TextareaField from '@/components/fields/textarea-field.vue';
import { Button } from '@/components/lib/ui/button';
import HintIcon from '@/components/common/hint-icon.vue';
import FieldHint from '@/components/common/field-hint.vue';
import { Checkbox } from '@/components/lib/ui/checkbox';
import { Switch } from '@/components/lib/ui/switch';
import { cn } from '@/lib/utils';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useNotificationCenter } from '@/components/notification-center';
import { useFormValidation } from '@/composable/form-validator';
import { useCurrencyDecimalRule } from '@/composable/use-currency-decimal-rule';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import {
  formatUIAmount,
  getCurrencyDecimals,
  getSmallestCurrencyUnit,
  roundToDecimals,
  toLocalCurrencyNumber,
} from '@/js/helpers';
import { flattenCategories } from '@/pages/import-export/utils/flatten-categories';
import { NO_LOAN_RULES, getLoanPaymentRules } from '@/common/utils/loan-payment-rules';
import { ROUTES_NAMES } from '@/routes/constants';
import { useAccountsStore, useCategoriesStore, useCurrenciesStore, useTagsStore, useUserStore } from '@/stores';
import {
  isDedicatedFlowAccountCategory,
  isTwoLegTransfer,
  ACCOUNT_CATEGORIES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  type AccountModel,
  type TransactionLocation,
  type TransactionModel,
} from '@bt/shared/types';
import { useQuery } from '@tanstack/vue-query';
import { pick } from 'lodash-es';
import { between, helpers, maxLength, minValue, required } from '@vuelidate/validators';
import { createReusableTemplate, useEventListener, watchOnce } from '@vueuse/core';
import { endOfDay, format } from 'date-fns';
import {
  AlertTriangleIcon,
  CommandIcon,
  CopyIcon,
  CornerDownLeftIcon,
  LayersIcon,
  SplitIcon,
  Trash2Icon,
  XIcon,
} from '@lucide/vue';
import { storeToRefs } from 'pinia';
import MarkReviewedButton from '@/components/common/mark-reviewed-button.vue';
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import { DialogClose, DialogTitle } from 'reka-ui';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';

import AccountField from './components/account-field.vue';
import ExternalUrlField from './components/external-url-field.vue';
import FormRow from './components/form-row.vue';
import DestinationPanel from './components/destination-panel.vue';
import LinkTransactionSection from './components/link-transaction-section.vue';
import PlannedToggle from './components/planned-toggle.vue';
import ManualMatchNotice from './components/manual-match-notice.vue';
import PlannedUnlockHint from './components/planned-unlock-hint.vue';
import PortfolioLinkedView from './components/portfolio-linked-view.vue';
import ManagedValueView from './components/managed-value-view.vue';
import VentureLinkedView from './components/venture-linked-view.vue';
import LoanPaymentField from './components/loan-payment/loan-payment-field.vue';
import MarkAsRefundField from './components/mark-as-refund/mark-as-refund-field.vue';
import AmountWithCurrencyField from './components/amount-with-currency-field.vue';
import LabelPill from './components/label-pill.vue';
import LocationField from './components/location-field.vue';
import PaymentLegsField from './components/payment-legs-field.vue';
import SideFields from './components/side-fields.vue';
import SplitDialog from './components/split-dialog.vue';
import TransactionAttachments from './components/transaction-attachments.vue';
import TypeSelector from './components/type-selector.vue';
import TemplateFormDialog from './components/templates/template-form-dialog.vue';
import TemplatesDrawer from './components/templates/templates-drawer.vue';
import TemplatesPanel from './components/templates/templates-panel.vue';
import { openCreateTransactionDialog } from '@/composable/global-state/create-transaction-dialog';
import { useAccountAccess } from '@/composable/use-account-access';
import {
  resolveDefaultAccount as resolvePreselectableAccount,
  useAccountDropdownPrefs,
} from '@/composable/use-account-dropdown-prefs';
import { useAccountCategories } from '@/composable/data-queries/categories';
import { useLoans } from '@/composable/data-queries/loans';
import { usePortfolios } from '@/composable/data-queries/portfolios';

import {
  getRefundInfo,
  useDeleteTransaction,
  useSubmitTransaction,
  useTransferFormLogic,
  useUnlinkTransactions,
} from './composables';
import type { TransferDestinationType } from './composables/transfer-form';
import { useDefaultPaymentType } from './composables/use-default-payment-type';
import { useFieldReveal } from './composables/use-field-reveal';
import { useOptionalFields } from './composables/use-optional-fields';
import { useTransferSides } from './composables/use-transfer-sides';
import { formToCreateMorePrefill } from './utils/form-to-create-more-prefill';
import { formToDuplicatePrefill } from './utils/form-to-duplicate-prefill';
import { canDuplicateTransaction } from './utils/can-duplicate-transaction';
import { resolveAccountPaymentType } from './utils/resolve-account-payment-type';
import { getBaseSide, getPairSides, getSplitKeys, isFieldSplit } from './utils/transfer-sides';
import { useTransactionTemplating } from './composables/use-transaction-templating';
import { useAutoTagApply } from '@/composable/use-auto-tag-apply';
import { useUserSettings } from '@/composable/data-queries/user-settings';

import {
  canDeleteTransaction,
  getLoanPaymentLegs,
  getPayeeCategory,
  getUnlistedCategoryIds,
  realignLoanPayment,
  getFormLoanPayment,
  isLoanLinkRemoved,
  isPaymentTransaction,
  isTxEditableAsManual,
  prepopulateForm,
} from './helpers';
import {
  FORM_TYPES,
  type FormLoanPayment,
  type FormPaymentLeg,
  type TransactionPrefill,
  type TransferSide,
  type TransferSideValues,
  UI_FORM_STRUCT,
} from './types';
import { canSuggestOriginalAmount, resolveSuggestedOriginalAmount } from './utils/suggest-original-amount';
import {
  getPaymentLegExcessDecimals,
  hasPaymentParts,
  isPaymentLegIncomplete,
  sumMainWithCreatedLegs,
  sumPaymentRows,
} from './utils/payment-legs';

defineOptions({
  name: 'record-form',
});

interface CreateRecordModalProps {
  transaction?: TransactionModel;
  oppositeTransaction?: TransactionModel;
  /** Creation-mode starting values, laid over the form defaults. */
  prefill?: TransactionPrefill;
  /** Creation-mode files uploaded to the new row right after it is created. */
  initialAttachments?: File[];
  /** "Create more" toggle; left undefined, the host can't keep the dialog open and the toggle is hidden. */
  createMore?: boolean;
}

const props = withDefaults(defineProps<CreateRecordModalProps>(), {
  transaction: undefined,
  oppositeTransaction: undefined,
  prefill: undefined,
  initialAttachments: () => [],
  createMore: undefined,
});

// Keep `transaction` as the user-facing primary tx (set by useManageTransactionDialog
// — for external transfers, this is always the external side). Form-data mapping
// (which side is "from"/"to") is handled in prepopulateForm based on transactionType.
// A loan payment is the exception: its loan leg is read-only, so the cash leg is the primary.
const isOpenedOnLoanLeg = computed(
  () =>
    props.transaction?.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan &&
    props.transaction.transactionType === TRANSACTION_TYPES.income &&
    !!props.oppositeTransaction,
);
const transaction = computed(() => (isOpenedOnLoanLeg.value ? props.oppositeTransaction : props.transaction));
const oppositeTransaction = computed(() => (isOpenedOnLoanLeg.value ? props.transaction : props.oppositeTransaction));
// A transfer is reviewed on its outgoing side, whichever side the dialog opened on.
const reviewSubjectIds = computed(() => [transaction.value, oppositeTransaction.value].flatMap((tx) => tx?.id ?? []));

const emit = defineEmits<{
  'close-modal': [];
  created: [result: { transaction: TransactionModel | undefined; attachmentsFailed: boolean }];
  'update:createMore': [value: boolean];
  /** Saved and staying open: the host remounts this content with `prefill` for the next entry. */
  'keep-open': [payload: { prefill: TransactionPrefill }];
}>();
const closeModal = () => {
  emit('close-modal');
};

const isPortfolioLinkedView = computed(
  () => !!props.transaction && props.transaction.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio,
);

const isVentureLinkedView = computed(
  () => !!props.transaction && props.transaction.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_venture,
);

const route = useRoute();
const { t } = useI18n();
watch(() => route.path, closeModal);

const { systemCurrencies } = storeToRefs(useCurrenciesStore());
const {
  accounts: allAccounts,
  accountsRecord,
  isAccountsFetched,
  txTargetableAccountsActiveFirst,
  txTargetableSourceAccountsActiveFirst,
  manualSourceAccountsActiveFirst,
  ownAssetAndVehicleAccounts,
  plannedTargetableAccountsActiveFirst,
} = storeToRefs(useAccountsStore());

// Vehicle balance-adjustments are reused `transfer_out_wallet` rows on a
// vehicle-category account. Editing them in this generic dialog would let the
// user desync amount/date from Vehicle.valueAnchor (which the override service
// keeps in sync). A valuation's amount is derived from its value the same way.
// Lock the form and bounce them to the page that sets the value.
const isManagedValueView = computed(() => {
  if (!props.transaction) return false;
  if (isValuation({ transaction: props.transaction })) return true;
  if (props.transaction.transferNature !== TRANSACTION_TRANSFER_NATURE.transfer_out_wallet) return false;
  const account = accountsRecord.value[props.transaction.accountId];
  return account?.accountCategory === ACCOUNT_CATEGORIES.vehicle;
});
// A portfolio, a venture deal, a vehicle or a value entry owns the row's money, so only its details are editable.
const isDetailsOnly = computed(
  () => isPortfolioLinkedView.value || isVentureLinkedView.value || isManagedValueView.value,
);
const titleKey = computed(() => {
  if (isFormCreation.value) return 'dialogs.manageTransaction.addTitle';
  if (isPortfolioLinkedView.value) return 'dialogs.manageTransaction.portfolioLinked.title';
  if (isVentureLinkedView.value) return 'dialogs.manageTransaction.ventureLinked.title';
  if (props.transaction && isValuation({ transaction: props.transaction })) {
    return 'dialogs.manageTransaction.valuationLinked.title';
  }
  if (isManagedValueView.value) return 'dialogs.manageTransaction.vehicleLinked.title';
  return isReadOnly.value ? 'dialogs.manageTransaction.detailsTitle' : 'dialogs.manageTransaction.editTitle';
});
const { formattedCategories, categoriesMap } = storeToRefs(useCategoriesStore());
const isMac = isMacPlatform();
const { user: currentUser } = storeToRefs(useUserStore());
const tagsStore = useTagsStore();
// Load tags when the dialog opens
tagsStore.loadTags();

const isMobileView = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);

const isFormCreation = computed(() => !props.transaction);
const { defaultPaymentType } = useDefaultPaymentType();

const form = ref<UI_FORM_STRUCT>({
  amount: null,
  account: null,
  toAccount: null,
  toPortfolio: null,
  portfolioCashAlreadyReflected: false,
  targetAmount: null,
  category: getInitialCategory({ categories: formattedCategories.value }),
  transferCategory: null,
  time: new Date(),
  paymentType: defaultPaymentType.value,
  note: undefined,
  externalUrl: undefined,
  externalReference: undefined,
  latitude: undefined,
  longitude: undefined,
  type: FORM_TYPES.expense,
  refundedByTxs: undefined,
  refundsTx: undefined,
  tagIds: [],
  payeeId: null,
  categoryUserTouched: false,
  isPlanned: false,
  excludeFromStats: false,
  linkedAssetId: null,
  originalAmount: null,
  originalCurrency: null,
});

watch(
  () => form.value.account,
  (account) => {
    if (!isFormCreation.value || form.value.paymentTypeUserTouched) return;
    form.value.paymentType = resolveAccountPaymentType({ account, fallback: defaultPaymentType.value });
  },
);

// PayeeField → category auto-fill (one-shot) + tag auto-apply.
// The form is unaware whether the category was set by the user or by Payee
// auto-fill; mark `categoryUserTouched` whenever the user opens the picker so
// later Payee selections respect their intent. The Payee's explicit default
// wins; the top (most-used) category is a fallback so users who never set
// defaults still get a useful suggestion.
//
// Tags use a different model — see `useAutoTagApply`. In edit mode its
// trackers start empty, so the row's saved tags count as manual: a payee or
// category change only adds, never removes. Prepopulation sets `payeeId` and
// `category` without going through the clear path, consistent with that.
const formTagIds = computed({
  get: () => form.value.tagIds ?? [],
  set: (value: string[]) => {
    form.value.tagIds = value;
  },
});
const { apply: applyAutoTags, reset: resetAutoTagTracking } = useAutoTagApply({
  tagIds: formTagIds,
  sources: {
    payee: () => form.value.payeeId,
    category: () => form.value.category?.id,
  },
  // Transfers carry no category.
  suspended: { category: () => form.value.type === FORM_TYPES.transfer },
});
const applyCategoryTags = ({ category }: { category: FormattedCategory | null }) => {
  if (!category) return;
  applyAutoTags({ source: 'category', autoTagIds: category.defaultTagIds });
};
const handlePayeeSelected = ({
  defaultCategoryId,
  topCategoryId,
  defaultTagIds,
  defaultLocation,
}: {
  payeeId: string;
  defaultCategoryId: string | null;
  topCategoryId: string | null;
  defaultTagIds: string[];
  defaultLocation: TransactionLocation | null;
}) => {
  applyAutoTags({ source: 'payee', autoTagIds: defaultTagIds });

  if (defaultLocation && form.value.latitude == null && form.value.longitude == null) {
    form.value.latitude = defaultLocation.latitude;
    form.value.longitude = defaultLocation.longitude;
  }

  if (form.value.categoryUserTouched) return;
  const match = getPayeeCategory({
    categories: effectiveFormattedCategories.value,
    defaultCategoryId,
    topCategoryId,
  });
  if (!match) return;
  form.value.category = match;
  applyCategoryTags({ category: match });
};
const handleCategoryPicked = (category: FormattedCategory | null) => {
  form.value.categoryUserTouched = true;
  applyCategoryTags({ category });
};

const transferDestinationType = ref<TransferDestinationType>('account');

const { data: portfolios } = usePortfolios();

const { addInfoNotification, addErrorNotification, addSuccessNotification } = useNotificationCenter();

const {
  isInitialRefundsDataLoaded,
  initialRefundsFormSlice,
  hasInAppRefundLinks,
  isRefundsLoadFailed,
  hasExternalRefundLink,
  savedRefundShares,
  isRefundSharesOverAssigned,
  isOriginalRefundsOverriden,
  refundTransactionsTypeBasedOnFormType,
} = getRefundInfo({
  initialTransaction: transaction.value,
  form,
  onRefundLinkCleared: () => {
    addInfoNotification(t('dialogs.manageTransaction.markAsRefund.linkRemovedOnTypeChange'));
  },
});

watchOnce(
  initialRefundsFormSlice,
  (value) => {
    form.value = Object.assign(form.value, value);
  },
  { deep: true },
);

const linkedTransaction = ref<TransactionModel | null>(null);

// Split dialog state
const isSplitDialogOpen = ref(false);

const hasSplits = computed(() => form.value.splits && form.value.splits.length > 0);

const isMultiAccount = computed(() => form.value.paymentLegs !== undefined);
const isSavedMultiAccount = computed(() => hasPaymentParts({ transaction: transaction.value }));
const hasLinkedPaymentLegs = computed(() => Boolean(form.value.paymentLegs?.some((leg) => leg.isLinked)));
const showLegErrors = ref(false);
const setPaymentLegs = (legs: FormPaymentLeg[]) => {
  form.value.paymentLegs = legs.length ? legs : undefined;
};
const toggleMultiAccount = () => {
  showLegErrors.value = false;
  if (isMultiAccount.value) {
    // A locked main's amount is never sent, so a merged total would show but not save.
    if (isEditableAsManual.value) {
      form.value.amount = sumMainWithCreatedLegs({
        mainAmount: form.value.amount,
        legs: form.value.paymentLegs ?? [],
        mainCurrencyCode: form.value.account?.currencyCode,
        decimals: amountDecimals.value,
      });
    }
    form.value.paymentLegs = undefined;
  } else {
    form.value.paymentLegs = [{ account: null, amount: null }];
  }
};
const splitsTotal = computed(() => {
  if (!form.value.splits) return 0;
  return form.value.splits.reduce((sum, split) => sum + (split.amount ?? 0), 0);
});

const toLeg = ({ tx }: { tx: TransactionModel | undefined }) => ({
  transaction: tx,
  account: tx ? accountsRecord.value[tx.accountId] : undefined,
});
const isRecordBankLocked = computed(() => isBankLockedLeg(toLeg({ tx: transaction.value })));
const isOppositeBankLocked = computed(() => isBankLockedLeg(toLeg({ tx: oppositeTransaction.value })));
// A bank row's account field is disabled outside transfers, so it is preselected here.
watch(
  () => isRecordBankLocked.value,
  (value) => {
    if (!value) return;
    if (transaction.value?.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet) return;
    if (isTwoLegTransfer(transaction.value?.transferNature)) return;

    nextTick(() => {
      if (transaction.value && accountsRecord.value[transaction.value.accountId]) {
        form.value.account = accountsRecord.value[transaction.value.accountId]!;
      }
    });
  },
  { immediate: true },
);

const pendingAttachments = ref<File[]>(props.initialAttachments);
const pendingToSideAttachments = ref<File[]>();

const isCreateMoreAvailable = computed(() => isFormCreation.value && props.createMore !== undefined);
let shouldKeepOpen = false;
let isHandedOffToNextEntry = false;

const { resolveDefaultAccount, rememberLastUsedAccount } = useAccountDropdownPrefs();
const submitMutation = useSubmitTransaction({
  onSuccess: ({ created, attachmentsFailed }) => {
    // Emitted for every creation submit: only a plain creation answers with the new row, and a
    // listener that prefilled the form needs to know when it did not get one.
    if (isFormCreation.value) {
      if (form.value.account) rememberLastUsedAccount({ id: form.value.account.id });
      emit('created', { transaction: created, attachmentsFailed: Boolean(attachmentsFailed) });
    }
    if (shouldKeepOpen) {
      addSuccessNotification(t('dialogs.manageTransaction.form.createMore.createdToast'));
      isHandedOffToNextEntry = true;
      emit('keep-open', { prefill: formToCreateMorePrefill({ form: form.value, now: new Date() }) });
      return;
    }
    closeModal();
  },
});
const unlinkMutation = useUnlinkTransactions({ onSuccess: closeModal });
const deleteMutation = useDeleteTransaction({ onSuccess: closeModal });
const isDeleteConfirmOpen = ref(false);
const isUnmatchPending = ref(false);

const isLoading = computed(
  () =>
    submitMutation.isPending.value ||
    unlinkMutation.isPending.value ||
    deleteMutation.isPending.value ||
    isUnmatchPending.value,
);

// Resolve the account whose share state drives auth + category routing. In edit mode
// it's the tx's parent account (immutable in this dialog); in create mode it's whatever
// the user has currently picked in the account-field.
const resolvedAccountId = computed(() => {
  if (transaction.value) return transaction.value.accountId;
  return form.value.account?.id ?? null;
});
const resolvedAccount = computed(() =>
  resolvedAccountId.value != null ? accountsRecord.value[resolvedAccountId.value] : undefined,
);
const {
  share: accountShare,
  isSharedWithCaller: isAccountSharedWithCaller,
  canMutateTx,
} = useAccountAccess(resolvedAccount);

const sharedAccountCategories = useAccountCategories({
  accountId: () => resolvedAccountId.value ?? undefined,
  enabled: isAccountSharedWithCaller,
});

const effectiveFormattedCategories = computed(() =>
  isAccountSharedWithCaller.value ? sharedAccountCategories.formatted.value : formattedCategories.value,
);
const effectiveCategoriesMap = computed(() =>
  isAccountSharedWithCaller.value ? sharedAccountCategories.map.value : categoriesMap.value,
);

// Treat both success and error as terminal so a failed fetch unblocks the form (the
// composable surfaces the error via toast). Without the `isError` branch, prepopulation
// would hang and the dialog would render a permanently-blank edit form on transient
// network failures.
const isCategoriesReady = computed(
  () =>
    !isAccountSharedWithCaller.value ||
    sharedAccountCategories.isSuccess.value ||
    sharedAccountCategories.isError.value,
);
// A loan payment whose loan account the caller can't see prepopulates as a transfer with no destination.
const isLoanUnavailable = computed(
  () =>
    isAccountsFetched.value &&
    transaction.value?.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan &&
    !getLoanPaymentLegs({
      transaction: transaction.value,
      oppositeTransaction: oppositeTransaction.value,
      accounts: accountsRecord.value,
    }),
);
const hasPrepopulated = ref(false);
// Until a shared account's categories load, the selected category may belong to another owner, and
// until a saved row fills the form, saving would clear its details.
const isSubmitBlocked = computed(
  () => (isFormCreation.value ? !isCategoriesReady.value : !hasPrepopulated.value) || isLoanUnavailable.value,
);

const canMutateCurrentTx = computed(() => canMutateTx(transaction.value, currentUser.value?.id));

// Lazy server-side write-access check, used only when the parent account isn't in the
// caller's local `accountsRecord` — typically when the row is visible via a tracker
// share but the account itself isn't shared with the caller. `useAccountAccess` can't
// decide that case (it has nothing to read), and the bulk list path intentionally
// skips `canEdit` to keep common reads cheap. Returns `null` until resolved.
const isAccountLocallyKnown = computed(() => {
  if (!transaction.value) return true;
  return !!accountsRecord.value[transaction.value.accountId];
});
const lazyCanEdit = ref<boolean | null>(null);
watch(
  transaction,
  async (tx) => {
    lazyCanEdit.value = null;
    if (!tx) return;
    if (isAccountLocallyKnown.value) return;
    try {
      const detail = await loadTransactionById({ id: tx.id });
      // Pessimistic default: only unlock the form when the server explicitly says
      // `canEdit: true`. A null detail (caller had no read claim) or a missing field
      // both fall through to read-only — submitting under uncertainty would 403.
      lazyCanEdit.value = detail?.canEdit === true;
    } catch (error) {
      // Form degrades to read-only on failure — the visible state change tells the
      // user the form is locked. Sentry capture surfaces transient failures (auth
      // expiry, server crash, network drop) so ops can distinguish them from a real
      // permission denial. A toast would be noisy on flaky networks.
      lazyCanEdit.value = false;
      captureException({ error, context: { source: 'lazyCanEditProbe', transactionId: tx.id } });
    }
  },
  { immediate: true },
);

// Read-only when the row is editable in principle (some claim) but the lazy check has
// either resolved to "no write" or is still in flight. While loading, we prefer the
// pessimistic "details" view so the user doesn't see an edit button flicker, then
// disappear. For account-locally-known txs we trust the synchronous local check.
const isReadOnly = computed(() => {
  if (!transaction.value) return false;
  if (isAccountLocallyKnown.value) return false;
  if (lazyCanEdit.value === null) return true;
  return !lazyCanEdit.value;
});
const isMutable = computed(() => canMutateCurrentTx.value && !isReadOnly.value);

const isFormFieldsDisabled = computed(() => isLoading.value || !isInitialRefundsDataLoaded.value || !isMutable.value);

const currentTxType = computed(() => form.value.type);
const isTransferTx = computed(() => currentTxType.value === FORM_TYPES.transfer);

const { sideAccounts, splittableFields, sideFieldProps, isSideExcluded, setSideExcluded, resetSides } =
  useTransferSides({ form, transaction, linkedTransaction, isDisabled: isFormFieldsDisabled });
// The "To" control is rendered only while the field is split, so its own value exists then.
const sideValues = ({ side }: { side: TransferSide }): TransferSideValues =>
  side === 'to' ? form.value.toSide! : form.value;

const isStatsExclusionPerSide = computed(() => splittableFields.value.includes('excludeFromStats'));

const { data: userSettings } = useUserSettings();
// A shared account lists its owner's categories, which the caller's own settings don't describe.
const unlistedCategoryIds = computed(() =>
  isAccountSharedWithCaller.value || userSettings.value?.ui?.transactionForm?.filterCategoriesByType === false
    ? undefined
    : getUnlistedCategoryIds({
        categories: formattedCategories.value,
        incomeCategoryIds: userSettings.value?.incomeCategoryIds,
        isIncome: currentTxType.value === FORM_TYPES.income,
      }),
);

const loanDestinationAccounts = computed(() =>
  txTargetableAccountsActiveFirst.value.filter((item) => item.accountCategory === ACCOUNT_CATEGORIES.loan),
);

const loanPayment = computed(() => getFormLoanPayment({ form: form.value }));
const isLoanSet = computed(() => !!loanPayment.value);
const isLoanRemoved = computed(() => isLoanLinkRemoved({ form: form.value }));
const guardedLoanAccount = computed(() => loanPayment.value?.account ?? null);

// Transfer kind is frozen on a live pair (backend rejects relabeling) – switching
// the pill mid-edit would 422. Lock it; unlink the transfer first to change destination type.
const isDestinationTypeLocked = computed(() => isTwoLegTransfer(transaction.value?.transferNature));

const {
  isAmountFieldDisabled,
  isTargetFieldVisible,
  isTargetAmountFieldDisabled,
  targetCurrency,
  fromAccountFieldDisabled,
  toAccountFieldDisabled,
  transferDestinationAccounts,
} = useTransferFormLogic({
  form,
  isTransferTx,
  isRecordBankLocked,
  isOppositeBankLocked,
  transaction: transaction.value,
  oppositeTransaction: oppositeTransaction.value,
  linkedTransaction,
  transferDestinationType,
});

// TODO:
// 1. Tx creation, validate that refAmount is less than refund refAmount. Use useFormValidation for
// that
// 2. When tx is opened, fetch refund, if there's any. For refund keep "Refund of", for base
// call it "Refunded by"
// 3. When editing, validate refAmount in the same way

const isEditableAsManual = computed(() =>
  isTxEditableAsManual({ transaction: transaction.value, isRecordBankLocked: isRecordBankLocked.value }),
);

// Edit mode keeps the toggle interactive only for plans: turning it off books the money for
// real on save, and a real row never turns back into a plan from here. Plans on accounts
// shared *with* the caller belong to the owner only.
const isSavedPlanTogglable = computed(
  () =>
    !isFormCreation.value &&
    Boolean(transaction.value?.isPlanned) &&
    !isAccountSharedWithCaller.value &&
    !isLoanSet.value,
);

// Loan and vehicle balances are recomputed by replaying transactions, and plans on
// accounts shared *with* the caller belong to the owner only.
const isPlannedToggleVisible = computed(() => {
  if (!isFormCreation.value) return isSavedPlanTogglable.value;
  if (isTransferTx.value || isLoanSet.value) return false;
  if (isAccountSharedWithCaller.value) return false;
  // Only a user with no accounts at all has nothing to plan against.
  if (!allAccounts.value?.length) return false;
  const account = resolvedAccount.value;
  if (!account) return true;
  return !isDedicatedFlowAccountCategory(account.accountCategory);
});

const isPlannedBadgeVisible = computed(
  () => !isFormCreation.value && Boolean(form.value.isPlanned) && !isSavedPlanTogglable.value,
);

const hintBankAccounts = computed(() =>
  isFormCreation.value && !form.value.isPlanned
    ? [form.value.account, isTransferTx.value ? form.value.toAccount : undefined].filter(
        (account): account is AccountModel => !!account && isBankAccount({ account }),
      )
    : [],
);
// A bank row merges only into a row its account owner typed, so a share recipient's row stays apart.
const bankBalanceHintKey = computed(() => {
  if (!hintBankAccounts.value.length) return null;
  return hintBankAccounts.value.every((account) => !account.share || account.share.isOwner)
    ? 'dialogs.manageTransaction.form.bankOwnsBalanceHint'
    : 'dialogs.manageTransaction.form.bankOwnsBalanceNoMergeHint';
});
const BANK_BALANCE_HINT_ID = 'manage-transaction:bank-owns-balance';
const isFromAccountBankHint = computed(
  () => !!form.value.account && hintBankAccounts.value.includes(form.value.account),
);
const isToAccountBankHint = computed(
  () => !!form.value.toAccount && hintBankAccounts.value.includes(form.value.toAccount),
);

const manualMatchLeg = computed(() => [transaction.value, oppositeTransaction.value].find((tx) => tx?.manualMatch));

const nonTransferSourceAccounts = computed(() =>
  form.value.isPlanned ? plannedTargetableAccountsActiveFirst.value : txTargetableSourceAccountsActiveFirst.value,
);

// In edit mode the toggle means "the money actually moved", which deserves its own wording.
const plannedTooltipOverride = computed(() =>
  isFormCreation.value ? undefined : t('dialogs.manageTransaction.form.plannedConfirmTooltip'),
);

watch(isPlannedToggleVisible, (isVisible) => {
  // Edit mode: visibility only shifts while shared-account access resolves; the saved
  // flag must survive that, so only creation-mode account switches reset it.
  if (!isFormCreation.value) return;
  if (isVisible || !form.value.isPlanned) return;
  form.value.isPlanned = false;
  addInfoNotification(t('dialogs.manageTransaction.form.plannedUnavailableNotification'));
});

// A future date is legitimate on a planned row, and plain rows in the wild already carry
// them, so only a date the user edits after unchecking gets validated.
const isDateUserTouched = ref(false);
const wasPlannedUnchecked = ref(false);

// Turning the mode off (or losing it to a type switch) strands a future date it had unlocked.
// Clear it so the user re-picks deliberately instead of submitting a date the backend rejects.
watch(
  () => form.value.isPlanned,
  (isPlanned, wasPlanned) => {
    if (isPlanned) return;
    if (wasPlanned) wasPlannedUnchecked.value = true;

    if (form.value.time && form.value.time.getTime() > Date.now()) {
      form.value.time = new Date();
    }
  },
);

const isPastDateRequired = computed(
  () => wasPlannedUnchecked.value && isDateUserTouched.value && !form.value.isPlanned,
);

const isCurrenciesDifferent = computed(() => {
  if (!form.value.account || !form.value.toAccount) return false;

  return form.value.account.currencyCode !== form.value.toAccount.currencyCode;
});

const currencyCode = computed(() => form.value.account?.currencyCode);

// Amount inputs keep only the decimals their currency stores.
// An account's amounts follow the account owner's definition of its currency (`currencyMeta`),
// which differs from the viewer's own list when a shared account's code is defined twice.
const amountDecimals = computed(() =>
  getCurrencyDecimals({ code: currencyCode.value, meta: form.value.account?.currencyMeta }),
);
const targetAmountDecimals = computed(() =>
  getCurrencyDecimals({ code: form.value.toAccount?.currencyCode, meta: form.value.toAccount?.currencyMeta }),
);
const amountDecimalRule = useCurrencyDecimalRule({ decimals: amountDecimals });
const targetAmountDecimalRule = useCurrencyDecimalRule({ decimals: targetAmountDecimals });
const originalAmountDecimalRule = useCurrencyDecimalRule({
  decimals: () => getCurrencyDecimals({ code: form.value.originalCurrency?.code }),
});

// --- Loan payment guards ---

// Credit already reflected in the loan's balance for THIS specific payment –
// mirrors the backend's `currentLegAmount`/`isSameDestination` pair in
// `updateTransaction`: a leg only counts when it already landed as an income
// row on the currently-selected loan account. Re-pointing to a different loan,
// or promoting a plain (never-transferred) transaction into a loan payment,
// starts from zero credit, since no prior write touched that account's
// balance. Naturally 0 in creation mode too (`transaction`/`oppositeTransaction`
// are both undefined there).
const existingLoanLegAmount = computed(() => {
  const loanAccountId = guardedLoanAccount.value?.id;
  if (!loanAccountId) return 0;
  const existingLeg = [transaction.value, oppositeTransaction.value].find(
    (tx) => tx?.transactionType === TRANSACTION_TYPES.income && tx.accountId === loanAccountId,
  );
  return existingLeg?.amount ?? 0;
});

// Form accounts are snapshots; balances must come from the store so they follow refetches after a save.
const liveAccount = ({ account }: { account: AccountModel | null | undefined }) =>
  account ? (accountsRecord.value[account.id] ?? account) : account;

// Largest payment that keeps the destination loan at or above zero.
const loanOverpayMax = computed(() =>
  getMaxLoanPayment({
    loanCurrentBalance: liveAccount({ account: guardedLoanAccount.value })?.currentBalance ?? 0,
    existingLegAmount: existingLoanLegAmount.value,
  }),
);

const loanDecimals = computed(() =>
  getCurrencyDecimals({
    code: guardedLoanAccount.value?.currencyCode,
    meta: guardedLoanAccount.value?.currencyMeta,
  }),
);

// Soft warning when a loan payment would overdraw the source. Only flags a positive
// balance going negative – credit lines already in the red overdraw by design. Non-blocking.
const wouldOverdrawLoanSource = computed(() => {
  if (!guardedLoanAccount.value) return false;
  const account = liveAccount({ account: form.value.account });
  if (!account) return false;
  const amount = Number(form.value.amount);
  if (!Number.isFinite(amount) || amount <= 0) return false;
  return account.currentBalance >= 0 && amount > account.currentBalance;
});

// Reuses the Loans page's TanStack Query cache – no extra request fires when the dialog opens.
const { data: loansData, isPending: isLoansPending, isError: isLoansError } = useLoans();
// A failed loans load leaves no candidates, so the user's default never stands in for an unknown loan default.
const getLoanDefaultCategoryIds = ({ loanAccountId }: { loanAccountId: string }) =>
  isLoansError.value
    ? []
    : [
        loansData.value?.find((loan) => loan.id === loanAccountId)?.loanDetails.defaultCategoryId,
        currentUser.value?.defaultCategoryId,
      ];

// Hint: tx date is before the loan's balance anchor date, so this payment is already
// baked into the opening snapshot and won't adjust the outstanding balance.
const isPreAnchorLoanPayment = computed(() => {
  const loanAccountId = guardedLoanAccount.value?.id;
  if (!loanAccountId) return false;
  const loan = loansData.value?.find((l) => l.id === loanAccountId);
  return isLoanPaymentPreAnchor({
    paymentDate: form.value.time,
    balanceAnchorDate: loan?.loanDetails.balanceAnchorDate,
  });
});

// Same-currency only: what the payment leaves after principal and interest. Negative is invalid.
const loanOtherAmount = computed(() => {
  const loan = loanPayment.value;
  if (loan?.kind !== 'same-currency') return null;
  if (form.value.amount == null || (form.value.amount as unknown) === '') return null;
  return roundToDecimals({
    value: Number(form.value.amount) - Number(loan.principal ?? 0) - Number(loan.interest ?? 0),
    decimals: amountDecimals.value,
  });
});

const storedLoanLeg = computed(() =>
  transaction.value?.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan
    ? (oppositeTransaction.value ?? null)
    : null,
);

const touchLoanFields = () => {
  const loan = loanPayment.value;
  if (loan?.kind === 'same-currency') {
    touchField('form.loan.principal');
    touchField('form.loan.interest');
  } else if (loan?.kind === 'cross-currency') {
    touchField('form.loan.amountApplied');
  }
};

const applyLoanPayment = (payment: FormLoanPayment) => {
  form.value.loan = payment;
  if (isFormCreation.value && !form.value.categoryUserTouched) {
    const category = findFirstFormattedCategory({
      categories: effectiveFormattedCategories.value,
      ids: getLoanDefaultCategoryIds({ loanAccountId: payment.account.id }),
    });
    if (category) {
      form.value.category = category;
      applyCategoryTags({ category });
    }
  }
  // Shows an Other below zero under the card right away, not only on Save.
  nextTick(touchLoanFields);
};

// The kind's values are meaningless once the source currency crosses the loan's,
// so they reset to pending under the other kind.
watch(
  () => form.value.account?.currencyCode,
  () => {
    const loan = loanPayment.value;
    if (!loan) return;
    const realigned = realignLoanPayment({ loan, account: form.value.account });
    if (realigned === loan) return;
    form.value.loan = realigned;
    nextTick(touchLoanFields);
  },
);

const removeLoanPayment = () => {
  form.value.loan =
    transaction.value?.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan ? { kind: 'removed' } : null;
};

watch(transferDestinationType, (type) => {
  if (type === 'portfolio') {
    form.value.toAccount = null;
    return;
  }
  form.value.toPortfolio = null;
  form.value.portfolioCashAlreadyReflected = false;
});

watch(
  () => [currentTxType.value, linkedTransaction.value],
  ([txType, isLinked], [prevTxType]) => {
    if (txType !== FORM_TYPES.transfer) {
      transferDestinationType.value = 'account';
      form.value.toPortfolio = null;
      form.value.portfolioCashAlreadyReflected = false;
    }
    if (transaction.value) {
      // If it's a transaction coming from props it means user currectly edits the form.
      // When switching between transfer type and others we need to keep consistent fields
      // fulfillment
      const { amount, transactionType, accountId, transferNature } = transaction.value;

      if (isLinked) {
        form.value.amount = amount;
        form.value.account = accountsRecord.value[accountId] ?? null;
      } else if (txType === FORM_TYPES.transfer) {
        if (transactionType === TRANSACTION_TYPES.income) {
          form.value.targetAmount = amount;
          form.value.amount = null;

          form.value.toAccount = accountsRecord.value[accountId] ?? null;
          form.value.account = null;

          if (transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet) {
            form.value.account = OUT_OF_WALLET_ACCOUNT_MOCK;
          } else if (oppositeTransaction.value) {
            // Restore the source (expense) side from the opposite transaction so the
            // form keeps the previously known source values (e.g. when re-entering
            // transfer mode after toggling income → transfer for an external income tx).
            form.value.amount = oppositeTransaction.value.amount;
            form.value.account = accountsRecord.value[oppositeTransaction.value.accountId] ?? null;
          }
        }
      } else if (prevTxType === FORM_TYPES.transfer) {
        if (transactionType === TRANSACTION_TYPES.income) {
          form.value.amount = amount;
          form.value.targetAmount = null;

          form.value.account = accountsRecord.value[accountId] ?? null;
          form.value.toAccount = null;
        }
      }
    }
  },
);

// In transfer mode, when source and destination accounts share the same currency,
// mirror the missing side from the populated one. Covers the income → transfer
// edit flow where `amount` starts empty after the user picks a source account.
watch(
  () => [form.value.account?.currencyCode, form.value.toAccount?.currencyCode] as const,
  ([fromCurrency, toCurrency]) => {
    if (!isTransferTx.value) return;
    if (!fromCurrency || !toCurrency) return;
    if (fromCurrency !== toCurrency) return;

    if (form.value.amount == null && form.value.targetAmount != null) {
      form.value.amount = form.value.targetAmount;
    } else if (form.value.targetAmount == null && form.value.amount != null) {
      form.value.targetAmount = form.value.amount;
    }
  },
);

const isAmountRequired = computed(() => !isAmountFieldDisabled.value && !isDetailsOnly.value);
const isTargetAmountRequired = computed(
  () =>
    !isDetailsOnly.value &&
    isTargetFieldVisible.value &&
    !isTargetAmountFieldDisabled.value &&
    // When currencies match, the watcher above mirrors the missing side, so requiring
    // both would surface a redundant error before the mirror has a chance to run.
    isCurrenciesDifferent.value,
);

/**
 * Presence check for the amount fields. Vuelidate's `required` treats 0 as
 * empty, and a zero amount is a real transaction here — an imported Microsoft
 * Money voided cheque lands at 0 and must stay editable — so only a genuinely
 * blank field counts as missing.
 */
const isAmountFilled = (value: unknown) => value !== null && value !== undefined && value !== '';

// Wrap the entire structure in one computed so the rules lookup inside
// `getFieldErrorMessage` (which uses lodash get on the original rules object)
// resolves through `rules.value.form.amount` instead of failing on a nested
// ComputedRef and silently dropping the error message.
const validationRules = computed(() => {
  const loanRules = getLoanPaymentRules({
    t,
    amount: () => form.value.amount,
    minAmount: getSmallestCurrencyUnit({
      code: guardedLoanAccount.value?.currencyCode,
      meta: guardedLoanAccount.value?.currencyMeta,
    }),
    maxPayment: loanOverpayMax,
    formattedMaxPayment: () =>
      formatUIAmount(loanOverpayMax.value, {
        currency: guardedLoanAccount.value?.currencyCode ?? '',
        revealed: true,
      }),
    decimals: loanDecimals,
    isPreAnchor: isPreAnchorLoanPayment,
    isInterestWithinRemainder: () => {
      const loan = loanPayment.value;
      return loan?.kind !== 'same-currency' || !Number(loan.interest) || (loanOtherAmount.value ?? 0) >= 0;
    },
    requiredRule: isAmountFilled,
  });
  const getLoanFieldRules = () => {
    const loanKind = loanPayment.value?.kind;
    if (loanKind === 'same-currency') return { principal: loanRules.principal, interest: loanRules.interest };
    if (loanKind === 'cross-currency') return { amountApplied: loanRules.targetAmount };
    return NO_LOAN_RULES;
  };

  // Vuelidate reads every listed path, so only the fields the "To" side has its own value of are listed.
  // Without two sides on screen, an error there would block Save with nothing to show it.
  const getToSideRules = () =>
    sideAccounts.value
      ? pick(getSideTextRules({ values: () => form.value.toSide ?? {} }), getSplitKeys({ form: form.value }))
      : {};

  return {
    form: {
      amount: {
        ...(isAmountRequired.value ? { required: isAmountFilled, minValue: minValue(0) } : {}),
        ...(isAmountRequired.value ? { currencyDecimal: amountDecimalRule.rule.value } : {}),
      },
      targetAmount: {
        ...(isTargetAmountRequired.value ? { required: isAmountFilled, minValue: minValue(0) } : {}),
        ...(isTargetFieldVisible.value && !isTargetAmountFieldDisabled.value
          ? { targetCurrencyDecimal: targetAmountDecimalRule.rule.value }
          : {}),
      },
      loan: getLoanFieldRules(),
      originalAmount: {
        ...(isTransferTx.value || isLoanSet.value
          ? {}
          : { originalCurrencyDecimal: originalAmountDecimalRule.rule.value }),
      },
      category: {
        // A saved loan payment may have no category the picker can show; saving it must not force one.
        ...(isTransferTx.value || isDetailsOnly.value || (isLoanSet.value && !isFormCreation.value)
          ? {}
          : { required }),
      },
      time: {
        ...(isPastDateRequired.value
          ? {
              notFutureDate: helpers.withMessage(
                () => t('dialogs.manageTransaction.form.validation.futureDate'),
                (value: unknown) => !(value instanceof Date) || value.getTime() <= endOfDay(new Date()).getTime(),
              ),
            }
          : {}),
      },
      ...getSideTextRules({ values: () => form.value }),
      toSide: getToSideRules(),
    },
  };
});

function getSideTextRules({ values }: { values: () => TransferSideValues }) {
  return {
    note: {
      maxLength: maxLengthRule(1000),
    },
    externalUrl: {
      maxLength: maxLengthRule(2048),
      httpUrl: helpers.withMessage(
        () => t('dialogs.manageTransaction.form.validation.httpUrl'),
        (value: unknown) => !value || (typeof value === 'string' && isHttpUrl(value.trim())),
      ),
    },
    externalReference: {
      maxLength: maxLengthRule(255),
    },
    latitude: {
      pairedWithLongitude: locationPairRule(() => values().longitude),
      between: helpers.withMessage(
        () => t('dialogs.manageTransaction.form.validation.latitudeRange'),
        between(-90, 90),
      ),
    },
    longitude: {
      pairedWithLatitude: locationPairRule(() => values().latitude),
      between: helpers.withMessage(
        () => t('dialogs.manageTransaction.form.validation.longitudeRange'),
        between(-180, 180),
      ),
    },
  };
}

function maxLengthRule(max: number) {
  return helpers.withMessage(() => t('dialogs.manageTransaction.form.validation.maxLength', { max }), maxLength(max));
}

// Latitude and longitude only make sense as a pair, so an empty one fails while its partner is filled.
function locationPairRule(partner: () => number | null | undefined) {
  return helpers.withMessage(
    () => t('dialogs.manageTransaction.form.validation.locationPair'),
    (value: unknown) => value != null || partner() == null,
  );
}

const { isFormValid, getFieldErrorMessage, touchField } = useFormValidation(
  { form },
  validationRules,
  {},
  {
    customValidationMessages: {
      required: t('dialogs.manageTransaction.form.validation.required'),
      minValue: t('dialogs.manageTransaction.form.validation.minValue'),
      currencyDecimal: amountDecimalRule.message,
      targetCurrencyDecimal: targetAmountDecimalRule.message,
      originalCurrencyDecimal: originalAmountDecimalRule.message,
    },
  },
);

const amountErrorMessage = computed(() => getFieldErrorMessage('form.amount'));
const categoryErrorMessage = computed(() => getFieldErrorMessage('form.category'));
const targetAmountErrorMessage = computed(() => getFieldErrorMessage('form.targetAmount'));
const loanPrincipalErrorMessage = computed(
  () => getFieldErrorMessage('form.loan.principal') || getFieldErrorMessage('form.loan.amountApplied'),
);
const loanInterestErrorMessage = computed(() => getFieldErrorMessage('form.loan.interest'));
const originalAmountErrorMessage = computed(() => getFieldErrorMessage('form.originalAmount'));
const timeErrorMessage = computed(() => getFieldErrorMessage('form.time'));

type SideTextField = 'note' | 'externalUrl' | 'externalReference' | 'latitude' | 'longitude';
const sidePath = ({ side, key }: { side: TransferSide; key: SideTextField }) =>
  side === 'to' ? `form.toSide.${key}` : `form.${key}`;
const sideError = (params: { side: TransferSide; key: SideTextField }) => getFieldErrorMessage(sidePath(params));
const touchSideField = (params: { side: TransferSide; key: SideTextField }) => touchField(sidePath(params));

const isOriginalAmountSuggestVisible = computed(
  () =>
    !isFormFieldsDisabled.value &&
    canSuggestOriginalAmount({
      amount: form.value.amount,
      accountCurrencyCode: form.value.account?.currencyCode,
      originalCurrencyCode: form.value.originalCurrency?.code,
      originalAmount: form.value.originalAmount,
    }),
);

const suggestionRateDateStr = computed(() => format(form.value.time, 'yyyy-MM-dd'));

// Background lookup for the inline hint; failures stay silent (no retry, no notification).
// Uses the pair endpoint, not `useExchangeRates().convert`: convert only knows the
// user's linked currencies, and the original currency can be any ISO code.
const suggestionRateQuery = useQuery({
  queryKey: computed(() => [
    ...VUE_QUERY_CACHE_KEYS.exchangeRatePair,
    form.value.account?.currencyCode,
    form.value.originalCurrency?.code,
    suggestionRateDateStr.value,
  ]),
  // `enabled` guarantees both currency codes are set
  queryFn: () =>
    getExchangeRatePair({
      from: form.value.account!.currencyCode,
      to: form.value.originalCurrency!.code,
      date: suggestionRateDateStr.value,
      silent: true,
    }),
  enabled: isOriginalAmountSuggestVisible,
  // Historical rates for a fixed date never change
  staleTime: Infinity,
  retry: false,
});

const suggestedOriginalAmount = computed(() => {
  if (!isOriginalAmountSuggestVisible.value) return null;
  const rate = suggestionRateQuery.data.value?.rate;
  if (rate == null) return null;
  return resolveSuggestedOriginalAmount({
    amount: Number(form.value.amount),
    rate,
    decimals: getCurrencyDecimals({ code: form.value.originalCurrency?.code }),
  });
});

const applySuggestedOriginalAmount = () => {
  if (suggestedOriginalAmount.value != null) {
    form.value.originalAmount = suggestedOriginalAmount.value;
  }
};

// The field echoes every programmatic write back as an update, so an unchanged
// value must not count as user input.
const onDateUpdate = (value: Date) => {
  if (value.getTime() === form.value.time?.getTime()) return;
  form.value.time = value;
  isDateUserTouched.value = true;
  touchField('form.time');
};

const submit = ({ keepOpen = false }: { keepOpen?: boolean } = {}) => {
  if (isSubmitBlocked.value) return;
  touchField('form.amount');
  touchField('form.targetAmount');
  touchLoanFields();
  touchField('form.originalAmount');
  touchField('form.time');
  touchField('form.category');
  for (const key of ['note', 'externalUrl', 'externalReference'] as const) {
    touchSideField({ side: 'from', key });
    if (isFieldSplit({ form: form.value, field: key })) touchSideField({ side: 'to', key });
  }

  if (!isFormValid('form')) return;
  if (
    form.value.paymentLegs?.some(
      (leg) =>
        isPaymentLegIncomplete({ leg, mainCurrencyCode: form.value.account?.currencyCode }) ||
        getPaymentLegExcessDecimals({ leg, mainCurrencyCode: form.value.account?.currencyCode }) !== null,
    )
  ) {
    showLegErrors.value = true;
    return;
  }
  if (isRefundSharesOverAssigned.value) return;

  shouldKeepOpen = isCreateMoreAvailable.value && (keepOpen || Boolean(props.createMore));
  submitMutation.mutate({
    form: form.value,
    isFormCreation: isFormCreation.value,
    isTransferTx: isTransferTx.value,
    isCurrenciesDifferent: isCurrenciesDifferent.value,
    isOriginalRefundsOverriden: isOriginalRefundsOverriden.value,
    isRecordBankLocked: isRecordBankLocked.value,
    transaction: transaction.value,
    oppositeTransaction: oppositeTransaction.value,
    linkedTransaction: linkedTransaction.value,
    pendingAttachments: pendingAttachments.value,
    pendingToSideAttachments: pendingToSideAttachments.value,
    isDetailsOnly: isDetailsOnly.value,
  });
};

const unlinkTransactions = () => {
  if (!transaction.value) return;
  unlinkMutation.mutate({
    transferIds: [transaction.value.transferId],
  });
};

const canDelete = computed(
  () =>
    !isDetailsOnly.value &&
    canDeleteTransaction({
      transaction: transaction.value,
      oppositeTransaction: oppositeTransaction.value,
      accounts: accountsRecord.value,
      canMutate: isMutable.value,
    }),
);

const isMultiAccountPillDisabled = computed(
  () =>
    isFormFieldsDisabled.value ||
    (!isMultiAccount.value &&
      (Boolean(form.value.isPlanned) ||
        hasSplits.value ||
        isRefundLinked.value ||
        isAccountSharedWithCaller.value ||
        isLoanSet.value)),
);
const paymentLegsLabel = computed(() =>
  currentTxType.value === FORM_TYPES.income
    ? t('dialogs.manageTransaction.form.paymentLegs.receivedIntoLabel')
    : t('dialogs.manageTransaction.form.paymentLegs.paidFromLabel'),
);
const paymentLegsHint = computed(() => {
  if (!isEditableAsManual.value) return t('dialogs.manageTransaction.form.paymentLegs.syncedHint');
  if (isSavedMultiAccount.value) return t('dialogs.manageTransaction.form.paymentLegs.editHint');
  return undefined;
});
const isDeleteBlockedByPayment = computed(
  () => !!transaction.value && isMutable.value && isPaymentTransaction({ transaction: transaction.value }),
);

const deleteTransactionHandler = () => {
  if (!canDelete.value) return;
  deleteMutation.mutate({
    transactionId: transaction.value!.id,
  });
};

const selectTransactionType = (type: FORM_TYPES, disabled = false) => {
  if (disabled) return;
  // A template pins a type, so a type change drops the pill but keeps what the user is
  // looking at: restoring the snapshot would undo the fields they came here to edit.
  if (templating.applied.value && type !== form.value.type) templating.detach();
  form.value.type = type;
};

// Stores element that was focused before modal was opened, to then focus it back
// when modal will be closed
const previouslyFocusedElement = ref(document.activeElement);

const [DefineMoreOptions, ReuseMoreOptions] = createReusableTemplate();
const [DefineDateField, ReuseDateField] = createReusableTemplate();
const [DefinePaymentType, ReusePaymentType] = createReusableTemplate();
const [DefineMultiAccountPill, ReuseMultiAccountPill] = createReusableTemplate();

const { isEnabled: isOptionalFieldEnabled } = useOptionalFields();

// Snapshot: the host clears its prefill on close, while this content stays mounted through the exit animation.
const initialPrefill = props.prefill;

const isAttachmentsAvailable = computed(() => !!transaction.value?.id || !form.value.toPortfolio);
// A saved row has two sides to attach to only once its other side is saved too.
const attachmentSides = computed(() => (isFormCreation.value || oppositeTransaction.value ? sideAccounts.value : null));
const attachmentTransactionIds = computed<Partial<Record<TransferSide, string>>>(() => {
  if (!transaction.value) return {};
  if (!attachmentSides.value) return { from: transaction.value.id };
  const { from, to } = getPairSides({ transaction: transaction.value, oppositeTransaction: oppositeTransaction.value });
  return { from: from.id, to: to?.id };
});

const isRefundAvailable = computed(
  () =>
    !isTransferTx.value &&
    !isDetailsOnly.value &&
    !isAccountSharedWithCaller.value &&
    !isMultiAccount.value &&
    !form.value.isPlanned &&
    !isLoanSet.value,
);
// Only the owner of both the transaction's account and the asset can link them.
const isLinkedAssetAvailable = computed(
  () =>
    !isTransferTx.value &&
    !isDetailsOnly.value &&
    !isAccountSharedWithCaller.value &&
    isAccountLocallyKnown.value &&
    ownAssetAndVehicleAccounts.value.length > 0 &&
    !isLoanSet.value,
);
const linkedAsset = computed(
  () => ownAssetAndVehicleAccounts.value.find((account) => account.id === form.value.linkedAssetId) ?? null,
);
// The picker is hidden for a shared account, so a kept link would be submitted unseen and rejected.
watch(isAccountSharedWithCaller, (isShared) => {
  if (isFormCreation.value && isShared) form.value.linkedAssetId = null;
});

const isRefundLinked = computed(() => !!(form.value.refundsTx?.length || form.value.refundedByTxs?.length));

// A loan payment is a transfer pair, which can't be planned, split, multi-account, refund-linked, asset-linked
// or carry an original amount. Its update payload sends none of those, so they must not be cleared under it.
const isLoanPaymentAvailable = computed(
  () =>
    currentTxType.value === FORM_TYPES.expense &&
    !isDetailsOnly.value &&
    !form.value.isPlanned &&
    !isAccountSharedWithCaller.value &&
    !isMultiAccount.value &&
    !hasSplits.value &&
    !isRefundLinked.value &&
    !hasInAppRefundLinks.value &&
    !hasExternalRefundLink.value &&
    !isRefundsLoadFailed.value &&
    !isSavedMultiAccount.value &&
    form.value.originalAmount == null &&
    transaction.value?.originalAmount == null &&
    !form.value.linkedAssetId &&
    loanDestinationAccounts.value.length > 0 &&
    // The nature of a saved transfer is frozen, so only a plain row or a loan payment can carry a loan.
    [undefined, TRANSACTION_TRANSFER_NATURE.not_transfer, TRANSACTION_TRANSFER_NATURE.transfer_to_loan].includes(
      transaction.value?.transferNature,
    ),
);
// The field is hidden then, so a kept link would be submitted unseen and its errors could not be shown.
watch(isRefundAvailable, (isAvailable) => {
  if (isAvailable) return;
  const emptyValue = hasInAppRefundLinks.value ? null : undefined;
  if (form.value.refundsTx?.length) form.value.refundsTx = emptyValue;
  if (form.value.refundedByTxs?.length) form.value.refundedByTxs = emptyValue;
});
const refundFieldRef = ref<InstanceType<typeof MarkAsRefundField> | null>(null);
const loanPaymentFieldRef = ref<InstanceType<typeof LoanPaymentField> | null>(null);

const isInvestmentLinked = computed(() => isPortfolioLinkedView.value || isVentureLinkedView.value);
const isMoreOptionsCategory = computed(() => isInvestmentLinked.value || splittableFields.value.includes('category'));
const isMoreOptionsPayee = computed(() => isInvestmentLinked.value || splittableFields.value.includes('payee'));
// A bank-owned leg keeps the payment type its bank sent.
const isPaymentTypeLocked = ({ side }: { side: TransferSide }) => {
  if (!transaction.value || !isFieldSplit({ form: form.value, field: 'paymentType' })) return !isEditableAsManual.value;
  const baseSide = getBaseSide({ transaction: transaction.value, isRecordBankLocked: isRecordBankLocked.value });
  return side === baseSide ? !isEditableAsManual.value : isOppositeBankLocked.value;
};
// Combining takes the "From" type, which would replace the one the bank sent for the "To" side.
const paymentTypeMergeBlockedReason = computed(() =>
  isPaymentTypeLocked({ side: 'to' }) && form.value.toSide?.paymentType?.value !== form.value.paymentType?.value
    ? t('dialogs.manageTransaction.form.sides.bankPaymentType')
    : undefined,
);

const moreOptionsRef = ref<HTMLElement | null>(null);

const { shown: shownFields, chips: addFieldChips } = useFieldReveal({
  form,
  hasPendingAttachments: () => pendingAttachments.value.length > 0 || !!pendingToSideAttachments.value?.length,
  isMobileView,
  isSavedTransaction: () => !!transaction.value?.id,
  isOriginalAmountAvailable: () => !isTransferTx.value && !isLoanSet.value && !isDetailsOnly.value,
  isPayeeAvailable: isMoreOptionsPayee,
  isStatsExclusionAvailable: () => !isManagedValueView.value,
  isAttachmentsAvailable,
  isRefundAvailable: () => isRefundAvailable.value && !isRefundsLoadFailed.value,
  isRefundLinked,
  isLinkedAssetAvailable,
  isLoanPaymentAvailable,
  isLoanSet,
  isOptionalFieldEnabled,
  onLinkRefund: () => refundFieldRef.value!.open(),
  onLinkLoanPayment: () => loanPaymentFieldRef.value!.open(),
  onReveal: async ({ field }) => {
    await nextTick();
    const fieldElement = moreOptionsRef.value?.querySelector(`[data-optional-field="${field}"]`);
    // A transfer's field starts with its split toggle, which is not the control to type into.
    const control =
      fieldElement?.querySelector<HTMLElement>('input') ??
      fieldElement?.querySelector<HTMLElement>('button:not([data-side-control])');
    control?.focus();
  },
});

// Tx prepopulation has to wait for the right category map. For owner-side / unshared txs
// the global Pinia map is loaded synchronously on app boot; for shared-with-caller txs
// we route through `useAccountCategories`, which fires after mount – populate then.
const prepopulateIfReady = () => {
  if (hasPrepopulated.value) return;
  // Wait for the first accounts fetch: the query serves `placeholderData: []` until then, and
  // latching on that empty list leaves the account permanently unresolved.
  if (!isAccountsFetched.value) return;
  if (!transaction.value) {
    const accounts = txTargetableSourceAccountsActiveFirst.value;
    // On an account page the open account wins over the favorite one.
    const pageAccount =
      route.name === ROUTES_NAMES.account
        ? resolvePreselectableAccount({ accounts, defaultAccountId: String(route.params.id), fallbackToFirst: false })
        : null;
    form.value.account = pageAccount ?? resolveDefaultAccount({ accounts, useLastUsed: true });
    Object.assign(form.value, initialPrefill);
    form.value.paymentType =
      initialPrefill?.paymentType ??
      resolveAccountPaymentType({ account: form.value.account, fallback: defaultPaymentType.value });
    form.value.paymentTypeUserTouched = !!initialPrefill?.paymentType;
    // Keeps the payee auto-fill from replacing a prefilled category.
    form.value.categoryUserTouched = !!initialPrefill?.category;
    // A prefilled category arrives with the tag list its source already settled on.
    if (!initialPrefill?.category) applyCategoryTags({ category: form.value.category });
  } else {
    if (!isCategoriesReady.value) return;
    const loanLegs = getLoanPaymentLegs({
      transaction: transaction.value,
      oppositeTransaction: oppositeTransaction.value,
      accounts: accountsRecord.value,
    });
    // A loan payment saved without a category prefills with its loan's default, so wait for the loans.
    if (loanLegs && loanLegs.cashLeg.categoryId == null && isLoansPending.value) return;
    const data = prepopulateForm({
      transaction: transaction.value,
      oppositeTransaction: oppositeTransaction.value,
      accounts: accountsRecord.value,
      categories: effectiveCategoriesMap.value,
      formattedCategories: effectiveFormattedCategories.value,
      systemCurrencies: systemCurrencies.value,
      getLoanDefaultCategoryIds,
    });
    if (data) {
      form.value = data;
      resetSides();
    }
  }
  hasPrepopulated.value = true;
};

onMounted(prepopulateIfReady);
watch([isCategoriesReady, isAccountsFetched, isLoansPending], prepopulateIfReady);

// The category set swaps whenever the picked account moves between own and shared. Drop a
// selection the new set no longer contains, so the required rule blocks Create with a visible
// message instead of posting a categoryId belonging to another owner. A shared set is empty
// while loading, so the check waits for the load to end, failed loads included.
watch([effectiveFormattedCategories, isCategoriesReady], ([categories, isReady]) => {
  if (!isFormCreation.value || !isReady) return;
  const selected = form.value.category;
  if (!selected) {
    if (form.value.categoryUserTouched) return;
    // An applied template that resolved no category must stay empty, not fall back to the first.
    if (templating.applied.value) return;
    form.value.category = getInitialCategory({ categories });
    applyCategoryTags({ category: form.value.category });
    return;
  }
  if (effectiveCategoriesMap.value[selected.id]) return;
  form.value.category = null;
});

const amountFieldRef = ref<InstanceType<typeof InputField> | null>(null);
const paymentLegsFieldRef = ref<InstanceType<typeof PaymentLegsField> | null>(null);
const editableAmountFieldRef = computed(() =>
  isMultiAccount.value ? paymentLegsFieldRef.value : amountFieldRef.value,
);

const paymentTotalLabel = computed(() =>
  toLocalCurrencyNumber(
    sumPaymentRows({
      mainAmount: form.value.amount,
      legs: form.value.paymentLegs ?? [],
      mainCurrencyCode: form.value.account?.currencyCode,
      decimals: amountDecimals.value,
    }),
    { currency: currencyCode.value, meta: form.value.account?.currencyMeta, fullPrecision: true, revealed: true },
  ),
);
const targetAmountFieldRef = ref<InstanceType<typeof InputField> | null>(null);
const categoryFieldRef = ref<InstanceType<typeof CategorySelectField> | null>(null);

const templating = useTransactionTemplating({
  session: { form, transferDestinationType, linkedTransaction },
  isFormCreation,
  isReadOnly,
  isFormFieldsDisabled,
  isAccountsFetched,
  isCategoriesReady,
  isAccountSharedWithCaller,
  sourceAccounts: txTargetableSourceAccountsActiveFirst,
  // Templates pin the caller's own categories; the shared-account picker swaps to the owner's set.
  formattedCategories,
  currencyCode,
  resetAutoTagTracking,
  focusAmountField: () => {
    editableAmountFieldRef.value?.focus();
    editableAmountFieldRef.value?.select();
  },
  focusCategoryField: () => categoryFieldRef.value?.focus(),
  submit: () => submit(),
});

// A default category the current type doesn't list would sit selected yet missing from the picker.
watch(
  unlistedCategoryIds,
  (unlistedIds) => {
    if (!isFormCreation.value || form.value.categoryUserTouched || templating.applied.value) return;
    const selected = form.value.category;
    if (!unlistedIds || !selected || !unlistedIds.has(selected.id)) return;
    const archivedIds = getArchivedCategoryIds({ categories: formattedCategories.value });
    form.value.category =
      flattenCategories({ categories: formattedCategories.value }).find(
        (category) => !unlistedIds.has(category.id) && !archivedIds.has(category.id),
      ) ?? null;
    applyCategoryTags({ category: form.value.category });
  },
  { immediate: true },
);

const isDuplicateVisible = computed(
  () =>
    !isFormCreation.value &&
    !isDetailsOnly.value &&
    isMutable.value &&
    hasPrepopulated.value &&
    canDuplicateTransaction({
      transferNature: transaction.value?.transferNature,
      form: form.value,
      transferDestinationType: transferDestinationType.value,
      hasLockedLeg: !!linkedTransaction.value || isRecordBankLocked.value || isOppositeBankLocked.value,
      hasOppositeTransaction: !!oppositeTransaction.value,
      sourceAccounts: txTargetableSourceAccountsActiveFirst.value,
      plannedAccounts: plannedTargetableAccountsActiveFirst.value,
      destinationAccounts: transferDestinationAccounts.value,
    }),
);

const duplicate = () => {
  if (isFormFieldsDisabled.value) return;
  const prefill = formToDuplicatePrefill({ form: form.value, now: new Date() });
  isHandedOffToNextEntry = true;
  closeModal();
  // Lets the host start closing this dialog first, so the two don't fight over scroll lock and focus.
  nextTick(() => openCreateTransactionDialog({ prefill }));
};

// On document so keys pressed inside portaled pickers count, and the browser's bookmark shortcut never fires here.
useEventListener(document, 'keydown', (event: KeyboardEvent) => {
  const isDuplicateHotkey =
    event.code === 'KeyD' && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey;
  if (!isDuplicateHotkey || isFormCreation.value) return;
  event.preventDefault();
  if (isDuplicateVisible.value) duplicate();
});

const onKeydown = (event: KeyboardEvent) => {
  const isCreateMoreHotkey = event.key === 'Enter' && (event.metaKey || event.ctrlKey) && event.shiftKey;
  if (isCreateMoreHotkey && isCreateMoreAvailable.value) {
    event.preventDefault();
    if (!isFormFieldsDisabled.value) submit({ keepOpen: true });
    return;
  }
  templating.onKeydown(event);
};

defineExpose({
  focusAmount: () => (isAmountFieldDisabled.value ? targetAmountFieldRef.value : editableAmountFieldRef.value)?.focus(),
});

onUnmounted(() => {
  // The next entry's content (Create more remount or the duplicate's Add dialog) takes over focus.
  if (isHandedOffToNextEntry) return;
  // A remounted entry captured document.body or a detached node; Reka returns focus to the trigger then.
  const element = previouslyFocusedElement.value;
  if (element && element !== document.body && element.isConnected) (element as HTMLElement).focus();
});
</script>

<template>
  <DefineDateField>
    <div>
      <form-row>
        <date-field
          :model-value="form.time"
          :disabled="isFormFieldsDisabled || !isEditableAsManual"
          :label="$t('dialogs.manageTransaction.form.datetimeLabel')"
          :error-message="timeErrorMessage"
          :hide-input-time="isMobileView"
          :calendar-options="{
            maxDate: form.isPlanned ? undefined : new Date(),
          }"
          @update:model-value="onDateUpdate"
        >
          <template v-if="isPreAnchorLoanPayment" #label-after>
            <ResponsiveTooltip :content="$t('dialogs.loanPayment.preAnchorHint')" content-class-name="max-w-72">
              <AlertTriangleIcon
                class="text-warning-text size-3.5 shrink-0"
                role="img"
                :aria-label="$t('dialogs.loanPayment.preAnchorHint')"
              />
            </ResponsiveTooltip>
          </template>
        </date-field>

        <PlannedUnlockHint v-if="isFormCreation && form.isPlanned">
          {{ $t('dialogs.manageTransaction.form.plannedDatesUnlockedHint') }}
        </PlannedUnlockHint>
      </form-row>
    </div>
  </DefineDateField>

  <DefinePaymentType>
    <FormRow v-if="!isManagedValueView">
      <SideFields
        v-slot="{ side, label }"
        :label="$t('dialogs.manageTransaction.form.paymentTypeLabel')"
        v-bind="sideFieldProps({ field: 'paymentType' })"
        :merge-blocked-reason="paymentTypeMergeBlockedReason"
      >
        <SelectField
          :model-value="sideValues({ side }).paymentType ?? null"
          :label="label"
          :trigger-aria-label="label ? undefined : $t('dialogs.manageTransaction.form.paymentTypeLabel')"
          :disabled="isFormFieldsDisabled || isPaymentTypeLocked({ side })"
          :values="VERBOSE_PAYMENT_TYPES"
          :label-key="(item) => t(item.label)"
          @update:model-value="
            (value) => {
              sideValues({ side }).paymentType = value;
              form.paymentTypeUserTouched = true;
            }
          "
        />
      </SideFields>
    </FormRow>
  </DefinePaymentType>

  <DefineMultiAccountPill>
    <LabelPill
      data-test="multi-account-toggle"
      :active="isMultiAccount"
      :aria-pressed="isMultiAccount"
      :disabled="isMultiAccountPillDisabled"
      :aria-label="$t('dialogs.manageTransaction.form.paymentLegs.severalAccountsPill')"
      @click="toggleMultiAccount"
    >
      <LayersIcon class="size-3.5" />
      {{ $t('dialogs.manageTransaction.form.paymentLegs.severalAccountsPill') }}
    </LabelPill>
  </DefineMultiAccountPill>

  <!-- Define reusable template for "More Options" section (payment type, note, refund) -->
  <DefineMoreOptions>
    <div ref="moreOptionsRef">
      <p v-if="!isMobileView" class="text-muted-foreground mb-3 text-xs font-medium tracking-[0.16em] uppercase">
        {{ $t('dialogs.manageTransaction.form.moreOptionsButton') }}
      </p>
      <ReusePaymentType v-if="!isMobileView || isDetailsOnly" />
      <FormRow v-if="isMoreOptionsCategory">
        <SideFields
          v-slot="{ side, label }"
          :label="$t('dialogs.manageTransaction.form.categoryLabel')"
          v-bind="sideFieldProps({ field: 'category' })"
        >
          <CategorySelectField
            :model-value="sideValues({ side }).transferCategory ?? null"
            :label="label"
            :placeholder="$t('dialogs.manageTransaction.form.selectCategoryPlaceholder')"
            :values="effectiveFormattedCategories"
            :categories-map="isAccountSharedWithCaller ? effectiveCategoriesMap : undefined"
            :shared-owner-username="isAccountSharedWithCaller ? accountShare?.owner.username : undefined"
            label-key="name"
            :clearable="!isDetailsOnly"
            :disabled="isFormFieldsDisabled"
            @update:model-value="(value) => (sideValues({ side }).transferCategory = value)"
          />
        </SideFields>
      </FormRow>
      <FormRow v-if="isMoreOptionsPayee && shownFields.payee" data-optional-field="payee">
        <SideFields
          v-slot="{ side, label }"
          :label="$t('dialogs.manageTransaction.form.payeeLabel')"
          v-bind="sideFieldProps({ field: 'payee' })"
        >
          <PayeeSelectField
            v-model="sideValues({ side }).payeeId"
            :label="label"
            :disabled="isFormFieldsDisabled"
            :account-id="resolvedAccountId"
            :owner-scoped="isAccountSharedWithCaller"
          />
        </SideFields>
      </FormRow>
      <FormRow>
        <SideFields
          v-slot="{ side, label }"
          :label="$t('dialogs.manageTransaction.form.noteLabel')"
          v-bind="sideFieldProps({ field: 'note' })"
        >
          <TextareaField
            v-model="sideValues({ side }).note"
            :placeholder="$t('dialogs.manageTransaction.form.notePlaceholder')"
            :disabled="isFormFieldsDisabled"
            :label="label"
            :input-aria-label="label ? undefined : $t('dialogs.manageTransaction.form.noteLabel')"
            :error-message="sideError({ side, key: 'note' })"
            @focusout="touchSideField({ side, key: 'note' })"
          />
        </SideFields>
      </FormRow>
      <FormRow v-if="shownFields.tags" data-optional-field="tags">
        <SideFields
          v-slot="{ side, label }"
          :label="$t('dialogs.manageTransaction.form.tagsLabel')"
          v-bind="sideFieldProps({ field: 'tags' })"
        >
          <TagSelectField v-model="sideValues({ side }).tagIds" :label="label" :disabled="isFormFieldsDisabled" />
        </SideFields>
      </FormRow>
      <FormRow v-if="isAttachmentsAvailable && shownFields.attachments" data-optional-field="attachments">
        <TransactionAttachments
          v-model:pending="pendingAttachments"
          v-model:pending-to-side="pendingToSideAttachments"
          :accounts="attachmentSides"
          :transaction-ids="attachmentTransactionIds"
          :disabled="isFormFieldsDisabled"
        />
      </FormRow>
      <FormRow v-if="shownFields.externalUrl" data-optional-field="externalUrl">
        <SideFields
          v-slot="{ side, label }"
          :label="$t('dialogs.manageTransaction.form.externalUrlLabel')"
          v-bind="sideFieldProps({ field: 'externalUrl' })"
        >
          <ExternalUrlField
            v-model="sideValues({ side }).externalUrl"
            :disabled="isFormFieldsDisabled"
            :label="label"
            :error-message="sideError({ side, key: 'externalUrl' })"
            @blur="touchSideField({ side, key: 'externalUrl' })"
          />
        </SideFields>
      </FormRow>
      <FormRow v-if="shownFields.externalReference" data-optional-field="externalReference">
        <SideFields
          v-slot="{ side, label }"
          :label="$t('dialogs.manageTransaction.form.externalReferenceLabel')"
          v-bind="sideFieldProps({ field: 'externalReference' })"
        >
          <InputField
            v-model="sideValues({ side }).externalReference"
            :placeholder="$t('dialogs.manageTransaction.form.externalReferencePlaceholder')"
            :disabled="isFormFieldsDisabled"
            :label="label"
            :aria-label="label ? undefined : $t('dialogs.manageTransaction.form.externalReferenceLabel')"
            :error-message="sideError({ side, key: 'externalReference' })"
            @blur="touchSideField({ side, key: 'externalReference' })"
          />
        </SideFields>
      </FormRow>
      <FormRow v-if="shownFields.location" data-optional-field="location">
        <SideFields
          v-slot="{ side, label }"
          :label="$t('dialogs.manageTransaction.form.location.label')"
          v-bind="sideFieldProps({ field: 'location' })"
        >
          <LocationField
            v-model:latitude="sideValues({ side }).latitude"
            v-model:longitude="sideValues({ side }).longitude"
            :label="label"
            :disabled="isFormFieldsDisabled"
            :latitude-error="sideError({ side, key: 'latitude' })"
            :longitude-error="sideError({ side, key: 'longitude' })"
            @blur-latitude="touchSideField({ side, key: 'latitude' })"
            @blur-longitude="touchSideField({ side, key: 'longitude' })"
          />
        </SideFields>
      </FormRow>
      <FormRow v-if="!isTransferTx && !isLoanSet && shownFields.originalAmount" data-optional-field="originalAmount">
        <AmountWithCurrencyField
          v-model:amount="form.originalAmount"
          v-model:currency="form.originalCurrency"
          :currencies="systemCurrencies"
          :label="$t('dialogs.manageTransaction.form.originalAmountLabel')"
          :placeholder="$t('dialogs.manageTransaction.form.originalAmountPlaceholder')"
          :disabled="isFormFieldsDisabled || isDetailsOnly"
          :suggest-visible="isOriginalAmountSuggestVisible"
          :suggested-amount="suggestedOriginalAmount"
          :suggested-date="form.time"
          :error-message="originalAmountErrorMessage"
          @apply-suggestion="applySuggestedOriginalAmount"
          @blur="touchField('form.originalAmount')"
        />
      </FormRow>
      <FormRow v-if="isLinkedAssetAvailable && shownFields.linkedAsset" data-optional-field="linkedAsset">
        <AccountSelectField
          :model-value="linkedAsset"
          :accounts="ownAssetAndVehicleAccounts"
          include-archived
          clearable
          :label="$t('dialogs.manageTransaction.form.linkedAssetLabel')"
          :placeholder="$t('dialogs.manageTransaction.form.linkedAssetPlaceholder')"
          :disabled="isFormFieldsDisabled"
          @update:model-value="(account) => (form.linkedAssetId = account?.id ?? null)"
        />
      </FormRow>
      <FormRow v-if="shownFields.excludeFromStats" data-optional-field="excludeFromStats">
        <div class="flex items-center justify-between gap-3">
          <div class="flex min-w-0 items-center gap-1.5">
            <span class="text-sm font-medium">{{ $t('dialogs.manageTransaction.form.excludeFromStatsLabel') }}</span>
            <HintIcon :content="$t('dialogs.manageTransaction.form.excludeFromStatsTooltip')" />
          </div>
          <Switch
            v-if="!isStatsExclusionPerSide"
            v-model="form.excludeFromStats"
            :disabled="isFormFieldsDisabled"
            :aria-label="$t('dialogs.manageTransaction.form.excludeFromStatsLabel')"
          />
        </div>
        <div v-if="isStatsExclusionPerSide && sideAccounts" class="mt-2 grid gap-2">
          <label
            v-for="side in ['from', 'to'] as const"
            :key="side"
            :class="cn('flex items-center gap-2', !isFormFieldsDisabled && 'cursor-pointer')"
          >
            <AccountLogo :account="sideAccounts[side]" class="size-6 shrink-0" />
            <span class="min-w-0 flex-1 truncate text-sm">{{ sideAccounts[side].name }}</span>
            <Switch
              :model-value="isSideExcluded({ side })"
              :disabled="isFormFieldsDisabled"
              :aria-label="
                $t('dialogs.manageTransaction.form.sides.excludeFromStatsAriaLabel', {
                  account: sideAccounts[side].name,
                })
              "
              @update:model-value="(isExcluded: boolean) => setSideExcluded({ side, isExcluded })"
            />
          </label>
        </div>
      </FormRow>

      <!-- Refund linking on accounts shared *with* the caller isn't supported by the
           backend yet — hide the field rather than offering a button that errors on
           submit. Owner-side shares (`share.isOwner === true`) keep full access. -->
      <div
        v-if="isRefundAvailable"
        :class="cn((isRefundLinked || isRefundsLoadFailed || hasExternalRefundLink) && 'mb-3.5')"
      >
        <MarkAsRefundField
          ref="refundFieldRef"
          v-model:refunds="form.refundsTx"
          v-model:refunded-by="form.refundedByTxs"
          :transaction-id="transaction?.id"
          :is-record-creation="isFormCreation"
          :transaction-type="refundTransactionsTypeBasedOnFormType"
          :disabled="isFormFieldsDisabled || isRefundsLoadFailed"
          :is-load-failed="isRefundsLoadFailed"
          :has-external-link="hasExternalRefundLink"
          :is-there-original-refunds="hasInAppRefundLinks"
          :current-amount="form.amount ? Number(form.amount) : null"
          :current-currency-code="form.account?.currencyCode"
          :current-account-id="form.account?.id"
          :current-time="form.time"
          :saved-refund-shares="savedRefundShares"
          :is-over-assigned="isRefundSharesOverAssigned"
        />
      </div>
      <div
        v-if="isLoanPaymentAvailable || isLoanSet || isLoanRemoved"
        :class="cn((isLoanSet || isLoanRemoved) && 'mb-3.5')"
      >
        <LoanPaymentField
          ref="loanPaymentFieldRef"
          :form="form"
          :loan-accounts="loanDestinationAccounts"
          :stored-loan-leg="storedLoanLeg"
          :disabled="isFormFieldsDisabled"
          :principal-error="loanPrincipalErrorMessage"
          :interest-error="loanInterestErrorMessage"
          @apply="applyLoanPayment"
          @remove="removeLoanPayment"
        />
      </div>
      <div v-if="addFieldChips.length" class="flex flex-wrap items-center gap-1.5">
        <span class="text-muted-foreground mr-0.5 text-sm">{{
          $t('dialogs.manageTransaction.form.addFieldsLabel')
        }}</span>
        <Button
          v-for="chip in addFieldChips"
          :key="chip.key"
          type="button"
          variant="outline"
          size="xs"
          class="gap-1.5 rounded-full text-sm"
          :disabled="isFormFieldsDisabled"
          @click="chip.onClick"
        >
          <component :is="chip.icon" class="text-muted-foreground size-3.5" />
          {{ $t(chip.labelKey) }}
        </Button>
      </div>
    </div>
  </DefineMoreOptions>

  <div
    class="grid min-h-0 grid-rows-[auto_auto_minmax(0,1fr)_auto_auto] overflow-hidden rounded-t-xl"
    @keydown="onKeydown"
  >
    <p role="status" class="sr-only">{{ templating.announcement.value }}</p>
    <!-- Striped while planned, so the mode stays readable once the toggle scrolls away. -->
    <div
      :class="[
        'h-3 rounded-t-lg transition-[background-color] duration-200 ease-out',
        !isDetailsOnly && currentTxType === FORM_TYPES.income && 'bg-app-income-color',
        !isDetailsOnly && currentTxType === FORM_TYPES.expense && 'bg-app-expense-color',
        (isDetailsOnly || currentTxType === FORM_TYPES.transfer) && 'bg-app-transfer-color',
        form.isPlanned &&
          'bg-[repeating-linear-gradient(115deg,transparent_0_7px,var(--planned-stripe)_7px_14px)] bg-size-[14px_14px]',
      ]"
    />
    <div class="mb-2 flex items-center gap-2 px-6 py-2.5">
      <div class="order-1 flex min-w-0 items-center gap-2">
        <DialogTitle class="shrink-0">
          <span class="text-xl">
            {{ $t(titleKey) }}
          </span>
        </DialogTitle>

        <template v-if="templating.isVisible.value">
          <TemplatesDrawer v-if="isMobileView" v-bind="templating.listProps.value" v-on="templating.listHandlers" />
          <TemplatesPanel v-else v-bind="templating.listProps.value" v-on="templating.listHandlers" />
        </template>
      </div>

      <DialogClose as-child>
        <Button
          v-if="isMobileView"
          variant="ghost"
          size="icon"
          class="order-3 ml-auto shrink-0"
          :aria-label="$t('dialogs.manageTransaction.form.closeButton')"
        >
          <XIcon class="size-5" />
        </Button>
        <Button v-else variant="ghost" class="order-3 ml-auto">
          {{ $t('dialogs.manageTransaction.form.closeButton') }}
        </Button>
      </DialogClose>

      <!-- After Close in the DOM, so opening the dialog never puts focus on a one-press dismiss. -->
      <span v-if="transaction" class="order-2 inline-flex">
        <MarkReviewedButton :subject-ids="reviewSubjectIds" />
      </span>
    </div>
    <ScrollArea class="min-h-0">
      <div class="relative grid grid-cols-1 md:grid-cols-[450px_minmax(0,1fr)]">
        <div v-if="isDetailsOnly" class="px-6 pb-6">
          <PortfolioLinkedView
            v-if="isPortfolioLinkedView"
            :transaction="$props.transaction!"
            @close-modal="closeModal"
          />
          <VentureLinkedView
            v-else-if="isVentureLinkedView"
            :transaction="$props.transaction!"
            @close-modal="closeModal"
          />
          <ManagedValueView v-else :transaction="$props.transaction!" @close-modal="closeModal" />
          <div v-if="isMobileView" class="mt-6"><ReuseMoreOptions /></div>
        </div>
        <div v-else class="px-6 pb-6">
          <type-selector
            :selected-transaction-type="currentTxType"
            :transaction="transaction"
            :account="transaction ? accountsRecord[transaction.accountId] : undefined"
            :disabled="isFormFieldsDisabled"
            :is-transfer-disabled="Boolean(form.isPlanned) || isMultiAccount"
            :is-type-locked="isSavedMultiAccount || hasLinkedPaymentLegs || isLoanSet || isLoanRemoved"
            class="mb-6"
            @change-tx-type="selectTransactionType"
          />

          <ManualMatchNotice
            v-if="manualMatchLeg"
            v-model:pending="isUnmatchPending"
            class="mb-6"
            :transaction="manualMatchLeg"
            @unmatched="closeModal"
          />

          <div>
            <div :class="isMobileView && 'grid grid-cols-2 gap-x-3'">
              <form-row>
                <input-field
                  v-if="isMultiAccount"
                  trailing-icon-css-class="px-2"
                  :model-value="paymentTotalLabel"
                  :label="$t('dialogs.manageTransaction.form.amountLabel')"
                  type="text"
                  readonly
                  class="[&_input]:bg-muted [&_input]:cursor-default"
                  tabindex="-1"
                  :disabled="isFormFieldsDisabled || isAmountFieldDisabled"
                >
                  <template #iconTrailing>
                    <CurrencyChip v-if="currencyCode" :code="currencyCode" />
                  </template>
                </input-field>
                <input-field
                  v-else
                  trailing-icon-css-class="px-2"
                  ref="amountFieldRef"
                  v-model="form.amount"
                  :label="$t('dialogs.manageTransaction.form.amountLabel')"
                  type="number"
                  :decimals="amountDecimals"
                  :disabled="isFormFieldsDisabled || isAmountFieldDisabled"
                  only-positive
                  :placeholder="$t('dialogs.manageTransaction.form.amountPlaceholder')"
                  :error-message="amountErrorMessage"
                  autofocus
                  @blur="touchField('form.amount')"
                >
                  <template #iconTrailing>
                    <CurrencyChip v-if="currencyCode" :code="currencyCode" />
                  </template>
                </input-field>
              </form-row>
              <ReuseDateField v-if="isMobileView" />
            </div>

            <p v-if="wouldOverdrawLoanSource" class="text-warning-text -mt-1 px-1 text-xs">
              {{ $t('dialogs.loanPayment.overdrawWarning', { account: form.account?.name ?? '' }) }}
            </p>

            <p v-if="isLoanUnavailable" class="text-warning-text -mt-1 px-1 text-sm" data-test="loan-unavailable">
              {{ $t('dialogs.manageTransaction.loanPayment.loanUnavailable') }}
            </p>

            <PaymentLegsField
              v-if="isMultiAccount && !isTransferTx"
              ref="paymentLegsFieldRef"
              v-model:account="form.account"
              v-model:amount="form.amount"
              :legs="form.paymentLegs ?? []"
              :label="paymentLegsLabel"
              :main-accounts="nonTransferSourceAccounts"
              :leg-accounts="manualSourceAccountsActiveFirst"
              :currency-code="currencyCode"
              :transaction-type="
                currentTxType === FORM_TYPES.income ? TRANSACTION_TYPES.income : TRANSACTION_TYPES.expense
              "
              :time="form.time"
              :main-transaction-id="transaction?.id"
              :disabled="isFormFieldsDisabled"
              :is-main-locked="!isEditableAsManual"
              :hint="paymentLegsHint"
              :main-amount-error="amountErrorMessage"
              :show-leg-errors="showLegErrors"
              @update:legs="setPaymentLegs"
              @main-amount-blur="touchField('form.amount')"
            >
              <template #label-right>
                <ReuseMultiAccountPill />
              </template>
            </PaymentLegsField>

            <account-field
              v-else
              v-model:account="form.account"
              v-model:to-account="form.toAccount"
              v-model:to-portfolio="form.toPortfolio"
              v-model:destination-type="transferDestinationType"
              :disabled="isFormFieldsDisabled"
              :is-transfer-transaction="isTransferTx"
              :is-transaction-linking="!!linkedTransaction"
              :accounts="isTransferTx ? txTargetableSourceAccountsActiveFirst : nonTransferSourceAccounts"
              :from-account-disabled="fromAccountFieldDisabled"
              :to-account-disabled="toAccountFieldDisabled"
              :destination-type-disabled="isDestinationTypeLocked"
              :filtered-accounts="transferDestinationAccounts"
              :portfolios="portfolios ?? []"
            >
              <template v-if="isPlannedToggleVisible || isPlannedBadgeVisible" #account-field-right>
                <PlannedToggle
                  variant="addon"
                  :model-value="Boolean(form.isPlanned)"
                  :readonly="isPlannedBadgeVisible"
                  :disabled="isFormFieldsDisabled"
                  :tooltip-override="isPlannedBadgeVisible ? undefined : plannedTooltipOverride"
                  @update:model-value="(value) => (form.isPlanned = value)"
                />
              </template>

              <!-- The zero-accounts fallback renders an input-field, which has no field-right
                   slot, so the toggle stays in its label row. -->
              <template v-if="isPlannedToggleVisible || isPlannedBadgeVisible" #account-label-right>
                <PlannedToggle
                  :model-value="Boolean(form.isPlanned)"
                  :readonly="isPlannedBadgeVisible"
                  :disabled="isFormFieldsDisabled"
                  :tooltip-override="isPlannedBadgeVisible ? undefined : plannedTooltipOverride"
                  @update:model-value="(value) => (form.isPlanned = value)"
                />
              </template>

              <template v-if="!isTransferTx" #account-label-pill>
                <ReuseMultiAccountPill />
              </template>

              <template v-if="bankBalanceHintKey && isFromAccountBankHint" #account-label-after>
                <FieldHint :id="BANK_BALANCE_HINT_ID" :text="$t(bankBalanceHintKey)" variant="icon" />
              </template>

              <template v-if="bankBalanceHintKey && isToAccountBankHint" #to-account-label-after>
                <FieldHint :id="BANK_BALANCE_HINT_ID" :text="$t(bankBalanceHintKey)" variant="icon" />
              </template>

              <template #account-hint>
                <FieldHint
                  v-if="bankBalanceHintKey"
                  :id="BANK_BALANCE_HINT_ID"
                  :text="$t(bankBalanceHintKey)"
                  variant="callout"
                  class="mt-1"
                />
              </template>

              <template #destination-bottom>
                <div
                  v-if="isTransferTx && form.toPortfolio && !isFormCreation && !linkedTransaction"
                  class="flex items-center gap-2"
                >
                  <label class="flex cursor-pointer items-center gap-3">
                    <Checkbox v-model="form.portfolioCashAlreadyReflected" :disabled="isFormFieldsDisabled" />
                    <span class="text-sm leading-none font-medium">
                      {{ $t('dialogs.manageTransaction.form.portfolioCashAlreadyReflectedLabel') }}
                    </span>
                  </label>
                  <HintIcon :content="$t('dialogs.manageTransaction.form.portfolioCashAlreadyReflectedHint')" />
                </div>

                <template v-if="isTargetFieldVisible">
                  <form-row>
                    <input-field
                      trailing-icon-css-class="px-2"
                      ref="targetAmountFieldRef"
                      v-model="form.targetAmount"
                      :disabled="isFormFieldsDisabled || isTargetAmountFieldDisabled"
                      only-positive
                      :label="$t('dialogs.manageTransaction.form.targetAmountLabel')"
                      :placeholder="$t('dialogs.manageTransaction.form.targetAmountPlaceholder')"
                      type="number"
                      :decimals="targetAmountDecimals"
                      :error-message="targetAmountErrorMessage"
                      @blur="touchField('form.targetAmount')"
                    >
                      <template #iconTrailing>
                        <CurrencyChip v-if="targetCurrency?.currency?.code" :code="targetCurrency.currency.code" />
                      </template>
                    </input-field>
                  </form-row>
                </template>

                <!-- Transfer linking on accounts shared *with* the caller isn't supported by
                   the backend yet – hide the linker for recipients rather than letting
                   them trigger a confusing server error. -->
                <LinkTransactionSection
                  v-if="transferDestinationType === 'account' && !isAccountSharedWithCaller"
                  v-model:linked-transaction="linkedTransaction"
                  :is-transfer-tx="isTransferTx"
                  :is-form-creation="isFormCreation"
                  :opposite-transaction="oppositeTransaction"
                  :transaction-type="transaction?.transactionType"
                  :disabled="isFormFieldsDisabled"
                  :origin-transaction-id="transaction?.id"
                  :origin-amount="form.amount ? Number(form.amount) : null"
                  :origin-account-id="form.account?.id"
                  @unlink="unlinkTransactions"
                />
              </template>
            </account-field>

            <!-- Picking a transaction to link collapses account-field to its single-account
               branch (no destination panel), so the pending linked leg gets its own panel. -->
            <template v-if="isTransferTx && linkedTransaction">
              <form-row>
                <DestinationPanel :label="$t('dialogs.manageTransaction.form.destinationGroupLabel')">
                  <LinkTransactionSection
                    v-model:linked-transaction="linkedTransaction"
                    :is-transfer-tx="isTransferTx"
                    :is-form-creation="isFormCreation"
                    :opposite-transaction="oppositeTransaction"
                    :transaction-type="transaction?.transactionType"
                    :disabled="isFormFieldsDisabled"
                    :origin-transaction-id="transaction?.id"
                    :origin-amount="form.amount ? Number(form.amount) : null"
                    :origin-account-id="form.account?.id"
                    @unlink="unlinkTransactions"
                  />
                </DestinationPanel>
              </form-row>
            </template>

            <template v-if="!isTransferTx">
              <form-row>
                <category-select-field
                  ref="categoryFieldRef"
                  v-model="form.category"
                  :label="$t('dialogs.manageTransaction.form.categoryLabel')"
                  :placeholder="$t('dialogs.manageTransaction.form.selectCategoryPlaceholder')"
                  :values="effectiveFormattedCategories"
                  :unlisted-ids="unlistedCategoryIds"
                  :error-message="categoryErrorMessage"
                  :categories-map="isAccountSharedWithCaller ? effectiveCategoriesMap : undefined"
                  :shared-owner-username="isAccountSharedWithCaller ? accountShare?.owner.username : undefined"
                  label-key="name"
                  :disabled="isFormFieldsDisabled"
                  @update:model-value="handleCategoryPicked"
                >
                  <template #field-right>
                    <LabelPill
                      data-test="split-toggle"
                      variant="addon"
                      :active="hasSplits"
                      :disabled="isFormFieldsDisabled || isMultiAccount || isLoanSet"
                      :aria-label="$t('dialogs.manageTransaction.form.splitPillLabel')"
                      @click="isSplitDialogOpen = true"
                    >
                      <SplitIcon class="size-3.5" />
                      {{ $t('dialogs.manageTransaction.form.splitPillLabel') }}
                    </LabelPill>
                  </template>
                </category-select-field>

                <p v-if="isMultiAccount" class="text-muted-foreground mt-1 px-1 text-xs">
                  {{ $t('dialogs.manageTransaction.form.paymentLegs.splitUnavailableHint') }}
                </p>

                <p v-if="templating.isCategoryDeleted.value" class="text-warning-text mt-1 px-1 text-xs">
                  {{ $t('dialogs.manageTransaction.templates.categoryDeletedHint') }}
                </p>

                <Button
                  v-if="hasSplits"
                  type="button"
                  variant="ghost"
                  class="border-border bg-muted/30 hover:bg-muted/50 mt-2 h-auto w-full justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-normal transition-colors"
                  :disabled="isFormFieldsDisabled"
                  @click="isSplitDialogOpen = true"
                >
                  <span class="flex items-center gap-1.5">
                    <SplitIcon class="text-muted-foreground size-3.5" />
                    <span class="font-medium">
                      {{ $t('dialogs.manageTransaction.form.splitInfo', { count: (form.splits?.length ?? 0) + 1 }) }}
                    </span>
                  </span>
                  <span class="text-muted-foreground flex items-center gap-1.5 tabular-nums">
                    {{
                      formatUIAmount(splitsTotal, {
                        currency: currencyCode,
                        meta: form.account?.currencyMeta,
                        revealed: true,
                      })
                    }}
                    <span aria-hidden="true">·</span>
                    {{ $t('dialogs.manageTransaction.form.editSplit') }}
                  </span>
                </Button>
              </form-row>

              <!-- Split Dialog -->
              <SplitDialog
                v-model:open="isSplitDialogOpen"
                v-model="form.splits"
                :total-amount="form.amount ? Number(form.amount) : null"
                :currency-code="currencyCode"
                :currency-meta="form.account?.currencyMeta"
                :main-category="form.category"
                :categories="effectiveFormattedCategories"
              />

              <TemplateFormDialog
                v-model:open="templating.editor.isOpen.value"
                :mode="templating.editor.mode.value"
                :template="templating.editor.target.value"
                :initial="templating.editor.initial.value"
                :existing-names="templating.editor.existingNames.value"
                :sources="templating.templateSources.value"
                @saved="templating.editor.onSaved"
                @deleted="templating.editor.onDeleted"
              />

              <ResponsiveAlertDialog
                v-model:open="templating.isApplyConfirmOpen.value"
                :confirm-label="$t('dialogs.manageTransaction.templates.use')"
                @confirm="templating.confirmApply"
              >
                <template #title>{{ $t('dialogs.manageTransaction.templates.applyConfirmTitle') }}</template>
                <template #description>
                  {{ $t('dialogs.manageTransaction.templates.applyConfirmDescription') }}
                </template>
              </ResponsiveAlertDialog>
            </template>

            <ReuseDateField v-if="!isMobileView" />

            <div :class="isMobileView && !isTransferTx && 'grid grid-cols-2 gap-x-3'">
              <form-row v-if="!isTransferTx">
                <payee-select-field
                  v-model="form.payeeId"
                  :label="$t('dialogs.manageTransaction.form.payeeLabel')"
                  :disabled="isFormFieldsDisabled"
                  :account-id="resolvedAccountId"
                  :owner-scoped="isAccountSharedWithCaller"
                  @payee-selected="handlePayeeSelected"
                />
              </form-row>
              <ReusePaymentType v-if="isMobileView" />
            </div>

            <ReuseMoreOptions v-if="isMobileView" />
          </div>
        </div>

        <div v-if="!isMobileView" class="bg-muted border-border border-l px-6 py-6 dark:bg-black/20">
          <ReuseMoreOptions />
        </div>
      </div>
    </ScrollArea>

    <div v-if="!isReadOnly || canDelete" class="border-border bg-dialog flex items-center gap-3 border-t px-6 py-4">
      <Button
        v-if="canDelete"
        class="min-w-25"
        :disabled="isFormFieldsDisabled"
        :aria-label="$t('dialogs.manageTransaction.form.deleteAriaLabel')"
        variant="soft-destructive"
        @click="isDeleteConfirmOpen = true"
      >
        <Trash2Icon class="size-4" />
        {{ $t('dialogs.manageTransaction.form.deleteButton') }}
      </Button>
      <p v-else-if="isDeleteBlockedByPayment" class="text-muted-foreground text-sm">
        {{ $t('dialogs.manageTransaction.form.deleteBlockedByPayment') }}
      </p>
      <ResponsiveAlertDialog
        v-if="canDelete"
        v-model:open="isDeleteConfirmOpen"
        :confirm-label="$t('dialogs.manageTransaction.form.deleteButton')"
        confirm-variant="destructive"
        :confirm-disabled="isFormFieldsDisabled"
        @confirm="deleteTransactionHandler"
      >
        <template #title>{{ $t('dialogs.manageTransaction.form.deleteConfirmTitle') }}</template>
        <template #description>{{ $t('dialogs.manageTransaction.form.deleteConfirmDescription') }}</template>
      </ResponsiveAlertDialog>
      <div class="ml-auto flex items-center gap-2">
        <DesktopOnlyTooltip
          v-if="isDuplicateVisible"
          :content="$t('dialogs.manageTransaction.form.duplicateButton')"
          :disabled="!isMobileView"
        >
          <Button
            variant="outline"
            :size="isMobileView ? 'icon' : 'default'"
            :aria-label="$t('dialogs.manageTransaction.form.duplicateButton')"
            :disabled="isFormFieldsDisabled"
            @click="duplicate"
          >
            <CopyIcon class="size-4" />
            <template v-if="!isMobileView">
              {{ $t('dialogs.manageTransaction.form.duplicateButton') }}
              <kbd
                aria-hidden="true"
                class="text-muted-foreground inline-flex items-center gap-0.5 text-xs font-medium"
              >
                <CommandIcon v-if="isMac" class="size-3" />
                <template v-else>Ctrl</template>
                D
              </kbd>
            </template>
          </Button>
        </DesktopOnlyTooltip>
        <label
          v-if="isCreateMoreAvailable"
          :class="cn('flex items-center gap-2 text-sm whitespace-nowrap', !isFormFieldsDisabled && 'cursor-pointer')"
        >
          <Switch
            :model-value="createMore"
            :disabled="isFormFieldsDisabled"
            @update:model-value="(value: boolean) => emit('update:createMore', value)"
          />
          {{ $t('dialogs.manageTransaction.form.createMore.label') }}
        </label>
        <Button
          v-if="!isReadOnly"
          class="min-w-30"
          :aria-label="
            isFormCreation
              ? $t('dialogs.manageTransaction.form.createAriaLabel')
              : $t('dialogs.manageTransaction.form.editAriaLabel')
          "
          :disabled="isFormFieldsDisabled || isSubmitBlocked"
          @click="submit()"
        >
          {{
            isLoading
              ? $t('dialogs.manageTransaction.form.loadingButton')
              : isFormCreation
                ? $t('dialogs.manageTransaction.form.createButton')
                : $t('dialogs.manageTransaction.form.editButton')
          }}
          <kbd
            v-if="!isMobileView"
            aria-hidden="true"
            class="text-primary-foreground/70 inline-flex items-center gap-0.5 text-xs font-medium"
          >
            <CommandIcon v-if="isMac" class="size-3" />
            <template v-else>Ctrl</template>
            <CornerDownLeftIcon class="size-3" />
          </kbd>
        </Button>
      </div>
    </div>
  </div>
</template>
