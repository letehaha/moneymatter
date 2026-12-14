<script setup lang="ts">
import BrandLogo from '@/components/common/brand-logo.vue';
import { type LogoSelection, type LogoTab, toLogoDisplayProps } from '@/components/common/logo-selection';
import LogoPickerDialog from '@/components/common/logo-picker-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { ChevronDownIcon, XIcon } from '@lucide/vue';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{
  /** Chosen logo. null = let the backend auto-resolve from the name. */
  modelValue: LogoSelection | null;
  /** Entity name – drives the monogram preview and seeds the search query. */
  nameForSearch: string;
  disabled?: boolean;
  tabs?: LogoTab[];
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: LogoSelection | null): void;
}>();

const { t } = useI18n({ useScope: 'global' });

const isOpen = ref(false);

const logoDisplay = computed(() => toLogoDisplayProps({ selection: props.modelValue }));

const triggerLabel = computed(() => {
  const selection = props.modelValue;
  if (!selection) return t('common.logo.autoLabel');
  if (selection.kind === 'brand') return selection.domain;
  if (selection.kind === 'monogram') return t('common.logo.lettersSelectedLabel', { letters: selection.initials });
  return selection.kind === 'icon' ? t('common.logo.tabs.icon') : t('common.logo.tabs.custom');
});

function handleSelect(selection: LogoSelection) {
  emit('update:modelValue', selection);
  isOpen.value = false;
}

function clearSelection() {
  emit('update:modelValue', null);
  isOpen.value = false;
}
</script>

<template>
  <div class="w-full">
    <Button
      variant="field"
      :disabled="disabled"
      class="w-full justify-start px-3"
      data-test="logo-field"
      @click="isOpen = true"
    >
      <BrandLogo v-bind="logoDisplay" :name="nameForSearch" class="size-6" />
      <span class="min-w-0 flex-1 truncate text-left" :class="modelValue ? 'text-foreground' : 'text-muted-foreground'">
        {{ triggerLabel }}
      </span>
      <Button
        v-if="modelValue && !disabled"
        as="span"
        variant="ghost"
        size="icon-sm"
        class="text-muted-foreground hover:text-foreground shrink-0"
        :aria-label="t('common.actions.clear')"
        @click.stop="clearSelection"
      >
        <XIcon class="size-4" />
      </Button>
      <ChevronDownIcon class="text-muted-foreground size-4 shrink-0 opacity-70" />
    </Button>

    <LogoPickerDialog
      v-model:open="isOpen"
      :selection="modelValue"
      :name-for-search="nameForSearch"
      :title="t('common.logo.dialogTitle')"
      :description="t('common.logo.domainHint')"
      :reset-label="t('common.logo.resetToAuto')"
      :can-reset="Boolean(modelValue)"
      :tabs="tabs"
      @select="handleSelect"
      @reset="clearSelection"
    />
  </div>
</template>
