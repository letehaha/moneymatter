<script lang="ts" setup>
import { previewBulkTransfer } from '@/api/transactions';
import { OUT_OF_WALLET_ACCOUNT_MOCK } from '@/common/const';
import { FormattedCategory } from '@/common/types';
import { getAccountDisplayLabel } from '@/common/utils/account-display';
import HintIcon from '@/components/common/hint-icon.vue';
import TagIcon from '@/components/common/icons/tag-icon.vue';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import CategorySelectField from '@/components/fields/category-select-field.vue';
import PayeeSelectField from '@/components/fields/payee-select-field.vue';
import TagSelectField from '@/components/fields/tag-select-field.vue';
import TextareaField from '@/components/fields/textarea-field.vue';
import { usePayeeLookup } from '@/composable/data-queries/payees';
import { useNotificationCenter } from '@/components/notification-center';
import { useAutoTagApply } from '@/composable/use-auto-tag-apply';
import { Button } from '@/components/lib/ui/button';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { Switch } from '@/components/lib/ui/switch';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { extractApiErrorMessage } from '@/js/errors';
import { useCategoriesStore, useTagsStore } from '@/stores';
import { AlignLeftIcon, ArrowLeftRightIcon, EyeOffIcon, XIcon } from '@lucide/vue';
import {
  TagModel,
  type BulkTarget,
  type BulkTransferTarget,
  type BulkUpdateTagMode,
  type RecordId,
} from '@bt/shared/types';
import { useMutation } from '@tanstack/vue-query';
import { storeToRefs } from 'pinia';
import { computed, nextTick, reactive, ref, toRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BulkTransferField from './bulk-transfer-field.vue';
import { type BulkTransferForm, getEmptyBulkTransferForm, toBulkTransferTarget } from './bulk-transfer-form';

type TagMode = BulkUpdateTagMode;

export interface BulkEditFormValues {
  categoryId?: RecordId;
  tagIds?: string[];
  tagMode?: TagMode;
  note?: string;
  payeeId?: RecordId;
  excludeFromStats?: boolean;
  transfer?: BulkTransferTarget;
}

const props = defineProps<{
  open: boolean;
  selectedCount: number;
  isLoading: boolean;
  getBulkTarget: () => BulkTarget;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  apply: [values: BulkEditFormValues];
}>();

const { t } = useI18n();
const { addErrorNotification } = useNotificationCenter();
const { formattedCategories } = storeToRefs(useCategoriesStore());
const tagsStore = useTagsStore();
const { tags } = storeToRefs(tagsStore);
tagsStore.loadTags();

const isOpen = computed({
  get: () => props.open,
  set: (value: boolean) => emit('update:open', value),
});

const form = reactive({
  category: null as FormattedCategory | null,
  tagIds: [] as string[],
  tagMode: 'add' as TagMode,
  note: '',
  payeeId: null as string | null,
  excludeFromStats: null as boolean | null,
  transfer: null as BulkTransferForm | null,
});

const isConfirmDialogOpen = ref(false);
const isNoteShown = ref(false);
const extraFieldsRef = ref<HTMLElement | null>(null);

const focusExtraField = async (selector: string) => {
  await nextTick();
  extraFieldsRef.value?.querySelector<HTMLElement>(selector)?.focus();
};
const revealNote = () => {
  isNoteShown.value = true;
  focusExtraField('textarea');
};
const revealExcludeFromStats = () => {
  form.excludeFromStats = true;
  focusExtraField('[role="switch"]');
};
const revealTransfer = () => {
  form.transfer = getEmptyBulkTransferForm();
  focusExtraField('[data-field="transfer"] [aria-pressed="true"]');
};
const clearTransfer = () => {
  form.transfer = null;
  focusExtraField('[data-chip="transfer"]');
};
const clearExcludeFromStats = () => {
  form.excludeFromStats = null;
  focusExtraField('[data-chip="excludeFromStats"]');
};

// Picking a payee pre-fills its default tags into the tag field (the user
// can still adjust them and the mode before applying). Same dual-set model
// as the transaction form — see `useAutoTagApply`.
const { apply: applyAutoTags, reset: resetAutoTagTracking } = useAutoTagApply({
  tagIds: toRef(form, 'tagIds'),
  sources: { payee: () => form.payeeId },
});
const handlePayeeSelected = ({ defaultTagIds }: { defaultTagIds: string[] }) => {
  applyAutoTags({ source: 'payee', autoTagIds: defaultTagIds });
};

const resetForm = () => {
  form.category = null;
  form.tagIds = [];
  form.tagMode = 'add';
  form.note = '';
  form.payeeId = null;
  form.excludeFromStats = null;
  form.transfer = null;
  isNoteShown.value = false;
  resetAutoTagTracking();
};

watch(isOpen, (open) => {
  if (open) {
    resetForm();
  }
});

const hasCategory = computed(() => form.category !== null);
const hasTags = computed(() => form.tagIds.length > 0);
// A payee can refill the tags later, and they must not inherit a Replace or Remove chosen for earlier tags.
watch(hasTags, (value) => {
  if (!value) form.tagMode = 'add';
});
const hasNote = computed(() => form.note.trim().length > 0);
const hasPayee = computed(() => form.payeeId !== null);
const hasExcludeFromStats = computed(() => form.excludeFromStats !== null);
const transferTarget = computed(() => toBulkTransferTarget({ form: form.transfer }));

const hasNonTransferChanges = computed(
  () => hasCategory.value || hasTags.value || hasNote.value || hasPayee.value || hasExcludeFromStats.value,
);
const hasAnyChanges = computed(() => hasNonTransferChanges.value || transferTarget.value !== null);

const transferPreview = useMutation({ mutationFn: previewBulkTransfer });
// Counted from the dialog's own total: the server may never see a selected row it can't act on.
const transferSkippedCount = computed(() =>
  Math.max(props.selectedCount - (transferPreview.data.value?.convertibleCount ?? 0), 0),
);
// The backend refuses an edit that would change nothing.
const isConfirmDisabled = computed(
  () =>
    transferTarget.value !== null && !hasNonTransferChanges.value && transferPreview.data.value?.convertibleCount === 0,
);
const transferTargetName = computed(() => {
  if (!form.transfer) return '';
  if (form.transfer.type === 'portfolio') return form.transfer.portfolio?.name ?? '';
  if (transferTarget.value?.kind === 'out_of_wallet') return t(OUT_OF_WALLET_ACCOUNT_MOCK.name);
  return form.transfer.account ? getAccountDisplayLabel(form.transfer.account) : '';
});

// Need the Payee name in the confirm dialog summary; resolve from the full payee
// lookup so a payee past the picker's top-50 list still shows its name.
const { byId: payeesById } = usePayeeLookup();
const selectedPayeeName = computed(() => {
  if (!form.payeeId) return '';
  return payeesById.value.get(form.payeeId)?.name ?? '';
});

const isApplyDisabled = computed(() => {
  if (props.isLoading || transferPreview.isPending.value) return true;
  if (props.selectedCount === 0) return true;
  return !hasAnyChanges.value;
});

const selectedTags = computed(() => {
  return form.tagIds
    .map((id) => tags.value.find((tag) => tag.id === id))
    .filter((tag): tag is TagModel => tag !== undefined);
});

const truncatedNote = computed(() => {
  if (!hasNote.value) return '';
  return form.note.length > 50 ? form.note.slice(0, 50) + '...' : form.note;
});

const handleApplyClick = async () => {
  const transfer = transferTarget.value;
  if (transfer) {
    try {
      await transferPreview.mutateAsync({ ...props.getBulkTarget(), transfer });
    } catch (error) {
      addErrorNotification(extractApiErrorMessage(error) || t('transactions.bulkEdit.unexpectedError'));
      return;
    }
    // The form stays editable meanwhile, and the count is only right for the target it was asked for.
    if (!isOpen.value || transferTarget.value !== transfer) return;
  }
  isConfirmDialogOpen.value = true;
};

const tagModeLabel = computed(() => {
  const labels: Record<TagMode, string> = {
    add: t('transactions.bulkEdit.tagModeAdd'),
    replace: t('transactions.bulkEdit.tagModeReplace'),
    remove: t('transactions.bulkEdit.tagModeRemove'),
  };
  return labels[form.tagMode];
});

const tagModeItems = computed(
  () =>
    [
      { value: 'add', label: t('transactions.bulkEdit.tagModeAddShort') },
      { value: 'replace', label: t('transactions.bulkEdit.tagModeReplaceShort') },
      { value: 'remove', label: t('transactions.bulkEdit.tagModeRemoveShort') },
    ] satisfies { value: TagMode; label: string }[],
);

const tagModeHint = computed(() => {
  const hints: Record<TagMode, string> = {
    add: t('transactions.bulkEdit.tagModeAddHint'),
    replace: t('transactions.bulkEdit.tagModeReplaceHint'),
    remove: t('transactions.bulkEdit.tagModeRemoveHint'),
  };
  return hints[form.tagMode];
});

const handleConfirmedApply = () => {
  const values: BulkEditFormValues = {};

  if (hasCategory.value) {
    values.categoryId = form.category!.id;
  }
  if (hasTags.value) {
    values.tagIds = form.tagIds;
    values.tagMode = form.tagMode;
  }
  if (hasNote.value) {
    values.note = form.note.trim();
  }
  if (hasPayee.value) {
    values.payeeId = form.payeeId as RecordId;
  }
  if (form.excludeFromStats !== null) {
    values.excludeFromStats = form.excludeFromStats;
  }
  if (transferTarget.value) {
    values.transfer = transferTarget.value;
  }

  emit('apply', values);
  isConfirmDialogOpen.value = false;
};
</script>

<template>
  <ResponsiveDialog v-model:open="isOpen">
    <template #title>
      {{ t('transactions.bulkEdit.dialogTitle', { count: selectedCount }) }}
    </template>

    <template #description>
      {{ t('transactions.bulkEdit.dialogDescription') }}
    </template>

    <form class="mt-4 grid gap-4" @submit.prevent="handleApplyClick">
      <CategorySelectField
        v-model="form.category"
        :label="t('transactions.bulkEdit.categoryLabel')"
        :values="formattedCategories"
        :placeholder="t('transactions.bulkEdit.categoryPlaceholder')"
      />

      <PayeeSelectField
        v-model="form.payeeId"
        :label="t('transactions.bulkEdit.payeeLabel')"
        :placeholder="t('transactions.bulkEdit.payeePlaceholder')"
        @payee-selected="handlePayeeSelected"
      />

      <div class="grid gap-1.5">
        <TagSelectField
          v-model="form.tagIds"
          :label="t('transactions.bulkEdit.tagsLabel')"
          :placeholder="t('transactions.bulkEdit.tagsPlaceholder')"
        >
          <template #label-right>
            <PillTabs
              role="group"
              :aria-label="t('transactions.bulkEdit.tagModeLabel')"
              :model-value="form.tagMode"
              :items="tagModeItems"
              :disabled="!hasTags"
              size="sm"
              @update:model-value="(value) => (form.tagMode = value as TagMode)"
            />
          </template>
        </TagSelectField>

        <p v-if="hasTags" class="text-muted-foreground text-sm">
          {{ tagModeHint }}
        </p>
      </div>

      <div ref="extraFieldsRef" class="contents">
        <TextareaField
          v-if="isNoteShown"
          v-model="form.note"
          :label="t('transactions.bulkEdit.noteLabel')"
          :placeholder="t('transactions.bulkEdit.notePlaceholder')"
        />

        <BulkTransferField v-if="form.transfer" v-model="form.transfer" data-field="transfer" @remove="clearTransfer" />

        <div v-if="hasExcludeFromStats" class="flex items-center gap-3 rounded-md border px-3 py-2">
          <div class="flex min-w-0 flex-1 items-center gap-1.5">
            <span class="text-sm font-medium">{{ t('dialogs.manageTransaction.form.excludeFromStatsLabel') }}</span>
            <HintIcon :content="t('transactions.bulkEdit.excludeFromStatsHint')" />
          </div>
          <Switch
            :model-value="form.excludeFromStats ?? false"
            :aria-label="t('dialogs.manageTransaction.form.excludeFromStatsLabel')"
            @update:model-value="(value: boolean) => (form.excludeFromStats = value)"
          />
          <DesktopOnlyTooltip :content="t('transactions.bulkEdit.excludeFromStatsDontChange')">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              :aria-label="t('transactions.bulkEdit.excludeFromStatsDontChange')"
              @click="clearExcludeFromStats"
            >
              <XIcon class="size-4" />
            </Button>
          </DesktopOnlyTooltip>
        </div>

        <div v-if="!isNoteShown || !hasExcludeFromStats || !form.transfer" class="flex flex-wrap items-center gap-1.5">
          <span class="text-muted-foreground mr-0.5 text-sm">{{
            t('dialogs.manageTransaction.form.addFieldsLabel')
          }}</span>
          <Button
            v-if="!form.transfer"
            type="button"
            variant="outline"
            size="xs"
            class="gap-1.5 rounded-full text-sm"
            data-chip="transfer"
            @click="revealTransfer"
          >
            <ArrowLeftRightIcon class="text-muted-foreground size-3.5" />
            {{ t('transactions.bulkEdit.transferLabel') }}
          </Button>
          <Button
            v-if="!isNoteShown"
            type="button"
            variant="outline"
            size="xs"
            class="gap-1.5 rounded-full text-sm"
            @click="revealNote"
          >
            <AlignLeftIcon class="text-muted-foreground size-3.5" />
            {{ t('transactions.bulkEdit.noteLabel') }}
          </Button>
          <Button
            v-if="!hasExcludeFromStats"
            type="button"
            variant="outline"
            size="xs"
            class="gap-1.5 rounded-full text-sm"
            data-chip="excludeFromStats"
            @click="revealExcludeFromStats"
          >
            <EyeOffIcon class="text-muted-foreground size-3.5" />
            {{ t('dialogs.manageTransaction.form.excludeFromStatsChipLabel') }}
          </Button>
        </div>
      </div>

      <div class="mt-2 flex justify-end">
        <Button type="submit" :disabled="isApplyDisabled">
          {{ isLoading ? t('transactions.bulkEdit.applyingButton') : t('transactions.bulkEdit.applyButton') }}
        </Button>
      </div>
    </form>
  </ResponsiveDialog>

  <!-- Confirmation Dialog -->
  <ResponsiveAlertDialog
    v-model:open="isConfirmDialogOpen"
    :cancel-label="t('transactions.bulkEdit.cancelButton')"
    :confirm-label="t('transactions.bulkEdit.confirmApplyButton')"
    :confirm-disabled="isConfirmDisabled"
    @confirm="handleConfirmedApply"
  >
    <template #title>{{ t('transactions.bulkEdit.confirmTitle') }}</template>
    <template #description>
      <p class="mb-3">
        {{ t('transactions.bulkEdit.confirmDescription', { count: selectedCount }) }}
      </p>
      <ul class="space-y-2 text-left">
        <li v-if="hasCategory" class="flex items-center gap-2">
          <span class="text-muted-foreground">{{ t('transactions.bulkEdit.confirmCategoryLabel') }}:</span>
          <span class="font-medium">{{ form.category?.name }}</span>
        </li>
        <li v-if="hasPayee" class="flex items-center gap-2">
          <span class="text-muted-foreground">{{ t('transactions.bulkEdit.confirmPayeeLabel') }}:</span>
          <span class="font-medium">{{ selectedPayeeName }}</span>
        </li>
        <li v-if="hasTags" class="space-y-1">
          <div class="flex items-center gap-2">
            <span class="text-muted-foreground">{{ t('transactions.bulkEdit.confirmTagsLabel') }}:</span>
            <span class="text-muted-foreground text-sm">({{ tagModeLabel }})</span>
          </div>
          <div class="flex flex-wrap gap-1">
            <span
              v-for="tag in selectedTags"
              :key="tag.id"
              class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-white"
              :style="{ backgroundColor: tag.color }"
            >
              <TagIcon v-if="tag.icon" :name="tag.icon" class="size-3" />
              {{ tag.name }}
            </span>
          </div>
        </li>
        <li v-if="hasNote" class="flex items-start gap-2">
          <span class="text-muted-foreground shrink-0">{{ t('transactions.bulkEdit.confirmNoteLabel') }}:</span>
          <span class="italic">"{{ truncatedNote }}"</span>
        </li>
        <li v-if="transferTarget" class="space-y-1">
          <div class="flex items-center gap-2">
            <span class="text-muted-foreground">{{ t('transactions.bulkEdit.confirmTransferLabel') }}:</span>
            <span class="font-medium">{{ transferTargetName }}</span>
          </div>
          <div v-if="transferSkippedCount > 0" class="text-warning-text flex items-center gap-1.5 text-sm">
            {{ t('transactions.bulkEdit.transferSkipped', { count: transferSkippedCount }, transferSkippedCount) }}
            <HintIcon size="sm" :content="t('transactions.bulkEdit.transferSkippedHint')" />
          </div>
        </li>
        <li v-if="hasExcludeFromStats" class="font-medium">
          {{
            form.excludeFromStats
              ? t('transactions.bulkEdit.confirmExcludeFromStats')
              : t('transactions.bulkEdit.confirmIncludeInStats')
          }}
        </li>
      </ul>
    </template>
  </ResponsiveAlertDialog>
</template>
