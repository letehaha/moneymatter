import { VUE_QUERY_CACHE_KEYS } from '@/common/const/vue-query';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';
import { createI18n } from 'vue-i18n';

import ManageSidebarDialog from './manage-sidebar-dialog.vue';
import { useSidebarEditor } from './use-sidebar-editor';
import { useSidebarNav } from './use-sidebar-nav';
import { useSidebarSections } from './use-sidebar-sections';

const { getSettings, patchSettings, viewport } = vi.hoisted(() => ({
  getSettings: vi.fn(),
  patchSettings: vi.fn(),
  viewport: { isMobile: false },
}));

vi.mock('@/api/user-settings', () => ({
  getUserSettings: getSettings,
  patchUserSettings: patchSettings,
  updateUserSettings: vi.fn(),
}));
vi.mock('@/components/common/responsive-dialog.vue', () => ({
  default: { props: ['open'], template: '<div v-if="open"><slot /><slot name="footer" /></div>' },
}));
vi.mock('@/composable/window-breakpoints', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useWindowBreakpoints: () => ref(viewport.isMobile),
}));
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRoute: () => ({ meta: {} }),
}));
vi.mock('vue-draggable-plus', () => ({
  VueDraggable: {
    name: 'VueDraggable',
    props: ['modelValue', 'group'],
    emits: ['update:modelValue'],
    template: '<div><slot /></div>',
  },
}));

vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));

/** Stands in for the sidebar: lists the ids of the menu items and the account list sections it would show. */
const SidebarProbe = {
  setup: () => ({ ...useSidebarNav(), ...useSidebarSections(), toggleEditor: useSidebarEditor().toggle }),
  template: `
    <i>{{ navItems.flatMap(({ id, children = [] }) => [id, ...children.map((page) => page.id)]).join() }}</i>
    <b @click="toggleEditor">{{ sectionOrder.filter((key) => sidebarSections[key]).join() }}</b>
  `,
};

const mountDialog = async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const global = {
    plugins: [
      createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false }),
      [VueQueryPlugin, { queryClient }],
    ] as never[],
  };
  const sidebar = mount(SidebarProbe, { global });
  const wrapper = mount(ManageSidebarDialog, {
    props: { open: true, 'onUpdate:open': (open: boolean) => wrapper.setProps({ open }) },
    global,
  });
  await flushPromises();
  const sidebarItems = () => sidebar.find('i').text().split(',');
  const sidebarSections = () => sidebar.find('b').text().split(',');
  /** The menu, the default groups in order, then the account list. */
  const lists = () => wrapper.findAllComponents({ name: 'VueDraggable' });
  const toggle = (label: string) => wrapper.find(`button[role="switch"][aria-label="${label}"]`);
  const click = async (key: string) => {
    await wrapper
      .findAll('button')
      .find((button) => button.text() === key)!
      .trigger('click');
    await flushPromises();
  };
  return { wrapper, toggle, click, sidebar, sidebarItems, sidebarSections, lists, queryClient };
};

