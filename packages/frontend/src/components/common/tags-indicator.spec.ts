import TagsIndicator from '@/components/common/tags-indicator.vue';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { uuid } from '@/pages/settings/subpages/categories/test-fixtures';
import { mount } from '@vue/test-utils';
import { ref } from 'vue';

const hiddenCount = ref(0);
vi.mock('@/composable/use-fitting-chips', () => ({
  useFittingChips: () => ({ setListRef: () => {}, hiddenCount }),
}));

const tags = ['Need', 'Weekly', 'Shared', 'Bulk buy'].map((name, index) => ({
  id: uuid(index + 1),
  name,
  color: '#123456',
}));

describe('TagsIndicator chips', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it('shows a tooltip only when tags are hidden, naming just those tags', async () => {
    hiddenCount.value = 0;
    const wrapper = mount(TagsIndicator, { props: { tags } });
    expect(wrapper.text()).toMatch(/Need.*Weekly.*Shared.*Bulk buy/);
    expect(wrapper.findComponent(DesktopOnlyTooltip).exists()).toBe(false);

    hiddenCount.value = 1;
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toContain('+1');
    expect(wrapper.findComponent(DesktopOnlyTooltip).props('content')).toBe('Bulk buy');
  });
});
