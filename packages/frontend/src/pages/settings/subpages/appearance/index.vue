<template>
  <SettingsPage :title="$t('settings.appearance.title')" :description="$t('settings.appearance.description')">
    <SettingsSection>
      <SettingRow
        setting-id="appearance-theme"
        :label="$t('settings.appearance.theme.title')"
        :description="$t('settings.appearance.theme.description')"
      >
        <div class="flex flex-wrap gap-2">
          <Button
            v-for="option in themeOptions"
            :key="option.value"
            :variant="themePreference === option.value ? 'default' : 'outline'"
            size="sm"
            @click="setThemePreference(option.value)"
          >
            <component :is="option.icon" class="size-4" />
            <span>{{ $t(option.labelKey) }}</span>
          </Button>
        </div>
      </SettingRow>

      <SettingRow
        setting-id="appearance-color-theme"
        label-id="appearance-color-theme-label"
        :label="
          colorTheme?.separateDark
            ? $t('settings.appearance.colorTheme.lightTitle')
            : $t('settings.appearance.colorTheme.title')
        "
        :description="$t('settings.appearance.colorTheme.description')"
      >
        <ColorThemeSelect
          :model-value="colorTheme?.light ?? DEFAULT_COLOR_THEME"
          :custom="colorTheme?.custom"
          :mode="colorTheme?.separateDark ? 'light' : currentTheme"
          aria-labelledby="appearance-color-theme-label"
          @update:model-value="(id) => updateColorTheme({ light: id })"
          @edit-custom="openCustomDialog({ slot: 'light' })"
        />
      </SettingRow>

      <SettingRow
        setting-id="appearance-separate-dark-theme"
        label-id="appearance-separate-dark-theme-label"
        :label="$t('settings.appearance.colorTheme.separateDark')"
        :description="$t('settings.appearance.colorTheme.separateDarkDescription')"
      >
        <Switch
          :model-value="!!colorTheme?.separateDark"
          :disabled="isPatching"
          aria-labelledby="appearance-separate-dark-theme-label"
          @update:model-value="
            (v) => updateColorTheme({ separateDark: !!v, dark: colorTheme?.dark ?? colorTheme?.light })
          "
        />
      </SettingRow>

      <SettingRow
        v-if="colorTheme?.separateDark"
        label-id="appearance-dark-theme-label"
        :label="$t('settings.appearance.colorTheme.darkTitle')"
        :description="$t('settings.appearance.colorTheme.darkDescription')"
      >
        <ColorThemeSelect
          :model-value="colorTheme.dark ?? colorTheme.light ?? DEFAULT_COLOR_THEME"
          :custom="colorTheme.custom"
          mode="dark"
          aria-labelledby="appearance-dark-theme-label"
          @update:model-value="(id) => updateColorTheme({ dark: id })"
          @edit-custom="openCustomDialog({ slot: 'dark' })"
        />
      </SettingRow>
    </SettingsSection>

    <CustomThemeDialog v-model:open="isCustomDialogOpen" :initial="colorTheme?.custom" @save="saveCustomTheme" />

    <SettingsSection
      setting-id="sidebar-sections"
      :title="$t('settings.appearance.sidebar.title')"
      :description="$t('settings.appearance.sidebar.description')"
    >
      <SettingRow :label="$t('sidebar.accountsView.bankAccounts')">
        <ResponsiveTooltip :content="$t('settings.appearance.sidebar.alwaysVisibleTooltip')">
          <span class="text-muted-foreground flex cursor-help items-center gap-2">
            <InfoIcon class="size-4" />
            <Switch :model-value="true" disabled />
          </span>
        </ResponsiveTooltip>
      </SettingRow>

      <SettingRow
        v-for="section in TOGGLEABLE_SIDEBAR_SECTIONS"
        :key="section.key"
        :setting-id="`sidebar-section-${section.key}`"
        :label="$t(section.labelKey)"
      >
        <Switch
          :model-value="sidebarSections[section.key]"
          :disabled="isUpdating"
          @update:model-value="(v) => toggleSection(section.key, !!v)"
        />
      </SettingRow>
    </SettingsSection>

    <SettingsSection
      setting-id="sidebar-navigation"
      :title="$t('settings.appearance.sidebarNav.title')"
      :description="$t('settings.appearance.sidebarNav.description')"
    >
      <SettingRow
        v-for="item in TOGGLEABLE_ACCOUNTS_NAV_CHILDREN"
        :key="item.settingKey"
        :setting-id="`sidebar-nav-${item.settingKey}`"
        :label="$t(item.labelKey)"
      >
        <Switch
          :model-value="userSettings?.sidebarNav?.[item.settingKey] !== false"
          :disabled="isPatching"
          @update:model-value="(v) => patch({ sidebarNav: { [item.settingKey]: !!v } })"
        />
      </SettingRow>
    </SettingsSection>

    <SettingsSection
      :title="$t('settings.appearance.currency.title')"
      :description="$t('settings.appearance.currency.description')"
    >
      <SettingRow setting-id="narrow-currency-symbol" :label="$t('settings.appearance.currency.narrowSymbol')">
        <Switch
          :model-value="userSettings?.currencyDisplay === 'narrowSymbol'"
          :disabled="isPatching"
          @update:model-value="(v) => patch({ currencyDisplay: v ? 'narrowSymbol' : 'symbol' })"
        />
      </SettingRow>
    </SettingsSection>

    <SettingsSection
      :title="$t('settings.appearance.transactions.title')"
      :description="$t('settings.appearance.transactions.description')"
    >
      <SettingRow setting-id="payee-logos" :label="$t('settings.appearance.transactions.payeeLogos')">
        <Switch
          :model-value="isPayeeLogosEnabled({ settings: userSettings })"
          :disabled="isPatching"
          @update:model-value="(v) => patch({ showPayeeLogos: !!v })"
        />
      </SettingRow>
    </SettingsSection>

    <SettingsSection
      v-if="isSupportButtonAvailable"
      :title="$t('settings.appearance.header.title')"
      :description="$t('settings.appearance.header.description')"
    >
      <SettingRow setting-id="support-button" :label="$t('settings.appearance.header.supportButton')">
        <Switch
          :model-value="isSupportButtonVisible"
          :disabled="isSupportButtonUpdating"
          @update:model-value="(v) => setSupportButtonVisible(!!v)"
        />
      </SettingRow>
    </SettingsSection>

    <SettingsSection :title="$t('settings.general.sections.other')">
      <QuickStartRow />
    </SettingsSection>
  </SettingsPage>
