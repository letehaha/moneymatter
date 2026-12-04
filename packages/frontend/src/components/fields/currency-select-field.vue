<script setup lang="ts" generic="TValue extends string | null">
import CurrencyIcon from '@/components/common/currency-icon.vue';
import SelectField from '@/components/fields/select-field.vue';
import type { SelectPinnedGroup } from '@/components/fields/utils/select-sections';
import type { ControlSize } from '@/components/lib/ui/control-size';
import { useCurrencyName } from '@/composable/formatters';
import { useLinkedCurrencyGroup } from '@/composable/use-linked-currency-group';
import { type MatchParts, splitMatch } from '@/js/helpers/split-match';
import { useCurrenciesStore } from '@/stores';
import { createReusableTemplate } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';

defineOptions({ inheritAttrs: false });

/** `CurrencyModel` fits as is; a missing name is looked up in the currency catalogue. */
interface CurrencyListItem {
  code: string;
  currency?: string | null;
}

/** A non-currency entry listed before the currencies, e.g. "Base currency"; its `value` is what v-model receives. */
interface CurrencyLeadingOption {
  value: string;
  label: string;
}

interface Option {
  value: string;
  /** Null for a leading option. */
  code: string | null;
  name: string;
  label: string;
}

const props = withDefaults(
  defineProps<{
    currencies: CurrencyListItem[];
    leadingOptions?: CurrencyLeadingOption[];
    /** Lists the user's own currencies first, under their own label. */
    groupLinked?: boolean;
    /** Trigger shows the icon and code only. */
    compact?: boolean;
    label?: string;
    placeholder?: string;
    errorMessage?: string;
    disabled?: boolean;
    required?: boolean;
    clearable?: boolean;
    size?: ControlSize;
    triggerClass?: string;
    triggerAriaLabel?: string;
  }>(),
  {
    leadingOptions: () => [],
    size: 'default',
  },
);

// Typed by the caller so a `string` field binds without casts; only `clearable` ever emits null.
const model = defineModel<TValue>({ required: true });

defineSlots<{
  'item-trailing'?(props: { code: string }): unknown;
  'select-bottom-content'?(): unknown;
}>();

const [DefineHighlight, Highlight] = createReusableTemplate<{ parts: MatchParts }>();

const { getCurrencyName } = useCurrencyName();
const { systemCurrencies } = storeToRefs(useCurrenciesStore());
const linkedGroup = useLinkedCurrencyGroup();

const catalogueNames = computed(() => new Map(systemCurrencies.value.map((item) => [item.code, item.currency])));

const toOption = ({ code, currency }: CurrencyListItem): Option => {
  const fallbackName = currency || catalogueNames.value.get(code) || '';
  const resolved = getCurrencyName({ code, fallbackName });
  const name = resolved === code ? '' : resolved;
  return { value: code, code, name, label: name ? `${code} - ${name}` : code };
};

const options = computed<Option[]>(() => [
  ...props.leadingOptions.map((option) => ({ value: option.value, code: null, name: '', label: option.label })),
  ...props.currencies.map(toOption),
]);

const pinnedGroup = computed<SelectPinnedGroup<Option> | undefined>(() => {
  if (!props.groupLinked) return undefined;
  const group = linkedGroup.value;
  return {
    ...group,
    isPinned: (option) => option.code !== null && group.isPinned({ code: option.code }),
    isLeading: (option) => !option.code,
  };
});

const selected = computed<Option | null>({
  get: () => {
    if (!model.value) return null;
    return options.value.find((option) => option.value === model.value) ?? toOption({ code: model.value });
  },
  set: (option) => {
    // SelectField emits null for a key it can't resolve; only a clearable field may store that.
    if (!option && !props.clearable) return;
    model.value = (option?.value ?? null) as TValue;
  },
});
</script>

<template>
  <DefineHighlight v-slot="{ parts }">
    {{ parts.before
    }}<mark v-if="parts.match" class="bg-primary/30 text-foreground rounded-[3px]">{{ parts.match }}</mark
    >{{ parts.after }}
  </DefineHighlight>

  <SelectField
    v-bind="$attrs"
    v-model="selected"
    :values="options"
    value-key="value"
    label-key="label"
    with-search
    :search-keys="['value', 'name']"
    :pinned-group="pinnedGroup"
    :label="label"
    :placeholder="placeholder"
    :error-message="errorMessage"
    :disabled="disabled"
    :required="required"
    :clearable="clearable"
    :size="size"
    :trigger-class="triggerClass"
    :trigger-aria-label="triggerAriaLabel"
    content-class="min-w-64"
  >
    <template #trigger="{ item }">
      <span class="flex min-w-0 items-center gap-2">
        <template v-if="item.code">
          <CurrencyIcon :code="item.code" />
          <span class="font-semibold">{{ item.code }}</span>
          <span v-if="!compact && item.name" class="text-muted-foreground truncate">{{ item.name }}</span>
        </template>
        <span v-else class="truncate">{{ item.label }}</span>
      </span>
    </template>

    <template #item="{ item, query }">
      <span v-if="item.code" class="flex min-w-0 items-center gap-3">
        <CurrencyIcon :code="item.code" />
        <span class="min-w-12 shrink-0 font-semibold">
          <Highlight :parts="splitMatch({ text: item.code, query })" />
        </span>
        <span class="text-muted-foreground min-w-0 flex-1 truncate">
          <Highlight :parts="splitMatch({ text: item.name, query })" />
        </span>
        <slot name="item-trailing" :code="item.code" />
      </span>
      <span v-else class="truncate">
        <Highlight :parts="splitMatch({ text: item.label, query })" />
      </span>
    </template>

    <template v-if="$slots['select-bottom-content']" #select-bottom-content>
      <slot name="select-bottom-content" />
    </template>
  </SelectField>
</template>
