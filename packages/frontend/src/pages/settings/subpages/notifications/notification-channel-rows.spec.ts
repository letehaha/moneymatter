import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';

import NotificationChannelRows from './notification-channel-rows.vue';

const { settings, pushConfig } = await vi.hoisted(async () => {
  const { ref } = await import('vue');

  return {
    settings: ref<{ notifications?: Record<string, Record<string, boolean>> }>({}),
    pushConfig: ref<{ enabled: boolean } | undefined>(undefined),
  };
});

vi.mock('@/composable/data-queries/user-settings', () => ({
  useUserSettings: () => ({ data: settings, patch: vi.fn(), isPatching: false }),
}));
vi.mock('@/composable/data-queries/web-push', () => ({ usePushConfig: () => ({ config: pushConfig }) }));
vi.mock('@/components/notification-center', () => ({ useNotificationCenter: () => ({}) }));

const i18n = createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } });

const mountRows = () =>
  mount(NotificationChannelRows, { props: { category: 'watchlistAlerts' }, global: { plugins: [i18n] } });

const channelBox = ({ wrapper, channel }: { wrapper: ReturnType<typeof mountRows>; channel: string }) => {
  const box = wrapper.find(`[data-testid="notification-channel-watchlistAlerts-${channel}"]`);
  return box.exists() ? box : undefined;
};

describe('notification-channel-rows', () => {
  it('shows the browser channel only with Web Push, and only a visible browser channel holds in-app on', async () => {
    settings.value = { notifications: { watchlistAlerts: { inApp: false, push: false, browser: true } } };
    pushConfig.value = { enabled: false };
    const wrapper = mountRows();

    expect(channelBox({ wrapper, channel: 'browser' })).toBeUndefined();
    expect(channelBox({ wrapper, channel: 'inApp' })?.attributes('aria-checked')).toBe('false');
    expect(channelBox({ wrapper, channel: 'inApp' })?.attributes('disabled')).toBeUndefined();

    pushConfig.value = { enabled: true };
    await wrapper.vm.$nextTick();

    expect(channelBox({ wrapper, channel: 'browser' })?.attributes('aria-checked')).toBe('true');
    expect(channelBox({ wrapper, channel: 'inApp' })?.attributes('aria-checked')).toBe('true');
    expect(channelBox({ wrapper, channel: 'inApp' })?.attributes('disabled')).toBeDefined();
  });
});
