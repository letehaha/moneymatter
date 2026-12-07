import { config } from '@/common/config';
import { type Component, type Ref, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { RouteLocationRaw } from 'vue-router';

import { SETTINGS_GROUPS, type SettingsPageDefinition } from '../settings-pages';
import { SETTINGS_SEARCH_ENTRIES } from './entries';
import { getSearchTerms, matchSettings } from './match-settings';
import type { SettingsSearchContext } from './types';

/** Query param that tells the opened page which setting to scroll to and highlight. */
export const SETTING_QUERY_PARAM = 'setting';

export const SEARCH_RESULTS_ID = 'settings-search-results';
export const searchResultOptionId = ({ index }: { index: number }) => `${SEARCH_RESULTS_ID}-${index}`;

export interface SettingsSearchItem {
  key: string;
  label: string;
  description?: string;
  breadcrumb: string;
  icon: Component;
  to: RouteLocationRaw;
}

export const useSettingsSearch = ({ query, pages }: { query: Ref<string>; pages: Ref<SettingsPageDefinition[]> }) => {
  const { t } = useI18n();

  const items = computed<SettingsSearchItem[]>(() => {
    const context: SettingsSearchContext = {
      isSelfHost: config.isSelfHost,
      isBankLinkingDisabled: config.isBankLinkingDisabled,
    };
    const pageByName = new Map(pages.value.map((page) => [page.name, page]));
    const groupLabel = ({ page }: { page: SettingsPageDefinition }) =>
      t(SETTINGS_GROUPS.find((group) => group.key === page.group)!.labelKey);

    const pageItems = pages.value.map((page) => ({
      key: `page:${page.name}`,
      label: t(page.labelKey),
      breadcrumb: groupLabel({ page }),
      icon: page.icon,
      to: { name: page.routeName },
    }));

    const settingItems = SETTINGS_SEARCH_ENTRIES.flatMap((entry) => {
      const page = pageByName.get(entry.page);
      if (!page || (entry.isVisible && !entry.isVisible(context))) return [];

      const descriptionKey =
        typeof entry.descriptionKey === 'function' ? entry.descriptionKey(context) : entry.descriptionKey;
      const breadcrumb = [groupLabel({ page }), t(page.labelKey), entry.tabLabelKey && t(entry.tabLabelKey)]
        .filter(Boolean)
        .join(' › ');

      return [
        {
          key: entry.id,
          label: t(entry.labelKey),
          description: descriptionKey ? t(descriptionKey) : undefined,
          breadcrumb,
          icon: page.icon,
          to: {
            name: entry.routeName ?? page.routeName,
            query: entry.isTab ? undefined : { [SETTING_QUERY_PARAM]: entry.id },
          },
        },
      ];
    });

    return [...pageItems, ...settingItems];
  });

  const terms = computed(() => getSearchTerms({ query: query.value }));
  const results = computed(() => matchSettings({ items: items.value, query: query.value }));

  return { results, terms };
};
