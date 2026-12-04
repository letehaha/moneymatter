<script setup lang="ts">
import { type LogoSelection, type LogoTab, toLogoPayload, toLogoSelection } from '@/components/common/logo-selection';
import LogoPickerDialog from '@/components/common/logo-picker-dialog.vue';
import { useNotificationCenter } from '@/components/notification-center';
import { extractApiErrorMessage, isApiErrorWithCode, isNotFoundError } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { API_ERROR_CODES, type EntityLogoWritePayload } from '@bt/shared/types';
import { computed, ref } from 'vue';

const props = defineProps<{
  open: boolean;
  nameForSearch: string;
  currentDomain: string | null;
  currentInitials?: string | null;
  currentColor?: string | null;
  currentIcon?: string | null;
  currentImageId?: string | null;
  title: string;
  description: string;
  resetLabel: string;
  savedMessage: string;
  resetMessage: string;
  errorMessage: string;
  /** Names the owning feature in Sentry reports. */
  flow: string;
  save: (params: { payload: EntityLogoWritePayload }) => Promise<unknown>;
  reset: () => Promise<unknown>;
  tabs?: LogoTab[];
}>();

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void;
}>();

const { addSuccessNotification, addErrorNotification } = useNotificationCenter();

const isOpen = computed({
  get: () => props.open,
  set: (v) => emit('update:open', v),
});

const isSaving = ref(false);
const isResetting = ref(false);

const currentSelection = computed(() =>
  toLogoSelection({
    logoDomain: props.currentDomain,
    logoInitials: props.currentInitials,
    logoColor: props.currentColor,
    logoIcon: props.currentIcon,
    logoImageId: props.currentImageId,
  }),
);

function handleMutationError({ error, operation }: { error: unknown; operation: 'save' | 'reset' }) {
  // The API client logs the user out and announces the expired session itself.
  if (isApiErrorWithCode(error, API_ERROR_CODES.unauthorized)) return;
  // A rejected logo payload names the rule that was broken (mutual exclusion,
  // initials length, color format), so the server message is the advice to show.
  if (isApiErrorWithCode(error, API_ERROR_CODES.validationError)) {
    addErrorNotification(extractApiErrorMessage(error) || props.errorMessage);
    return;
  }
  // The entity was deleted or merged elsewhere after this dialog opened.
  if (isNotFoundError(error)) {
    addErrorNotification(extractApiErrorMessage(error) || props.errorMessage);
    return;
  }
  captureException({ error, context: { flow: props.flow, operation } });
  addErrorNotification(props.errorMessage);
}

async function handleSelect(selection: LogoSelection) {
  isSaving.value = true;
  try {
    await props.save({ payload: toLogoPayload({ selection }) });
    addSuccessNotification(props.savedMessage);
    isOpen.value = false;
  } catch (error) {
    handleMutationError({ error, operation: 'save' });
  } finally {
    isSaving.value = false;
  }
}

async function handleReset() {
  isResetting.value = true;
  try {
    await props.reset();
    addSuccessNotification(props.resetMessage);
    isOpen.value = false;
  } catch (error) {
    handleMutationError({ error, operation: 'reset' });
  } finally {
    isResetting.value = false;
  }
}
</script>

<template>
  <LogoPickerDialog
    v-model:open="isOpen"
    :selection="currentSelection"
    :name-for-search="nameForSearch"
    :title="title"
    :description="description"
    :reset-label="resetLabel"
    :is-applying="isSaving"
    :is-resetting="isResetting"
    :tabs="tabs"
    @select="handleSelect"
    @reset="handleReset"
  />
</template>
