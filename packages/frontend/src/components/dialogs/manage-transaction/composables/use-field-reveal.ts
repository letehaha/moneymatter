import type { TransactionOptionalField } from '@bt/shared/types';
import {
  EyeOffIcon,
  GlobeIcon,
  HandCoinsIcon,
  HashIcon,
  HouseIcon,
  LinkIcon,
  MapPinIcon,
  PaperclipIcon,
  TagIcon,
  Undo2Icon,
  UserIcon,
} from '@lucide/vue';
import { type Component, type MaybeRefOrGetter, computed, ref, toValue, watchEffect } from 'vue';

import type { UI_FORM_STRUCT } from '../types';
import { type SideField, hasSideValue } from '../utils/transfer-sides';

export type MountableField =
  | TransactionOptionalField
  | 'payee'
  | 'tags'
  | 'attachments'
  | 'linkedAsset'
  | 'excludeFromStats';

const FIELD_CHIPS = {
  payee: { icon: UserIcon, labelKey: 'dialogs.manageTransaction.form.payeeLabel' },
  tags: { icon: TagIcon, labelKey: 'dialogs.manageTransaction.form.tagsLabel' },
  attachments: { icon: PaperclipIcon, labelKey: 'dialogs.manageTransaction.form.attachments.label' },
  externalUrl: { icon: LinkIcon, labelKey: 'dialogs.manageTransaction.form.externalUrlLabel' },
  externalReference: { icon: HashIcon, labelKey: 'dialogs.manageTransaction.form.externalReferenceLabel' },
  location: { icon: MapPinIcon, labelKey: 'dialogs.manageTransaction.form.location.label' },
  originalAmount: { icon: GlobeIcon, labelKey: 'dialogs.manageTransaction.form.originalAmountLabel' },
  linkedAsset: { icon: HouseIcon, labelKey: 'dialogs.manageTransaction.form.linkedAssetLabel' },
  excludeFromStats: {
    icon: EyeOffIcon,
    labelKey: 'dialogs.manageTransaction.form.excludeFromStatsChipLabel',
  },
} satisfies Record<MountableField, { icon: Component; labelKey: string }>;

const MOUNTABLE_FIELDS = Object.keys(FIELD_CHIPS) as MountableField[];

type AddFieldChip = {
  key: MountableField | 'refund' | 'loanPayment';
  icon: Component;
  labelKey: string;
  onClick: () => void;
};