</template>

<script setup lang="ts">
import {
  ThemePreference,
  applyColorTheme,
  currentTheme,
  setThemePreference,
  themePreference,
} from '@/common/utils/color-theme';
import { parseColorThemeSettings } from '@/common/utils/theme-palette';
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import Button from '@/components/lib/ui/button/Button.vue';
import { Switch } from '@/components/lib/ui/switch';
import { TOGGLEABLE_ACCOUNTS_NAV_CHILDREN } from '@/components/sidebar/nav-items';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { isPayeeLogosEnabled } from '@/composable/use-payee-logos';
import { TOGGLEABLE_SIDEBAR_SECTIONS, useSidebarSections } from '@/composable/use-sidebar-sections';
import { useSupportButton } from '@/composable/use-support-button';
import SettingRow from '@/pages/settings/components/setting-row.vue';
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import { type ColorThemeSettings, type CustomColorTheme, DEFAULT_COLOR_THEME } from '@bt/shared/types';
import { InfoIcon, MonitorIcon, MoonStarIcon, SunIcon } from '@lucide/vue';
import { type Component, computed, ref } from 'vue';

import ColorThemeSelect from './color-theme-select.vue';
import CustomThemeDialog from './custom-theme-dialog.vue';
import QuickStartRow from './quick-start-row.vue';

const { sidebarSections, toggleSection, isUpdating } = useSidebarSections();
const {
  isSupportButtonAvailable,
  isSupportButtonVisible,
  setSupportButtonVisible,
  isUpdating: isSupportButtonUpdating,
} = useSupportButton();
const { data: userSettings, patch, isPatching } = useUserSettings();

const colorTheme = computed(() => parseColorThemeSettings({ value: userSettings.value?.colorTheme }));

// Applied before the save lands, and rolled back if it fails.
const updateColorTheme = (change: ColorThemeSettings) => {
  const previous = colorTheme.value;
  applyColorTheme({ settings: { ...previous, ...change } });
  patch({ colorTheme: change }, { onError: () => applyColorTheme({ settings: previous }) });
};

const isCustomDialogOpen = ref(false);
const customDialogSlot = ref<'light' | 'dark'>('light');
const openCustomDialog = ({ slot }: { slot: 'light' | 'dark' }) => {
  customDialogSlot.value = slot;
  isCustomDialogOpen.value = true;
};
const saveCustomTheme = (custom: CustomColorTheme) => updateColorTheme({ custom, [customDialogSlot.value]: 'custom' });

interface ThemeOption {
  value: ThemePreference;
  labelKey: string;
  icon: Component;
}

const themeOptions: ThemeOption[] = [
  { value: ThemePreference.light, labelKey: 'themeSelector.light', icon: SunIcon },
  { value: ThemePreference.dark, labelKey: 'themeSelector.dark', icon: MoonStarIcon },
  { value: ThemePreference.system, labelKey: 'themeSelector.system', icon: MonitorIcon },
];
</script>
