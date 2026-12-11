<template>
  <div
    :class="{
      'input-field--error': errorMessage,
      'input-field--disabled': disabled,
      relative: errorPlacement === 'absolute',
    }"
    class="input-field"
  >
    <FieldLabel :label="label" :only-template="nonLabelWrapper">
      <template v-if="$slots['label-after']" #label-after>
        <slot name="label-after" />
      </template>
      <template #label-right>
        <template v-if="$slots['label-right']">
          <slot name="label-right" />
        </template>
      </template>

      <div class="relative">
        <template v-if="$slots.iconLeading">
          <div :class="['absolute top-0 left-0 flex h-full items-center px-4', leadingIconCssClass]">
            <slot name="iconLeading" />
          </div>
        </template>

        <input
          v-bind="computedAttrs"
          ref="inputFieldRef"
          :type="isNumber ? 'text' : type"
          :value="displayValue"
          :style="inputFieldStyles"
          :disabled="disabled"
          :tabindex="tabindex"
          :placeholder="placeholder"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          spellcheck="false"
          :class="
            cn(
              'border-input bg-input-background placeholder:text-muted-foreground focus-visible:ring-ring/25 flex w-full rounded-md border px-3 py-2 text-sm file:border-0 file:bg-transparent file:text-sm file:font-medium focus-visible:ring-[3px] focus-visible:outline-hidden disabled:cursor-not-allowed disabled:opacity-50',
              $slots.iconTrailing && 'pr-12',
              $slots.iconLeading && 'pl-10',
              controlHeight[size],
              (computedAttrs.class as string) ?? '',
            )
          "
        />

        <template v-if="$slots.iconTrailing">
          <div :class="cn('absolute top-0 right-0 flex h-full items-center px-6', trailingIconCssClass)">
            <slot name="iconTrailing" />
          </div>
        </template>
      </div>
    </FieldLabel>

    <template v-if="$slots.subLabel">
      <div class="absolute top-0 right-0 text-base font-normal [&_a]:text-white [&_a]:no-underline">
        <slot name="subLabel" />
      </div>
    </template>

    <div v-if="errorPlacement === 'absolute'" class="absolute top-full left-0 w-full">
      <FieldError :error-message="errorMessage" />
    </div>
    <FieldError v-else :error-message="errorMessage" />
  </div>
</template>

<script lang="ts" setup>
import { type ControlSize, controlHeight } from '@/components/lib/ui/control-size';
import { cn } from '@/lib/utils';
import { HTMLAttributes, computed, onMounted, ref, useAttrs, watch } from 'vue';

import FieldError from './components/field-error.vue';
import FieldLabel from './components/field-label.vue';
import { limitAmountDecimals, limitDecimalDigits, normalizeNumberInput } from './utils/formatted-amount';

enum MODEL_EVENTS {
  input = 'update:modelValue',
}

const props = withDefaults(
  defineProps<{
    label?: string;
    modelValue?: string | number | null;
    type?: string;
    disabled?: boolean;
    tabindex?: string;
    errorMessage?: string;
    /** `absolute` keeps the field's height fixed while the message shows; the parent must leave room below. */
    errorPlacement?: 'inline' | 'absolute';
    inputFieldStyles?: HTMLAttributes['style'];
    onlyPositive?: boolean;
    /**
     * Caps the decimals a `number` input keeps (the amount's currency decimals): digits typed or
     * pasted past the cap are dropped, and 0 drops the decimal point as well. A model value with more
     * digits is kept for the form to reject. Unset keeps any precision.
     */
    decimals?: number;
    autofocus?: boolean;
    trailingIconCssClass?: string;
    leadingIconCssClass?: string;
    placeholder?: string;
    /**
     * Wraps the field in a `div` instead of a `label`. Needed when `label-right` holds a clickable
     * control: it precedes the input in tree order, so a `label` would send every click to it.
     */
    nonLabelWrapper?: boolean;
    size?: ControlSize;
  }>(),
  { size: 'default' },
);

const emits = defineEmits<{
  (e: MODEL_EVENTS.input, payload: string | number | null): void;
}>();