describe.each([{ isMobile: false }, { isMobile: true }])('ManageSidebarDialog, mobile: $isMobile', ({ isMobile }) => {
  beforeEach(() => {
    vi.clearAllMocks();
    viewport.isMobile = isMobile;
    getSettings.mockResolvedValue({ sidebarNav: { goals: false } });
    patchSettings.mockResolvedValue({});
  });

  it('switches a whole group, saves the change and closes only once it is stored', async () => {
    const { wrapper, toggle, click } = await mountDialog();
    expect(toggle('navigation.planned.goals').attributes('aria-checked')).toBe('false');

    await toggle('navigation.planned.planned').trigger('click');
    expect(toggle('navigation.budget').attributes('aria-checked')).toBe('false');

    // The failed save reloads the settings, changed meanwhile elsewhere: neither the draft nor its baseline may follow.
    getSettings.mockResolvedValue({ sidebarNav: { goals: false, calendar: false } });
    patchSettings.mockRejectedValueOnce(new Error('offline'));
    await click('common.actions.save');
    expect(wrapper.props('open')).toBe(true);

    await click('common.actions.save');
    expect(patchSettings.mock.lastCall![0]).toEqual({
      sidebarNav: { budget: false, trackers: false, recurringPayments: false },
      sidebarSections: {},
    });
    expect(wrapper.props('open')).toBe(false);
  });

  it('resets without saving, and drops an unsaved draft on cancel', async () => {
    const { wrapper, toggle, click } = await mountDialog();
    await click('sidebar.manage.reset');
    expect(toggle('navigation.planned.goals').attributes('aria-checked')).toBe('true');

    await click('common.actions.cancel');
    await wrapper.setProps({ open: true });
    expect(toggle('navigation.planned.goals').attributes('aria-checked')).toBe('false');
    expect(patchSettings).not.toHaveBeenCalled();

    await click('sidebar.manage.reset');
    await click('common.actions.save');
    expect(patchSettings.mock.lastCall![0]).toEqual({ sidebarNav: { goals: true }, sidebarSections: {} });
  });

  it('saves dragged pages and sections, and keeps groups and sections out of the page groups', async () => {
    const { wrapper, click, lists, sidebarItems } = await mountDialog();
    const [menu, , , planned, sections] = lists();
    const { put } = planned!.props('group');
    expect(put(null, null, document.createElement('div'))).toBe(true);
    expect(put(null, null, wrapper.find('[data-nav-group]').element)).toBe(false);
    expect(sections!.props('group')).toMatchObject({ pull: false });

    planned!.vm.$emit('update:modelValue', [...planned!.props('modelValue'), { id: 'calendar' }]);
    await flushPromises();
    menu!.vm.$emit(
      'update:modelValue',
      menu!.props('modelValue').filter(({ id }: { id: string }) => id !== 'calendar'),
    );
    sections!.vm.$emit('update:modelValue', [...sections!.props('modelValue')].reverse());
    await flushPromises();
    if (!isMobile) {
      expect(sidebarItems().slice(-5)).toEqual(['budget', 'trackers', 'recurringPayments', 'calendar', 'analytics']);
    }

    await click('common.actions.save');
    const { sidebarNavLayout, sidebarSectionsOrder } = patchSettings.mock.lastCall![0];
    expect(sidebarNavLayout.map(({ id }: { id: string }) => id)).not.toContain('calendar');
    expect(sidebarNavLayout).toContainEqual({
      id: 'planned',
      children: ['budget', 'goals', 'trackers', 'recurringPayments', 'calendar'],
    });
    expect(sidebarSectionsOrder).toEqual(['loans', 'assets', 'vehicles', 'ventures', 'portfolios']);
  });

  it('locks the editor and its toggle while a save runs', async () => {
    const { wrapper, click, sidebar } = await mountDialog();
    let finish = (_settings: unknown) => {};
    patchSettings.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await click('common.actions.save');
    expect(wrapper.find('[data-vaul-no-drag]').attributes('inert')).toBeDefined();
    if (!isMobile) await wrapper.find('[role="dialog"]').trigger('keydown.esc');
    await sidebar.find('b').trigger('click');
    expect(wrapper.props('open')).toBe(true);

    finish({});
    await flushPromises();
    expect(wrapper.props('open')).toBe(false);
  });

  it.skipIf(isMobile)('closes on Esc', async () => {
    const { wrapper } = await mountDialog();
    await wrapper.find('[role="dialog"]').trigger('keydown.esc');
    expect(wrapper.props('open')).toBe(false);
  });

  it('offers nothing to edit or save until the settings load, and offers a retry when that fails', async () => {
    getSettings.mockRejectedValue(new Error('offline'));
    const { wrapper, click } = await mountDialog();
    expect(wrapper.findAll('[role="switch"]')).toHaveLength(0);
    const save = wrapper.findAll('button').find((button) => button.text() === 'common.actions.save')!;
    expect(save.attributes('disabled')).toBeDefined();

    getSettings.mockResolvedValue({});
    await click('common.actions.retry');
    expect(wrapper.findAll('[role="switch"]').length).toBeGreaterThan(0);
  });

  it('previews the draft in the desktop sidebar only, and drops it on cancel or unmount', async () => {
    const { wrapper, toggle, click, sidebarItems, sidebarSections, queryClient } = await mountDialog();
    const stored = sidebarItems();
    expect(stored).toContain('calendar');

    await toggle('navigation.calendar').trigger('click');
    await toggle('sidebar.accountsView.assets').trigger('click');
    expect(sidebarItems().includes('calendar')).toBe(isMobile);
    expect(sidebarSections().includes('assets')).toBe(isMobile);
    expect(queryClient.getQueryData(VUE_QUERY_CACHE_KEYS.userSettings)).toEqual({ sidebarNav: { goals: false } });
    await click('common.actions.cancel');
    expect(sidebarItems()).toEqual(stored);
    expect(sidebarSections()).toContain('assets');

    await wrapper.setProps({ open: true });
    await toggle('navigation.calendar').trigger('click');
    wrapper.unmount();
    await flushPromises();
    expect(sidebarItems()).toEqual(stored);
    expect(patchSettings).not.toHaveBeenCalled();
  });
});
