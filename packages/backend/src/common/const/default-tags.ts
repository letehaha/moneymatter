import { t } from '@i18n/index';

/**
 * Keys for default tag translation lookup.
 * These map to keys in i18n files under "defaultTags.*"
 */
const DEFAULT_TAG_KEYS = Object.freeze({
  want: 'want',
  need: 'need',
  must: 'must',
} as const);

/**
 * Default tag structure without translated names.
 * Names are resolved at runtime via i18n based on user's locale.
 *
 * These tags are pre-populated for new users and are fully editable/deletable.
 * They have no special protection or system status.
 */
const DEFAULT_TAG_STRUCTURE = Object.freeze([
  { key: DEFAULT_TAG_KEYS.want, color: '#16a34a', icon: 'sparkle-20-filled' },
  { key: DEFAULT_TAG_KEYS.need, color: '#c35a04', icon: 'target-20-filled' },
  { key: DEFAULT_TAG_KEYS.must, color: '#dc2626', icon: 'warning-20-filled' },
] as const);

/**
 * Starter tag sets offered by the setup questions. `priority` is the set every signup
 * already gets; the others are created only when picked.
 */
const SETUP_TAG_SET_STRUCTURE = Object.freeze({
  priority: DEFAULT_TAG_STRUCTURE,
  travel: [
    { key: 'travel', color: '#0284c7', icon: 'airplane-20-filled' },
    { key: 'project', color: '#db2777', icon: 'wrench-screwdriver-20-filled' },
  ],
  business: [
    { key: 'business', color: '#9333ea', icon: 'briefcase-20-filled' },
    { key: 'tax-deductible', color: '#0f766e', icon: 'receipt-money-20-filled' },
    { key: 'reimbursable', color: '#64748b', icon: 'arrow-undo-20-filled' },
  ],
} as const);

export function getTranslatedSetupTagSet({
  set,
  locale,
}: {
  set: keyof typeof SETUP_TAG_SET_STRUCTURE;
  locale: string;
}) {
  return SETUP_TAG_SET_STRUCTURE[set].map((tag) => ({
    key: tag.key,
    name: t({ key: `defaultTags.${tag.key}.name`, locale }),
    description: t({ key: `defaultTags.${tag.key}.description`, locale }),
    color: tag.color,
    icon: tag.icon,
  }));
}

export const getTranslatedDefaultTags = ({ locale }: { locale: string }) =>
  getTranslatedSetupTagSet({ set: 'priority', locale });

/** Tags carry no stable key, so a seeded default is recognised by its seeded color and icon. */
export const isSeededDefaultTag = ({ color, icon }: { color: string; icon: string | null }) =>
  DEFAULT_TAG_STRUCTURE.some((tag) => tag.color === color && tag.icon === icon);
