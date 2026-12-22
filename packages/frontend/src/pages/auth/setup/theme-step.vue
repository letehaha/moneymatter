<script setup lang="ts">
import { ThemePreference, currentTheme, setThemePreference, themePreference } from '@/common/utils/color-theme';
import { THEME_PRESETS, themeSwatch } from '@/common/utils/theme-palette';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { COLOR_THEME_PRESETS, type ColorThemePreset } from '@bt/shared/types';
import { MonitorIcon, MoonStarIcon, SunIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import ChoiceTile from '../components/choice-tile.vue';

const selected = defineModel<ColorThemePreset>({ required: true });

const { t } = useI18n();

const modeTabs = computed(() => [
  { value: ThemePreference.light, label: t('themeSelector.light'), icon: SunIcon },
  { value: ThemePreference.dark, label: t('themeSelector.dark'), icon: MoonStarIcon },
  { value: ThemePreference.system, label: t('themeSelector.system'), icon: MonitorIcon },
]);

const swatch = ({ id }: { id: ColorThemePreset }) =>
  themeSwatch({ theme: THEME_PRESETS[id], mode: currentTheme.value });

const select = ({ index }: { index: number }) => {
  const id = COLOR_THEME_PRESETS[index];
  if (id) selected.value = id;
};

defineExpose({ select });
</script>

<template>
  <div class="flex flex-col gap-5">
    <PillTabs
      full-width
      :items="modeTabs"
      :model-value="themePreference"
      :aria-label="$t('auth.welcome.theme.modeLabel')"
      @update:model-value="(value) => setThemePreference(value as ThemePreference)"
    />

    <div class="@container/themes">
      <div role="radiogroup" aria-labelledby="onboarding-step-title" class="grid gap-2 @md/themes:grid-cols-2">
        <ChoiceTile
          v-for="(id, index) in COLOR_THEME_PRESETS"
          :key="id"
          :label="$t(`settings.appearance.colorTheme.names.${id}`)"
          kind="radio"
          :shortcut="index + 1"
          :selected="selected === id"
          @click="selected = id"
        >
          <template #icon>
            <span class="size-6 rounded-full" :style="{ backgroundColor: swatch({ id }) }" />
          </template>
        </ChoiceTile>
      </div>
    </div>

    <p class="text-muted-foreground text-sm">{{ $t('auth.welcome.theme.tip') }}</p>
  </div>
</template>
