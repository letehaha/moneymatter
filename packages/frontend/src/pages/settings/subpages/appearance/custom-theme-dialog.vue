<script setup lang="ts">
import { currentTheme } from '@/common/utils/color-theme';
import { CUSTOM_ACCENT_SWATCHES, type ThemeMode } from '@/common/utils/theme-palette';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import Button from '@/components/lib/ui/button/Button.vue';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { Switch } from '@/components/lib/ui/switch';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { cn } from '@/lib/utils';
import {
  COLOR_THEME_BACKGROUNDS,
  COLOR_THEME_STRENGTHS,
  type ColorThemeBackground,
  type ColorThemeStrength,
  type CustomColorTheme,
} from '@bt/shared/types';
import { MoonStarIcon, SunIcon } from '@lucide/vue';
import { computed, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import AccentSwatches from './accent-swatches.vue';
import ThemePreview from './theme-preview.vue';

const props = defineProps<{ initial: CustomColorTheme | undefined }>();
const emit = defineEmits<{ save: [theme: CustomColorTheme] }>();
const open = defineModel<boolean>('open', { required: true });

const { t } = useI18n();
const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);
const separateDarkAccentId = useId();

const DEFAULT_CUSTOM: CustomColorTheme = {
  accent: CUSTOM_ACCENT_SWATCHES[0]!.light,
  darkAccent: null,
  background: 'plain',
  strength: 'subtle',
};
const LIGHT_SWATCHES = CUSTOM_ACCENT_SWATCHES.map((swatch) => swatch.light);
const DARK_SWATCHES = CUSTOM_ACCENT_SWATCHES.map((swatch) => swatch.dark);

const draft = ref<CustomColorTheme>({ ...DEFAULT_CUSTOM });
const separateDarkAccent = ref(false);
const previewMode = ref<ThemeMode>('light');

watch(open, (isOpen) => {
  if (!isOpen) return;
  draft.value = { ...(props.initial ?? DEFAULT_CUSTOM) };
  separateDarkAccent.value = !!draft.value.darkAccent;
  previewMode.value = currentTheme.value;
});

const darkAccentPick = computed({
  get: () => draft.value.darkAccent ?? DARK_SWATCHES[LIGHT_SWATCHES.indexOf(draft.value.accent)] ?? DARK_SWATCHES[0]!,
  set: (value: string) => (draft.value.darkAccent = value),
});

const savedTheme = computed<CustomColorTheme>(() => ({
  ...draft.value,
  darkAccent: separateDarkAccent.value ? darkAccentPick.value : null,
}));

const onSeparateDarkAccentChange = (value: boolean) => {
  separateDarkAccent.value = value;
  if (value) previewMode.value = 'dark';
};

const PREVIEW_MODES: ThemeMode[] = ['light', 'dark'];

const modeTabs = computed(() =>
  [
    { value: 'light', label: t('themeSelector.light'), icon: SunIcon },
    { value: 'dark', label: t('themeSelector.dark'), icon: MoonStarIcon },
  ].map((tab) => ({ ...tab, ariaLabel: tab.label, labelClass: 'sr-only', iconClass: 'mr-0' })),
);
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

const rowClass = computed(() =>
  cn('flex border-t py-3', isMobile.value ? 'flex-col gap-2' : 'items-center justify-between gap-4'),
);

const save = () => {
  emit('save', savedTheme.value);
  open.value = false;
};
</script>

<template>
  <ResponsiveDialog v-model:open="open" dialog-content-class="max-w-2xl">
    <template #title>{{ $t('settings.appearance.colorTheme.dialog.title') }}</template>
    <template #description>{{ $t('settings.appearance.colorTheme.dialog.description') }}</template>

    <!-- pb-1 keeps the selected swatch ring from being clipped by the scroll area. -->
    <div class="flex flex-col gap-4 pb-1">
      <!-- Negative margins + padding extend the sticky background over the gap below and the swatch-ring overhang.
           On short screens (landscape phones) the preview would fill the whole scroll area, so it stops sticking. -->
      <div v-if="isMobile" class="bg-dialog sticky top-0 z-10 -mx-1 -mb-4 px-1 pb-4 [@media(max-height:500px)]:static">
        <ThemePreview :theme="savedTheme" :mode="previewMode">
          <template #actions>
            <PillTabs
              class="shrink-0"
              :items="modeTabs"
              :model-value="previewMode"
              size="sm"
              @update:model-value="(value) => (previewMode = value as ThemeMode)"
            />
          </template>
        </ThemePreview>
      </div>
      <div v-else class="grid grid-cols-2 gap-2">
        <ThemePreview v-for="mode in PREVIEW_MODES" :key="mode" :theme="savedTheme" :mode="mode">
          <template #actions>
            <span class="text-muted-foreground text-xs font-medium">{{ $t(`themeSelector.${mode}`) }}</span>
          </template>
        </ThemePreview>
      </div>

      <div>
        <section :class="rowClass">
          <h3 class="text-sm font-semibold">{{ $t('settings.appearance.colorTheme.dialog.accent') }}</h3>
          <AccentSwatches
            v-model="draft.accent"
            :single-row="isMobile"
            :swatches="LIGHT_SWATCHES"
            :label="$t('settings.appearance.colorTheme.dialog.accent')"
          />
        </section>

        <section :class="rowClass">
          <h3 class="text-sm font-semibold">{{ $t('settings.appearance.colorTheme.dialog.background') }}</h3>
          <PillTabs
            :full-width="isMobile"
            size="sm"
            :items="backgroundTabs"
            :model-value="draft.background"
            @update:model-value="(value) => (draft.background = value as ColorThemeBackground)"
          />
        </section>

        <section v-if="draft.background !== 'plain'" :class="rowClass">
          <h3 class="text-muted-foreground text-sm">{{ $t('settings.appearance.colorTheme.dialog.strength') }}</h3>
          <PillTabs
            :full-width="isMobile"
            size="sm"
            :items="strengthTabs"
            :model-value="draft.strength"
            @update:model-value="(value) => (draft.strength = value as ColorThemeStrength)"
          />
        </section>

        <section class="flex flex-col gap-3 border-t pt-3">
          <div class="flex items-center justify-between gap-4">
            <div class="flex flex-col gap-0.5">
              <label :for="separateDarkAccentId" class="text-sm font-semibold">
                {{ $t('settings.appearance.colorTheme.dialog.separateDarkAccent') }}
              </label>
              <span :id="`${separateDarkAccentId}-hint`" class="text-muted-foreground text-xs">
                {{ $t('settings.appearance.colorTheme.dialog.separateDarkAccentHint') }}
              </span>
            </div>
            <Switch
              :id="separateDarkAccentId"
              :aria-describedby="`${separateDarkAccentId}-hint`"
              :model-value="separateDarkAccent"
              @update:model-value="onSeparateDarkAccentChange"
            />
          </div>
          <AccentSwatches
            v-if="separateDarkAccent"
            v-model="darkAccentPick"
            :single-row="isMobile"
            :class="!isMobile && 'self-end'"
            :swatches="DARK_SWATCHES"
            :label="$t('settings.appearance.colorTheme.dialog.darkAccent')"
          />
        </section>
      </div>
    </div>

    <template #footer="{ close }">
      <div :class="cn('gap-2', isMobile ? 'grid grid-cols-2' : 'flex')">
        <Button variant="outline" @click="close">{{ $t('common.actions.cancel') }}</Button>
        <Button @click="save">{{ $t('settings.appearance.colorTheme.dialog.save') }}</Button>
      </div>
    </template>
  </ResponsiveDialog>
</template>
