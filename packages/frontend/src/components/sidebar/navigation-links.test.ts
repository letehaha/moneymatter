import { SIDEBAR_NAV_PAGES } from '@/components/sidebar/nav-items';
import { mount } from '@vue/test-utils';
import { nextTick, ref } from 'vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';

import NavigationLinks from './navigation-links.vue';

const query = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock('@/composable/data-queries/user-settings', () => ({ useUserSettings: () => query.current }));

const OPEN_SECTION_KEY = 'sidebar:nav-open-section';

const mountNav = async ({ path, bottomNav = false }: { path: string; bottomNav?: boolean }) => {
  const data = ref<unknown>();
  const isPending = ref(true);
  const failureCount = ref(0);
  const errorUpdateCount = ref(0);
  const isPaused = ref(false);
  query.current = { data, isPending, failureCount, errorUpdateCount, isPaused };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: Object.entries(SIDEBAR_NAV_PAGES).map(([id, { routeName }]) => ({
      path: `/${id}`,
      name: routeName,
      component: { template: '<div />' },
      meta: { navItem: id as keyof typeof SIDEBAR_NAV_PAGES },
    })),
  });
  await router.push(path);
  const wrapper = mount(NavigationLinks, {
    props: { bottomNav },
    global: {
      plugins: [
        router,
        createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false }),
      ],
    },
  });
  const load = async (settings: unknown) => {
    data.value = settings;
    isPending.value = false;
    await nextTick();
    await nextTick();
  };
  const active = () => wrapper.findAll('.nav-item-active').map((item) => item.text());
  return { wrapper, load, active, failureCount, errorUpdateCount, isPaused };
};

describe('NavigationLinks', () => {
  it("opens and highlights by the user's layout, never by the default one shown before it loads", async () => {
    const { wrapper, load, active } = await mountNav({ path: '/investments' });
    expect(wrapper.findAll('a')).toHaveLength(0);
    expect(localStorage.getItem(OPEN_SECTION_KEY)).toBeNull();

    await load({ sidebarNavLayout: [{ id: 'investments' }] });
    expect(active()).toEqual(['navigation.investments']);
    expect(localStorage.getItem(OPEN_SECTION_KEY)).toBeNull();

    await load({ sidebarNavLayout: [{ id: 'planned', children: ['investments'] }] });
    expect(active()).toEqual(['navigation.investments']);
    expect(localStorage.getItem(OPEN_SECTION_KEY)).toBe('planned');

    await load({
      sidebarNavLayout: [{ id: 'planned', children: ['investments'] }],
      sidebarNav: { investments: false },
    });
    expect(active()).toEqual(['navigation.planned.planned']);
  });

  // `errorUpdateCount` is what survives into a retry: that attempt starts over with no failures.
  it.each(['failureCount', 'errorUpdateCount', 'isPaused'] as const)(
    'shows the default menu without the settings (%s), and stores no open section',
    async (signal) => {
      localStorage.removeItem(OPEN_SECTION_KEY);
      const { wrapper, failureCount, errorUpdateCount, isPaused } = await mountNav({ path: '/investments' });
      if (signal === 'isPaused') isPaused.value = true;
      else ({ failureCount, errorUpdateCount })[signal].value = 1;
      await nextTick();
      expect(wrapper.findAll('a').length).toBeGreaterThan(0);
      expect(localStorage.getItem(OPEN_SECTION_KEY)).toBeNull();
    },
  );

  it('keeps the same four links in the bottom bar whatever the user hides', async () => {
    const { wrapper, load } = await mountNav({ path: '/investments', bottomNav: true });
    expect(wrapper.findAll('a')).toHaveLength(4);
    await load({ sidebarNav: { dashboard: false, accountsList: false } });
    expect(wrapper.findAll('a')).toHaveLength(4);
  });
});
