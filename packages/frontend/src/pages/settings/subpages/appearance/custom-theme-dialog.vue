<script setup lang="ts">
import { currentTheme } from '@/common/utils/color-theme';
import { CUSTOM_ACCENT_SWATCHES, type ThemeMode } from '@/common/utils/theme-palette';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import Button from '@/components/lib/ui/button/Button.vue';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import {
  COLOR_THEME_BACKGROUNDS,
  COLOR_THEME_STRENGTHS,
  type ColorThemeBackground,
  type ColorThemeStrength,
  type CustomColorTheme,
} from '@bt/shared/types';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import AccentSwatches from './accent-swatches.vue';
import ThemePreview from './theme-preview.vue';

const props = defineProps<{ initial: CustomColorTheme | undefined }>();
const emit = defineEmits<{ save: [theme: CustomColorTheme] }>();
const open = defineModel<boolean>('open', { required: true });

const { t } = useI18n();

const DEFAULT_CUSTOM: CustomColorTheme = {
  accent: CUSTOM_ACCENT_SWATCHES[0]!.light,
  darkAccent: null,
  background: 'plain',
  strength: 'subtle',
};
const LIGHT_SWATCHES = CUSTOM_ACCENT_SWATCHES.map((swatch) => swatch.light);
const DARK_SWATCHES = CUSTOM_ACCENT_SWATCHES.map((swatch) => swatch.dark);

const draft = ref<CustomColorTheme>({ ...DEFAULT_CUSTOM });
const darkAccentMode = ref<'auto' | 'choose'>('auto');
const previewMode = ref<ThemeMode>('light');

watch(open, (isOpen) => {
  if (!isOpen) return;
  draft.value = { ...(props.initial ?? DEFAULT_CUSTOM) };
  darkAccentMode.value = draft.value.darkAccent ? 'choose' : 'auto';
  previewMode.value = currentTheme.value;
});

const darkAccentPick = computed({
  get: () => draft.value.darkAccent ?? DARK_SWATCHES[LIGHT_SWATCHES.indexOf(draft.value.accent)] ?? DARK_SWATCHES[0]!,
  set: (value: string) => (draft.value.darkAccent = value),
});

const savedTheme = computed<CustomColorTheme>(() => ({
  ...draft.value,
  darkAccent: darkAccentMode.value === 'choose' ? darkAccentPick.value : null,
}));

const onDarkAccentModeChange = (value: string) => {
  darkAccentMode.value = value as 'auto' | 'choose';
  if (value === 'choose') previewMode.value = 'dark';
};

const modeTabs = computed(() => [
  { value: 'light', label: t('themeSelector.light') },
  { value: 'dark', label: t('themeSelector.dark') },
]);
const backgroundTabs = computed(() =>
  COLOR_THEME_BACKGROUNDS.map((value) => ({
    value,
    label: t(`settings.appearance.colorTheme.dialog.backgrounds.${value}`),
  })),
);
const strengthTabs = computed(() =>
  COLOR_THEME_STRENGTHS.map((value) => ({
    value,
    label: t(`settings.appearance.colorTheme.dialog.strengths.${value}`),
  })),
);
const darkAccentTabs = computed(() => [
  { value: 'auto', label: t('settings.appearance.colorTheme.dialog.darkAccentAuto') },
  { value: 'choose', label: t('settings.appearance.colorTheme.dialog.darkAccentChoose') },
]);

const save = () => {
  emit('save', savedTheme.value);
  open.value = false;
};
</script>

<template>
  <ResponsiveDialog v-model:open="open" dialog-content-class="max-w-xl">
    <template #title>{{ $t('settings.appearance.colorTheme.dialog.title') }}</template>
    <template #description>{{ $t('settings.appearance.colorTheme.dialog.description') }}</template>

    <div class="flex flex-col gap-5">
      <section class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-3">
          <h3 class="text-sm font-semibold">{{ $t('settings.appearance.colorTheme.dialog.preview') }}</h3>
          <PillTabs
            :items="modeTabs"
            :model-value="previewMode"
            size="sm"
            @update:model-value="(value) => (previewMode = value as ThemeMode)"
          />
        </div>
        <ThemePreview :theme="savedTheme" :mode="previewMode" />
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="text-sm font-semibold">{{ $t('settings.appearance.colorTheme.dialog.accent') }}</h3>
        <AccentSwatches
          v-model="draft.accent"
          :swatches="LIGHT_SWATCHES"
          :label="$t('settings.appearance.colorTheme.dialog.accent')"
        />
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="text-sm font-semibold">{{ $t('settings.appearance.colorTheme.dialog.background') }}</h3>
        <PillTabs
          full-width
          :items="backgroundTabs"
          :model-value="draft.background"
          @update:model-value="(value) => (draft.background = value as ColorThemeBackground)"
        />
        <template v-if="draft.background !== 'plain'">
          <h4 class="text-muted-foreground mt-1 text-sm">
            {{ $t('settings.appearance.colorTheme.dialog.strength') }}
          </h4>
          <PillTabs
            full-width
            :items="strengthTabs"
            :model-value="draft.strength"
            @update:model-value="(value) => (draft.strength = value as ColorThemeStrength)"
          />
        </template>
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="text-sm font-semibold">{{ $t('settings.appearance.colorTheme.dialog.darkAccent') }}</h3>
        <PillTabs
          full-width
          :items="darkAccentTabs"
          :model-value="darkAccentMode"
          @update:model-value="onDarkAccentModeChange"
        />
        <AccentSwatches
          v-if="darkAccentMode === 'choose'"
          v-model="darkAccentPick"
          class="mt-1"
          :swatches="DARK_SWATCHES"
          :label="$t('settings.appearance.colorTheme.dialog.darkAccent')"
        />
      </section>
    </div>

    <template #footer="{ close }">
      <Button variant="outline" @click="close">{{ $t('common.actions.cancel') }}</Button>
      <Button @click="save">{{ $t('settings.appearance.colorTheme.dialog.save') }}</Button>
    </template>
  </ResponsiveDialog>
</template>
