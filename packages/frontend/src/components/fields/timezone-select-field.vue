<template>
  <SelectField
    :model-value="selectedOption"
    :values="options"
    :search-keys="['value']"
    with-search
    :label="label"
    :placeholder="placeholder"
    :disabled="disabled"
    @update:model-value="(option) => option && emit('update:modelValue', option.value)"
  />
</template>

<script setup lang="ts">
import SelectField from '@/components/fields/select-field.vue';
import { isSameTimezone } from '@/js/helpers';
import type { SupportedLocale } from '@bt/shared/i18n/locales';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{
  modelValue: string | null;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const ZONES = ['UTC', ...Intl.supportedValuesOf('timeZone')];

interface CldrTimeZoneNames {
  main: Record<string, { dates: { timeZoneNames: { zone: Record<string, unknown> } } }>;
}

// Localized city names (CLDR exemplar cities); Intl has no API for them.
const CITY_NAMES: Record<SupportedLocale, () => Promise<{ default: unknown }>> = {
  en: () => import('cldr-dates-full/main/en/timeZoneNames.json'),
  uk: () => import('cldr-dates-full/main/uk/timeZoneNames.json'),
  es: () => import('cldr-dates-full/main/es/timeZoneNames.json'),
  de: () => import('cldr-dates-full/main/de/timeZoneNames.json'),
  fr: () => import('cldr-dates-full/main/fr/timeZoneNames.json'),
  sk: () => import('cldr-dates-full/main/sk/timeZoneNames.json'),
  id: () => import('cldr-dates-full/main/id/timeZoneNames.json'),
  ru: () => import('cldr-dates-full/main/ru/timeZoneNames.json'),
  'pt-BR': () => import('cldr-dates-full/main/pt/timeZoneNames.json'),
  it: () => import('cldr-dates-full/main/it/timeZoneNames.json'),
};

const { locale } = useI18n();
const cityTree = ref<Record<string, unknown> | null>(null);

watch(
  locale,
  async (current) => {
    const load = CITY_NAMES[current as SupportedLocale] ?? CITY_NAMES.en;
    const json = (await load()).default as CldrTimeZoneNames;
    if (locale.value === current) cityTree.value = Object.values(json.main)[0]!.dates.timeZoneNames.zone;
  },
  { immediate: true },
);

// CLDR keys these zones by their pre-rename IDs; Firefox lists the current IANA ones.
const CLDR_ZONE_IDS: Record<string, string> = {
  'America/Argentina/Buenos_Aires': 'America/Buenos_Aires',
  'America/Argentina/Catamarca': 'America/Catamarca',
  'America/Argentina/Cordoba': 'America/Cordoba',
  'America/Argentina/Jujuy': 'America/Jujuy',
  'America/Argentina/Mendoza': 'America/Mendoza',
  'America/Atikokan': 'America/Coral_Harbour',
  'America/Indiana/Indianapolis': 'America/Indianapolis',
  'America/Kentucky/Louisville': 'America/Louisville',
  'America/Nuuk': 'America/Godthab',
  'Africa/Asmara': 'Africa/Asmera',
  'Asia/Ho_Chi_Minh': 'Asia/Saigon',
  'Asia/Kathmandu': 'Asia/Katmandu',
  'Asia/Kolkata': 'Asia/Calcutta',
  'Asia/Yangon': 'Asia/Rangoon',
  'Atlantic/Faroe': 'Atlantic/Faeroe',
  'Europe/Kyiv': 'Europe/Kiev',
  'Pacific/Chuuk': 'Pacific/Truk',
  'Pacific/Pohnpei': 'Pacific/Ponape',
};

const cityName = (zone: string) => {
  const node = (CLDR_ZONE_IDS[zone] ?? zone)
    .split('/')
    .reduce<unknown>((tree, key) => (tree as Record<string, unknown> | undefined)?.[key], cityTree.value) as
    | { exemplarCity?: string }
    | undefined;
  return node?.exemplarCity ?? zone.split('/').pop()!.replaceAll('_', ' ');
};

const zoneLabel = (zone: string) => {
  if (zone === 'UTC') return zone;
  const offset = new Intl.DateTimeFormat(locale.value, { timeZone: zone, timeZoneName: 'shortOffset' })
    .formatToParts()
    .find((part) => part.type === 'timeZoneName')?.value;
  return `${cityName(zone)} (${offset})`;
};

const options = computed(() => {
  const current = props.modelValue;
  const zones =
    current && !ZONES.includes(current) && !ZONES.some((zone) => isSameTimezone({ a: zone, b: current }))
      ? [...ZONES, current]
      : ZONES;
  const [utc, ...rest] = zones.map((zone) => ({ value: zone, label: zoneLabel(zone) }));
  return [utc!, ...rest.sort((a, b) => a.label.localeCompare(b.label, locale.value))];
});

const selectedOption = computed(() => {
  const current = props.modelValue;
  if (!current) return null;
  return (
    options.value.find((option) => option.value === current) ??
    options.value.find((option) => isSameTimezone({ a: option.value, b: current })) ??
    null
  );
});
</script>
