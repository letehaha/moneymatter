<script lang="ts" setup>
import type { AccountModel } from '@bt/shared/types';
import { useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';

import type { TransferSide } from '../types';
import { attachmentsQuery } from '../utils/attachments-query';
import { hasSameFiles } from '../utils/same-files';
import AttachmentsSection from './attachments-section.vue';
import SideFields from './side-fields.vue';

const props = defineProps<{
  /** Set when the files can differ between the two sides of a transfer. */
  accounts: Record<TransferSide, AccountModel> | null;
  /** Saved rows; without them the files are only collected for the caller to upload. */
  transactionIds: Partial<Record<TransferSide, string>>;
  disabled?: boolean;
}>();

const pending = defineModel<File[]>('pending', { required: true });
/** Files of the "To" side of a new transfer; unset, both sides get `pending`. */
const pendingToSide = defineModel<File[] | undefined>('pendingToSide', { required: true });

const isSavedPair = computed(() => !!props.accounts && !!props.transactionIds.from && !!props.transactionIds.to);

const useSideFiles = ({ side }: { side: TransferSide }) => {
  const query = computed(() => attachmentsQuery({ transactionId: props.transactionIds[side] }));
  return useQuery({
    queryKey: computed(() => query.value.queryKey),
    queryFn: () => query.value.queryFn(),
    enabled: isSavedPair,
  });
};
const fromQuery = useSideFiles({ side: 'from' });
const toQuery = useSideFiles({ side: 'to' });

// Until both lists are known, nothing says whether the sides hold the same files.
const isUnresolvedPair = computed(() => isSavedPair.value && !(fromQuery.isSuccess.value && toQuery.isSuccess.value));

const toIdentities = ({ files }: { files: File[] }) => files.map(({ name, size }) => ({ filename: name, size }));
const isSame = computed(() =>
  isSavedPair.value
    ? !isUnresolvedPair.value && hasSameFiles({ from: fromQuery.data.value!, to: toQuery.data.value! })
    : hasSameFiles({
        from: toIdentities({ files: pending.value }),
        to: toIdentities({ files: pendingToSide.value ?? pending.value }),
      }),
);

// Only the toggle combines the sides again: files deleted from one side until the lists match must
// not turn the next delete into one that reaches both. While a list refetches, a difference can be
// one side's lag.
const isSavedSplit = ref(false);
watch(
  () =>
    isSavedPair.value &&
    !isUnresolvedPair.value &&
    !fromQuery.isFetching.value &&
    !toQuery.isFetching.value &&
    !isSame.value,
  (isDifferent) => {
    if (isDifferent) isSavedSplit.value = true;
  },
  { immediate: true },
);
const isSplit = computed(
  () => !!props.accounts && (isSavedPair.value ? isSavedSplit.value : pendingToSide.value !== undefined),
);

const toggle = () => {
  if (isSavedPair.value) isSavedSplit.value = !isSavedSplit.value;
  else pendingToSide.value = pendingToSide.value ? undefined : [...pending.value];
};
</script>

<template>
  <div>
    <SideFields
      v-slot="{ side, label }"
      :label="$t('dialogs.manageTransaction.form.attachments.label')"
      :accounts="accounts"
      :is-split="isSplit"
      :disabled="disabled || isUnresolvedPair"
      :merge-blocked-reason="isSame ? undefined : $t('dialogs.manageTransaction.form.sides.attachmentsDiffer')"
      @toggle="toggle"
    >
      <AttachmentsSection
        v-if="side === 'to'"
        :pending="pendingToSide ?? []"
        :transaction-id="transactionIds.to"
        :account-name="accounts?.to.name"
        :disabled="disabled"
        @update:pending="(files) => (pendingToSide = files)"
      />
      <AttachmentsSection
        v-else
        v-model:pending="pending"
        :transaction-id="transactionIds.from"
        :mirror-transaction-id="isSavedPair && isSame && !isSplit ? transactionIds.to : undefined"
        :account-name="isSplit ? accounts?.from.name : undefined"
        :label="label"
        :disabled="disabled || (isSavedPair && !isSame && !isSplit)"
      />
    </SideFields>
    <p
      v-if="isSavedPair && (fromQuery.isError.value || toQuery.isError.value)"
      class="text-destructive-text mt-1 px-1 text-sm"
    >
      {{ $t('dialogs.manageTransaction.form.attachments.listLoadFailed') }}
    </p>
  </div>
</template>
