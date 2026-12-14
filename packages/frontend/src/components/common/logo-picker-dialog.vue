<script setup lang="ts">
import type { LogoSelection, LogoTab } from '@/components/common/logo-selection';
import LogoPickerPanel from '@/components/common/logo-picker-panel.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';

withDefaults(
  defineProps<{
    selection: LogoSelection | null;
    nameForSearch: string;
    title: string;
    description: string;
    resetLabel: string;
    canReset?: boolean;
    isApplying?: boolean;
    isResetting?: boolean;
    tabs?: LogoTab[];
  }>(),
  { canReset: true, tabs: undefined },
);

const emit = defineEmits<{
  (e: 'select', value: LogoSelection): void;
  (e: 'reset'): void;
}>();

const isOpen = defineModel<boolean>('open', { required: true });
</script>

<template>
  <ResponsiveDialog
    v-model:open="isOpen"
    sr-only-header
    no-internal-scroll
    dialog-content-class="max-w-xl gap-0 overflow-hidden p-0"
    drawer-content-class="px-0 pb-[env(safe-area-inset-bottom)]"
  >
    <template #title>{{ title }}</template>
    <template #description>{{ description }}</template>

    <LogoPickerPanel
      :selection="selection"
      :name-for-search="nameForSearch"
      :title="title"
      :reset-label="resetLabel"
      :can-reset="canReset"
      :is-applying="isApplying"
      :is-resetting="isResetting"
      :tabs="tabs"
      @select="emit('select', $event)"
      @reset="emit('reset')"
      @cancel="isOpen = false"
    />
  </ResponsiveDialog>
</template>
