import { flushPromises, mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';

import NotificationsSettingsPage from './index.vue';

const { mockPrepare, webPush } = await vi.hoisted(async () => {
  const { ref } = await import('vue');

  return {
    mockPrepare: vi.fn(),
    webPush: {
      config: ref<{ enabled: boolean } | undefined>(undefined),
      devices: ref<unknown[] | undefined>(undefined),
    },
  };
});

vi.mock('@/composable/data-queries/web-push', () => ({ usePushDevices: () => ({ devices: webPush.devices }) }));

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
    webPush.devices.value = undefined;
  });

  it('prepares the worker on mount and adds the browser area once the instance reports Web Push enabled, with a hint while no browser is subscribed', async () => {
    const wrapper = mountPage();

    expect(wrapper.findAll('[data-testid="channel-rows"]').length).toBeGreaterThan(0);
    expect(wrapper.find('[data-testid="this-device"]').exists()).toBe(false);
    expect(mockPrepare).toHaveBeenCalledTimes(1);

    webPush.config.value = { enabled: true };
    await flushPromises();

    expect(wrapper.find('[data-testid="this-device"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="devices"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="browser-needs-device"]').exists()).toBe(false);
    expect(mockPrepare).toHaveBeenCalledTimes(1);

    webPush.devices.value = [];
    await flushPromises();
    expect(wrapper.find('[data-testid="browser-needs-device"]').exists()).toBe(true);

    webPush.devices.value = [{ id: 'device' }];
    await flushPromises();
    expect(wrapper.find('[data-testid="browser-needs-device"]').exists()).toBe(false);
  });

  it('shows only the category settings when the instance has no Web Push', async () => {
    webPush.config.value = { enabled: false };
    const wrapper = mountPage();
    await flushPromises();

    expect(wrapper.findAll('[data-testid="channel-rows"]').length).toBeGreaterThan(0);
    expect(wrapper.find('[data-testid="this-device"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="devices"]').exists()).toBe(false);
  });
});