defineSlots<{
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  'label-right'(): any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  'label-after'(): any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  subLabel(): any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  iconTrailing(): any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  iconLeading(): any;
}>();
const attrs = useAttrs();
const isNumber = computed(() => props.type === 'number');

// The typed text of a number input, kept while it still reads as the model: a Number
// round-trip would lose "1234.", "1234.0", a lone "-", or turn 0.0000001 into "1e-7".
const rawNumberInput = ref<string>('');

const toFiniteNumber = ({ raw }: { raw: string }): number | null => {
  if (raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
};

const rawMatchesModel = (): boolean =>
  toFiniteNumber({ raw: rawNumberInput.value }) === toFiniteNumber({ raw: String(props.modelValue ?? '') });

// A parent may ignore the null of an empty or lone "-" field to keep its last value; the text stays as typed.
const displayValue = computed(() => {
  if (isNumber.value && (rawMatchesModel() || toFiniteNumber({ raw: rawNumberInput.value }) === null)) {
    return rawNumberInput.value;
  }
  return props.modelValue ?? '';
});

watch(
  () => props.modelValue,
  (newValue) => {
    if (isNumber.value && !rawMatchesModel()) {
      rawNumberInput.value = newValue != null ? String(newValue) : '';
    }
  },
  { immediate: true },
);

const limitDecimals = ({ raw }: { raw: string }): string => {
  if (props.decimals === undefined) return raw;
  // Pasted exponent notation ("1.5e3") is capped on its value, then shown as a plain number.
  if (/e/i.test(raw)) {
    const value = Number(raw);
    return Number.isFinite(value) ? String(limitAmountDecimals({ value, decimals: props.decimals })) : raw;
  }
  return limitDecimalDigits({ raw, decimals: props.decimals });
};

const onInput = (event: Event) => {
  const target = event.target as HTMLInputElement;

  if (props.disabled) return;

  if (isNumber.value) {
    const allowNegative = !props.onlyPositive;
    const isPaste =
      (event as InputEvent).inputType?.startsWith('insertFrom') ||
      target.value.length - rawNumberInput.value.length > 1;
    const limited = limitDecimals({
      raw: normalizeNumberInput({ raw: target.value, allowNegative, detectGroups: isPaste }),
    });
    if (limited !== target.value) {
      const beforeCaret = target.value.slice(0, target.selectionStart ?? target.value.length);
      const caret = Math.min(
        normalizeNumberInput({ raw: beforeCaret, allowNegative, detectGroups: false }).length,
        limited.length,
      );
      target.value = limited;
      target.setSelectionRange(caret, caret);
    }
    rawNumberInput.value = limited;
    const numValue = toFiniteNumber({ raw: limited });
    if (props.modelValue === numValue) return;
    emits(MODEL_EVENTS.input, numValue);
  } else {
    const value: string = target.value;
    if (props.modelValue === value) return;
    emits(MODEL_EVENTS.input, value);
  }
};

const onKeypress = (event: KeyboardEvent) => {
  if (props.disabled) return;

  if (isNumber.value) {
    // Prevent scientific notation (e.g., 1e5)
    if (event.key === 'e' || event.key === 'E') {
      event.preventDefault();
    }
    // A whole-number currency has no decimal point to type.
    if (props.decimals === 0 && (event.key === '.' || event.key === ',')) {
      event.preventDefault();
    }
  }
  if (props.onlyPositive) {
    // Prevent negative numbers
    if (['-', '+', '='].includes(event.key)) {
      event.preventDefault();
    }
  }
};

const computedAttrs = computed(() => ({
  ...(isNumber.value && { 'data-type': 'number', ...(props.onlyPositive && { inputmode: 'decimal' as const }) }),
  ...attrs,
  class: attrs.class,
  onInput,
  onkeypress: onKeypress,
}));

const inputFieldRef = ref<HTMLInputElement | null>(null);
onMounted(() => {
  if (props.autofocus) {
    inputFieldRef.value!.focus();
  }
});

defineExpose({
  focus: () => inputFieldRef.value?.focus(),
  select: () => inputFieldRef.value?.select(),
});
</script>
