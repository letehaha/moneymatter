<script setup lang="ts">
import CurrencyIcon from '@/components/common/currency-icon.vue';
import CurrencySelectField from '@/components/fields/currency-select-field.vue';
import { useCurrencyName } from '@/composable/formatters';
import type { CurrencyModel } from '@bt/shared/types';
import { computed } from 'vue';

import ChoiceTile from '../components/choice-tile.vue';
import type { Tone } from '../components/tones';
import type { CurrencySuggestionSource } from '../helpers/suggest-currency';

const props = defineProps<{
  currencies: CurrencyModel[];
  suggestion: { code: string; source: CurrencySuggestionSource } | null;
  timeZone: string | undefined;
  isLoading: boolean;
}>();

const selected = defineModel<string | null>({ required: true });

const POPULAR_CURRENCIES = ['USD', 'EUR', 'UAH', 'PLN', 'GBP', 'CAD'];
const TILE_COUNT = 6;
const TILE_TONES: Tone[] = ['green', 'blue', 'yellow', 'pink', 'purple', 'orange'];

const { getCurrencyName } = useCurrencyName();

const tiles = computed(() => {
  const available = props.currencies.map((currency) => currency.code);
  const codes = [...new Set([props.suggestion?.code, ...POPULAR_CURRENCIES])].filter(
    (code): code is string => !!code && available.includes(code),
  );
  return codes.slice(0, TILE_COUNT).map((code, index) => ({
    code,
    name: getCurrencyName({ code, fallbackName: props.currencies.find((c) => c.code === code)?.currency }),
    tone: TILE_TONES[index % TILE_TONES.length]!,
  }));
});

// The search shows a value only for a currency picked from it, not one of the tiles.
const otherCurrency = computed({
  get: () => (tiles.value.some((tile) => tile.code === selected.value) ? null : selected.value),
  set: (code) => {
    if (code) selected.value = code;
  },
});

const select = ({ index }: { index: number }) => {
  const tile = tiles.value[index];
  if (tile) selected.value = tile.code;
};

defineExpose({ select });
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="@container/tiles">
      <div
        role="radiogroup"
        :aria-label="$t('auth.welcome.currency.title')"
        class="grid auto-rows-fr grid-cols-1 gap-2.5 @sm/tiles:grid-cols-2 @xl/tiles:grid-cols-3"
      >
        <ChoiceTile
          v-for="(tile, index) in tiles"
          :key="tile.code"
          :label="tile.code"
          :hint="tile.name"
          :tone="tile.tone"
          kind="radio"
          :shortcut="index + 1"
          :selected="selected === tile.code"
          :disabled="isLoading"
          @click="selected = tile.code"
        >
          <template #icon><CurrencyIcon :code="tile.code" size="size-5" /></template>
          <template v-if="tile.code === suggestion?.code" #badge>
            <span
              class="bg-background border-primary/50 text-primary-text absolute -top-2.5 right-3 rounded-full border px-2 text-xs font-semibold"
            >
              {{ $t('auth.welcome.currency.suggested') }}
            </span>
          </template>
        </ChoiceTile>
      </div>
    </div>

    <p v-if="suggestion && suggestion.source !== 'fallback'" class="text-primary-text text-sm font-medium">
      {{ $t(`auth.welcome.currency.reasons.${suggestion.source}`, { code: suggestion.code, zone: timeZone }) }}
    </p>

    <CurrencySelectField
      :key="currencies.length"
      v-model="otherCurrency"
      :currencies="currencies"
      :label="$t('auth.welcome.currency.otherLabel')"
      :placeholder="isLoading ? $t('auth.welcome.currency.loading') : $t('auth.welcome.currency.otherPlaceholder')"
      :disabled="isLoading"
    />

    <p class="text-muted-foreground text-sm">{{ $t('auth.welcome.currency.tip') }}</p>
  </div>
</template>
