import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';

import NotificationChannelRows from './notification-channel-rows.vue';

const { settings, pushConfig, patch } = await vi.hoisted(async () => {
  const { ref } = await import('vue');

  return {
    patch: vi.fn(),
    settings: ref<{ notifications?: Record<string, Record<string, boolean>> }>({}),
    pushConfig: ref<{ enabled: boolean } | undefined>(undefined),
  };
});

vi.mock('@/composable/data-queries/user-settings', () => ({
  useUserSettings: () => ({ data: settings, patch, isPatching: false }),
}));
vi.mock('@/composable/data-queries/web-push', () => ({ usePushConfig: () => ({ config: pushConfig }) }));
vi.mock('@/components/notification-center', () => ({ useNotificationCenter: () => ({}) }));

const i18n = createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } });

const mountRows = ({ category = 'watchlistAlerts' }: { category?: 'watchlistAlerts' | 'appUpdates' } = {}) =>
  mount(NotificationChannelRows, { props: { category }, global: { plugins: [i18n] } });

const channelBox = ({
  wrapper,
  channel,
  category = 'watchlistAlerts',
}: {
  wrapper: ReturnType<typeof mountRows>;
  channel: string;
  category?: string;
}) => {
  const box = wrapper.find(`[data-testid="notification-channel-${category}-${channel}"]`);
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

    await channelBox({ wrapper, channel: 'browser' })!.trigger('click');

    expect(patch).toHaveBeenCalledWith(
      { notifications: { watchlistAlerts: { browser: false } } },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });

  it('renders only the switch for a category without channel settings', () => {
    settings.value = {};
    pushConfig.value = { enabled: true };
    const wrapper = mountRows({ category: 'appUpdates' });

    expect(wrapper.find('[role="switch"]').exists()).toBe(true);
    for (const channel of ['inApp', 'push', 'browser', 'email']) {
      expect(channelBox({ wrapper, channel, category: 'appUpdates' })).toBeUndefined();
    }
  });
});
