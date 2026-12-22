import commonEn from '@/i18n/locales/chunks/en/common.json';
import formsEn from '@/i18n/locales/chunks/en/forms.json';
import { category } from '@/pages/settings/subpages/categories/test-fixtures';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { ListboxFilter } from 'reka-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { createI18n } from 'vue-i18n';

import CategorySelectField from './category-select-field.vue';

const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { ...commonEn, ...formsEn } } });

const books = category({ id: 2, parentId: 1, name: 'Books' });
const values = [
  category({ id: 1, name: 'Studies', isArchived: true, subCategories: [books] }),
  category({ id: 3, name: 'Bills', subCategories: [category({ id: 5, parentId: 3, name: 'Rent', isArchived: true })] }),
  category({ id: 4, name: 'Transport' }),
  category({ id: 6, name: 'Hobbies', isArchived: true }),
];

const PassThrough = { template: '<div><slot /></div>' };

const openPicker = async (props: Record<string, unknown> = {}) => {
  const pinia = createPinia();
  setActivePinia(pinia);
  const wrapper = mount(CategorySelectField, {
    props: { values, ...props },
    global: {
      plugins: [pinia, i18n],
      stubs: { Popover: PassThrough, PopoverTrigger: PassThrough, PopoverContent: PassThrough },
    },
    attachTo: document.body,
  });
  await nextTick();

  return {
    options: () => wrapper.findAll('[role="option"]').map((option) => option.text()),
    headings: () => wrapper.findAll('.text-xs.font-medium').map((heading) => heading.text()),
    note: () => wrapper.find('[role="note"]'),
    search: async ({ query }: { query: string }) => {
      wrapper.findComponent(ListboxFilter).vm.$emit('update:modelValue', query);
      await nextTick();
    },
  };
};

describe('CategorySelectField archived categories', () => {
  beforeEach(() => {
    // jsdom implements neither.
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('hides archived categories with their subcategories, showing a note only for unlisted ones', async () => {
    const picker = await openPicker();
    expect(picker.options()).toEqual(['Bills', 'Transport']);
    expect(picker.note().exists()).toBe(false);

    const filtered = await openPicker({ unlistedIds: new Set([values[2]!.id]) });
    expect(filtered.options()).toEqual(['Bills']);
    expect(filtered.note().text()).toBe('Search to find any category');
  });

  it('lists archived matches last, under one Archived heading', async () => {
    const picker = await openPicker();
    await picker.search({ query: 'b' });

    expect(picker.options()).toEqual(['Bills', 'BooksArchived', 'RentArchived', 'HobbiesArchived']);
    expect(picker.headings()).toEqual(['Bills', 'Archived']);
  });

  it('keeps the selected archived category listed with a badge, even when it is unlisted', async () => {
    const picker = await openPicker({ modelValue: books, unlistedIds: new Set([books.id]) });

    expect(picker.options()).toEqual(['BooksArchived', 'Bills', 'Transport']);
  });
});