export const useFieldReveal = ({
  form,
  hasPendingAttachments,
  isMobileView,
  isSavedTransaction,
  isOriginalAmountAvailable,
  isPayeeAvailable,
  isStatsExclusionAvailable,
  isAttachmentsAvailable,
  isRefundAvailable,
  isRefundLinked,
  isLinkedAssetAvailable,
  isLoanPaymentAvailable,
  isLoanSet,
  isOptionalFieldEnabled,
  onLinkRefund,
  onLinkLoanPayment,
  onReveal,
}: {
  form: MaybeRefOrGetter<UI_FORM_STRUCT>;
  hasPendingAttachments: MaybeRefOrGetter<boolean>;
  isMobileView: MaybeRefOrGetter<boolean>;
  isSavedTransaction: MaybeRefOrGetter<boolean>;
  isOriginalAmountAvailable: MaybeRefOrGetter<boolean>;
  /** False where the payee has its own place outside the optional fields. */
  isPayeeAvailable: MaybeRefOrGetter<boolean>;
  isStatsExclusionAvailable: MaybeRefOrGetter<boolean>;
  isAttachmentsAvailable: MaybeRefOrGetter<boolean>;
  isRefundAvailable: MaybeRefOrGetter<boolean>;
  isRefundLinked: MaybeRefOrGetter<boolean>;
  isLinkedAssetAvailable: MaybeRefOrGetter<boolean>;
  isLoanPaymentAvailable: MaybeRefOrGetter<boolean>;
  isLoanSet: MaybeRefOrGetter<boolean>;
  isOptionalFieldEnabled: (field: TransactionOptionalField) => boolean;
  onLinkRefund: () => void;
  onLinkLoanPayment: () => void;
  onReveal: ({ field }: { field: MountableField }) => void;
}) => {
  // Fields mount in their fixed template slots, so click order never changes the layout.
  const mounted = ref(new Set<MountableField>());

  // A field that once held a value stays mounted, so clearing it never pulls the field away mid-edit.
  watchEffect(() => {
    const values = toValue(form);
    const hasOnAnySide = ({ field }: { field: SideField }) => hasSideValue({ form: values, field });
    const hasValue: Record<MountableField, boolean> = {
      payee: hasOnAnySide({ field: 'payee' }),
      tags: hasOnAnySide({ field: 'tags' }),
      attachments: toValue(hasPendingAttachments),
      externalUrl: hasOnAnySide({ field: 'externalUrl' }),
      externalReference: hasOnAnySide({ field: 'externalReference' }),
      location: hasOnAnySide({ field: 'location' }),
      originalAmount: values.originalAmount != null || !!values.originalCurrency,
      linkedAsset: !!values.linkedAssetId,
      // A linked row reveals the switch without turning it on.
      excludeFromStats: hasOnAnySide({ field: 'excludeFromStats' }) || !!values.linkedAssetId,
    };
    for (const field of MOUNTABLE_FIELDS) if (hasValue[field]) mounted.value.add(field);
  });

  const shown = computed<Record<MountableField, boolean>>(() => {
    const isMounted = (field: MountableField) => mounted.value.has(field);
    return {
      payee: isMounted('payee'),
      tags: !toValue(isMobileView) || isMounted('tags'),
      // A saved row's attachment count is only known once the section itself fetches it.
      attachments: !toValue(isMobileView) || toValue(isSavedTransaction) || isMounted('attachments'),
      externalUrl: isMounted('externalUrl'),
      externalReference: isMounted('externalReference'),
      location: isMounted('location'),
      originalAmount: isMounted('originalAmount'),
      linkedAsset: isMounted('linkedAsset'),
      excludeFromStats: toValue(isStatsExclusionAvailable) && isMounted('excludeFromStats'),
    };
  });

  const mount = ({ field }: { field: MountableField }) => {
    mounted.value.add(field);
    // Revealing the switch turns it on: the chip reads "exclude from stats", so an off switch
    // behind it would look like the action failed.
    if (field === 'excludeFromStats') toValue(form).excludeFromStats = true;
    onReveal({ field });
  };

  const chips = computed(() => {
    const isOffered: Record<MountableField, boolean> = {
      payee: toValue(isPayeeAvailable),
      tags: true,
      attachments: toValue(isAttachmentsAvailable),
      externalUrl: isOptionalFieldEnabled('externalUrl'),
      externalReference: isOptionalFieldEnabled('externalReference'),
      location: isOptionalFieldEnabled('location'),
      originalAmount: isOptionalFieldEnabled('originalAmount') && toValue(isOriginalAmountAvailable),
      linkedAsset: toValue(isLinkedAssetAvailable),
      excludeFromStats: toValue(isStatsExclusionAvailable),
    };
    const result: AddFieldChip[] = MOUNTABLE_FIELDS.filter((field) => isOffered[field] && !shown.value[field]).map(
      (field) => ({ key: field, ...FIELD_CHIPS[field], onClick: () => mount({ field }) }),
    );
    if (toValue(isRefundAvailable) && !toValue(isRefundLinked)) {
      result.push({
        key: 'refund',
        icon: Undo2Icon,
        labelKey: 'dialogs.manageTransaction.markAsRefund.linkRefund',
        onClick: onLinkRefund,
      });
    }
    if (toValue(isLoanPaymentAvailable) && !toValue(isLoanSet)) {
      result.push({
        key: 'loanPayment',
        icon: HandCoinsIcon,
        labelKey: 'dialogs.manageTransaction.loanPayment.pill',
        onClick: onLinkLoanPayment,
      });
    }
    return result;
  });

  return { shown, chips, mount };
};
