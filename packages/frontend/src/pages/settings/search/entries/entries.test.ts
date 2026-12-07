import { TOGGLEABLE_ACCOUNTS_NAV_CHILDREN } from '@/components/sidebar/nav-items';
import { TOGGLEABLE_SIDEBAR_SECTIONS } from '@/composable/use-sidebar-sections';
import { vi } from 'vitest';

import { SETTINGS_PAGES } from '../../settings-pages';
import { AI_CUSTOM_INSTRUCTIONS_SETTING_ID, AI_FEATURE_SETTING_IDS } from './ai';
import { SETTINGS_SEARCH_ENTRIES } from './index';

vi.mock('@/composable/data-queries/user-settings', () => ({ useUserSettings: vi.fn() }));

const sources = Object.values(
  import.meta.glob<string>(['../../**/*.vue', '../../../shared-with-me/**/*.vue'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
).join('\n');

describe('SETTINGS_SEARCH_ENTRIES', () => {
  it('has unique ids, since an id is the row the page scrolls to', () => {
    const ids = SETTINGS_SEARCH_ENTRIES.map((entry) => entry.id);
    const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
    expect(duplicates).toEqual([]);
  });

  it('points every entry at a known settings page', () => {
    const pageNames = new Set(SETTINGS_PAGES.map((page) => page.name));
    const unknown = SETTINGS_SEARCH_ENTRIES.filter((entry) => !pageNames.has(entry.page)).map((entry) => entry.id);
    expect(unknown).toEqual([]);
  });

  it('links every setting to an id some settings page renders', () => {
    // Ids the templates build from these lists rather than write out.
    const dynamicIds = new Set([
      ...TOGGLEABLE_SIDEBAR_SECTIONS.map(({ key }) => `sidebar-section-${key}`),
      ...TOGGLEABLE_ACCOUNTS_NAV_CHILDREN.map(({ settingKey }) => `sidebar-nav-${settingKey}`),
      ...Object.values(AI_FEATURE_SETTING_IDS),
      AI_CUSTOM_INSTRUCTIONS_SETTING_ID,
    ]);
    const isRendered = ({ id }: { id: string }) =>
      sources.includes(`setting-id="${id}"`) ||
      sources.includes(`'${id}'`) ||
      dynamicIds.has(id) ||
      (id.startsWith('notifications-') && sources.includes(`category="${id.slice('notifications-'.length)}"`));

    const missing = SETTINGS_SEARCH_ENTRIES.filter((entry) => !entry.isTab && !isRendered({ id: entry.id })).map(
      (entry) => entry.id,
    );
    expect(missing).toEqual([]);
  });
});
