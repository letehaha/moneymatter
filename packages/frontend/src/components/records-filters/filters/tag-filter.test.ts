import transactionsEn from '@/i18n/locales/chunks/en/pages/transactions.json';
import { BLANK_FILTER_VALUE } from '@bt/shared/types';
import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

import TagFilter from './tag-filter.vue';

vi.mock('@/components/lib/ui/combobox', async () => {
  const { defineComponent, h } = await import('vue');
  const passthrough = (name: string) =>
    defineComponent({
      name,
      setup(_props, { slots }) {
        return () => h('div', { 'data-stub': name }, slots.default?.());
      },
    });

  return {
    __v_isRef: false,
    Combobox: passthrough('Combobox'),
    ComboboxAnchor: passthrough('ComboboxAnchor'),
    ComboboxTrigger: passthrough('ComboboxTrigger'),
    ComboboxList: passthrough('ComboboxList'),
    ComboboxInput: passthrough('ComboboxInput'),
    ComboboxEmpty: passthrough('ComboboxEmpty'),
    ComboboxGroup: passthrough('ComboboxGroup'),
    ComboboxItem: defineComponent({
      name: 'ComboboxItem',
      props: { value: { type: [String, Object], required: false } },
      emits: ['select'],
      setup(props, { slots, emit }) {
        const id =
          typeof props.value === 'string'
            ? props.value
            : ((props.value as { id?: string } | undefined)?.id ?? 'unknown');
        return () =>
          h(
            'button',
            {
              type: 'button',
              'data-tag-option': id,
              onClick: () => emit('select', new Event('select', { cancelable: true })),
            },
            slots.default?.(),
          );
      },
    }),
  };
});

vi.mock('@/stores', async () => {
  const { ref } = await import('vue');
  return {
    useTagsStore: () => ({
      tags: ref([
        { id: 'tag-1', name: 'Reviewed', color: '#22c55e', icon: null },
        { id: 'tag-2', name: 'Need', color: '#ef4444', icon: null },
      ]),
    }),
  };
});

const i18n = createI18n({
  legacy: false,
  locale: 'en',
  messages: { en: transactionsEn },
});

const mountTagFilter = (props: Record<string, unknown> = {}) =>
  mount(TagFilter, {
    props: { tagIds: [], ...props },
    global: { plugins: [i18n] },
  });

const optionFor = ({ wrapper, id }: { wrapper: ReturnType<typeof mountTagFilter>; id: string }) =>
  wrapper.find(`[data-tag-option="${id}"]`);

describe('TagFilter', () => {
  it('toggles included tags in 2-state mode by default', async () => {
    const wrapper = mountTagFilter();

    await optionFor({ wrapper, id: 'tag-1' }).trigger('click');
    await optionFor({ wrapper, id: 'tag-1' }).trigger('click');

    expect(wrapper.emitted('update:tagIds')).toEqual([[['tag-1']], [[]]]);
    expect(wrapper.emitted('update:selection')).toBeUndefined();
  });

  it('cycles normal tags unselected -> included -> excluded -> unselected when allowExclude is enabled', async () => {
    const wrapper = mountTagFilter({ allowExclude: true });

    await optionFor({ wrapper, id: 'tag-2' }).trigger('click');
    expect(wrapper.text()).toContain('1');
    expect(wrapper.text()).toContain('tag selected');

    await optionFor({ wrapper, id: 'tag-2' }).trigger('click');
    expect(wrapper.text()).toContain('1');
    expect(wrapper.text()).toContain('tag excluded');
    expect(optionFor({ wrapper, id: 'tag-2' }).find('span').classes()).toContain('line-through');

    await optionFor({ wrapper, id: 'tag-2' }).trigger('click');
    expect(wrapper.text()).toContain('All tags');

    expect(wrapper.emitted('update:selection')).toEqual([
      [{ tagIds: ['tag-2'], excludedTagIds: [] }],
      [{ tagIds: [], excludedTagIds: ['tag-2'] }],
      [{ tagIds: [], excludedTagIds: [] }],
    ]);
  });

  it('supports combined included and excluded tags while keeping No tags 2-state', async () => {
    const wrapper = mountTagFilter({ allowBlank: true, allowExclude: true });

    await optionFor({ wrapper, id: BLANK_FILTER_VALUE }).trigger('click');
    expect(wrapper.emitted('update:selection')?.at(-1)).toEqual([{ tagIds: [BLANK_FILTER_VALUE], excludedTagIds: [] }]);

    await optionFor({ wrapper, id: BLANK_FILTER_VALUE }).trigger('click');
    expect(wrapper.text()).toContain('All tags');

    await optionFor({ wrapper, id: 'tag-1' }).trigger('click');
    await optionFor({ wrapper, id: 'tag-2' }).trigger('click');
    await optionFor({ wrapper, id: 'tag-2' }).trigger('click');

    const emissions = wrapper.emitted('update:selection');
    expect(emissions?.at(-1)).toEqual([{ tagIds: ['tag-1'], excludedTagIds: ['tag-2'] }]);
    expect(wrapper.text()).toContain('2');
    expect(wrapper.text()).toContain('tags selected');
  });

  it('clears both included and excluded tags when the clear button is clicked', async () => {
    const wrapper = mountTagFilter({
      allowExclude: true,
      tagIds: ['tag-1'],
      excludedTagIds: ['tag-2'],
    });

    await wrapper.find('button:not([data-tag-option])').trigger('click');

    expect(wrapper.emitted('update:selection')?.at(-1)).toEqual([{ tagIds: [], excludedTagIds: [] }]);
    expect(wrapper.text()).toContain('All tags');
  });

  it('follows tagIds and excludedTagIds props pushed by the host', async () => {
    const wrapper = mountTagFilter({ allowExclude: true, tagIds: ['tag-1'], excludedTagIds: ['tag-2'] });

    await wrapper.setProps({ tagIds: [], excludedTagIds: [] });
    expect(wrapper.text()).toContain('All tags');

    await wrapper.setProps({ excludedTagIds: ['tag-1'] });
    expect(optionFor({ wrapper, id: 'tag-1' }).find('span').classes()).toContain('line-through');
  });
});
