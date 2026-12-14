import { flushPromises, mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';

import NotificationsSettingsPage from './index.vue';

const { mockPrepare, webPush } = await vi.hoisted(async () => {
  const { ref } = await import('vue');

  return { mockPrepare: vi.fn(), webPush: { config: ref<{ enabled: boolean } | undefined>(undefined) } };
});

vi.mock('@/composable/use-web-push', () => ({
  useWebPush: () => ({ config: webPush.config, prepare: mockPrepare }),
}));

const i18n = createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } });

const mountPage = () =>
  mount(NotificationsSettingsPage, {
    global: {
      plugins: [i18n],
      stubs: {
        NotificationChannelRows: { template: '<div data-testid="channel-rows" />' },
        UnrealizedLossAlertRows: { template: '<div />' },
        ThisDeviceCard: { template: '<div data-testid="this-device" />' },
        PushDevicesCard: { template: '<div data-testid="devices" />' },
      },
    },
  });

describe('notifications settings page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrepare.mockResolvedValue(undefined);
    webPush.config.value = undefined;
  });

  it('adds the browser area and prepares the worker once the instance reports Web Push enabled', async () => {
    const wrapper = mountPage();

    expect(wrapper.findAll('[data-testid="channel-rows"]').length).toBeGreaterThan(0);
    expect(wrapper.find('[data-testid="this-device"]').exists()).toBe(false);
    expect(mockPrepare).not.toHaveBeenCalled();

    webPush.config.value = { enabled: true };
    await flushPromises();

    expect(wrapper.find('[data-testid="this-device"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="devices"]').exists()).toBe(true);
    expect(mockPrepare).toHaveBeenCalledTimes(1);
  });

  it('shows only the category settings when the instance has no Web Push', async () => {
    webPush.config.value = { enabled: false };
    const wrapper = mountPage();
    await flushPromises();

    expect(wrapper.findAll('[data-testid="channel-rows"]').length).toBeGreaterThan(0);
    expect(wrapper.find('[data-testid="this-device"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="devices"]').exists()).toBe(false);
    expect(mockPrepare).not.toHaveBeenCalled();
  });
});
