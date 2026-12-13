import type { DashboardWidgetConfig } from '@/api/user-settings';
import { createTestingPinia } from '@pinia/testing';
import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, provide, ref } from 'vue';
import { createI18n } from 'vue-i18n';

import LatestRecordsSettingsPopover from './latest-records-settings-popover.vue';

vi.mock('@/composable/data-queries/user-settings', () => ({
  useUserSettings: () => ({ data: ref({}), isUpdating: ref(false) }),
}));

const mountPopover = async ({ config }: { config?: Record<string, unknown> } = {}) => {
  const widgetConfigRef = ref<DashboardWidgetConfig>({
    widgetId: 'latest-records',
    id: 'latest-records',
    colSpan: 1,
    config,
  });
  const saveWidgetConfig = vi.fn().mockResolvedValue(undefined);
  const i18n = createI18n({
    legacy: false,
    locale: 'en',
    missingWarn: false,
    fallbackWarn: false,
    messages: {
      en: {
        common: { actions: { settings: 'Settings', back: 'Back' } },
        dialogs: {
          categoryExclusions: {
            menuItem: 'Exclude categories',
            countExcluded: '1 category excluded | {count} categories excluded',
          },
        },
        widgets: {
          latestRecords: {
            settings: {
              excludeTitle: 'Exclude transactions',
              excludeCategoriesDescription: "Hidden from this widget's list",
              nothingExcluded: 'Nothing excluded',
              tagsStyleTitle: 'Tags',
              tagsStyleNames: 'Names',
              tagsStyleBars: 'Bars',
              showAccountTitle: 'Account',
              showAccountDescription: 'Show the account logo on each transaction',
              balanceAdjustmentsTitle: 'Balance adjustments',
              plannedTitle: 'Planned transactions',
              scheduledTitle: 'Scheduled payments',
              excludeTransfersDescription: 'Hide transfers',
              excludeOutOfWalletDescription: 'Hide out-of-wallet',
              excludeBalanceAdjustmentsDescription: 'Hide balance adjustments',
              excludePlannedDescription: 'Hide planned',
              excludeScheduledDescription: 'Hide scheduled',
            },
          },
        },
        transactions: {
          filters: {
            transferNature: {
              commonTransfer: 'Transfers',
              outOfWallet: 'Out of wallet',
            },
          },
        },
      },
    },
  });

  const WidgetSettingsPopoverStub = defineComponent({
    name: 'WidgetSettingsPopover',
    props: { open: Boolean, testId: String },
    emits: ['update:open'],
    template: '<div data-testid="popover-stub" :data-open="String(open)"><slot /></div>',
  });

  const SlidingPanelsStub = defineComponent({
    name: 'SlidingPanels',
    props: { modelValue: String, panels: Array },
    template: '<div><slot name="main" /><slot name="exclusions" /></div>',
  });

  const ExcludeCategoriesDialogStub = defineComponent({
    name: 'ExcludeCategoriesDialog',
    props: { open: Boolean, excludedCategoryIds: Array, description: String },
    emits: ['update:open', 'save'],
    template:
      '<div data-testid="ec-dialog-stub" :data-open="String(open)" :data-description="description" :data-count="excludedCategoryIds?.length ?? 0" />',
  });

  const Host = defineComponent({
    setup() {
      provide('dashboard-widget-config', widgetConfigRef);
      provide('dashboard-save-widget-config', saveWidgetConfig);
      return () => h(LatestRecordsSettingsPopover);
    },
  });

  const wrapper = mount(Host, {
    global: {
      plugins: [createTestingPinia({ createSpy: vi.fn }), i18n],
      stubs: {
        WidgetSettingsPopover: WidgetSettingsPopoverStub,
        SlidingPanels: SlidingPanelsStub,
        ExcludeCategoriesDialog: ExcludeCategoriesDialogStub,
        PillTabs: true,
        Switch: true,
        Button: true,
      },
    },
  });

  await flushPromises();
  return { wrapper, saveWidgetConfig, ExcludeCategoriesDialogStub };
};

describe('LatestRecordsSettingsPopover category exclusions', () => {
  it('shows the excluded count summary and opens ExcludeCategoriesDialog on click', async () => {
    const { wrapper, saveWidgetConfig, ExcludeCategoriesDialogStub } = await mountPopover({
      config: { excludedCategoryIds: ['cat-1', 'cat-2'] },
    });

    const btn = wrapper.get('[data-testid="lr-exclude-categories-btn"]');
    expect(btn.text()).toContain('Exclude categories');
    expect(btn.text()).toContain('2 categories excluded');

    await btn.trigger('click');

    const dialog = wrapper.getComponent(ExcludeCategoriesDialogStub);
    expect(dialog.props('open')).toBe(true);
    expect(dialog.props('excludedCategoryIds')).toEqual(['cat-1', 'cat-2']);
    expect(dialog.props('description')).toBe("Hidden from this widget's list");
    expect(wrapper.get('[data-testid="popover-stub"]').attributes('data-open')).toBe('false');

    dialog.vm.$emit('save', { categoryIds: ['cat-3'] });
    await flushPromises();

    expect(saveWidgetConfig).toHaveBeenCalledWith({
      id: 'latest-records',
      config: { excludedCategoryIds: ['cat-3'] },
    });
  });

  it('shows Nothing excluded when no categories are excluded', async () => {
    const { wrapper } = await mountPopover();

    const btn = wrapper.get('[data-testid="lr-exclude-categories-btn"]');
    expect(btn.text()).toContain('Nothing excluded');
  });
});
