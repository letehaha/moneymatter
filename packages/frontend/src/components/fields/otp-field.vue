<template>
  <div ref="rootRef">
    <OTPInput
      v-slot="{ slots }"
      :model-value="model"
      :maxlength="OTP_LENGTH"
      :pattern="REGEXP_ONLY_DIGITS"
      :paste-transformer="digitsOnly"
      :disabled="disabled"
      :aria-label="label"
      :aria-invalid="!!errorMessage"
      :container-class="cn('flex w-fit', centered && 'mx-auto', disabled && 'opacity-50')"
      class="disabled:cursor-not-allowed"
      @update:model-value="model = $event ?? ''"
    >
      <div
        v-for="(slot, index) in slots"
        :key="index"
        data-testid="otp-cell"
        :class="
          cn(
            'border-input bg-input-background relative flex items-center justify-center border font-medium tabular-nums',
            index === 0 ? 'rounded-l-md' : '-ml-px',
            index === OTP_LENGTH - 1 && 'rounded-r-md',
            controlHeight[size],
            CELL_SIZE[size],
            errorMessage && 'border-destructive-text',
            slot.isActive && 'ring-ring/25 z-10 ring-[3px]',
          )
        "
      >
        {{ slot.char }}
        <span v-if="slot.hasFakeCaret" class="bg-foreground h-5 w-px animate-pulse" aria-hidden="true" />
      </div>
    </OTPInput>
    <FieldError :error-message="errorMessage" :class="cn('ml-0', centered && 'text-center')" />
  </div>
</template>

<script lang="ts">
export const OTP_LENGTH = 6;
</script>

<script lang="ts" setup>
import { controlHeight } from '@/components/lib/ui/control-size';
import { cn } from '@/lib/utils';
import { onMounted, ref, watch } from 'vue';
import { OTPInput, REGEXP_ONLY_DIGITS } from 'vue-input-otp';

import FieldError from './components/field-error.vue';

const CELL_SIZE = { default: 'w-10 text-base', lg: 'w-11 text-lg' };

const props = withDefaults(
  defineProps<{
    /** Read to screen readers; the visible label is the heading or text next to the field. */
    label: string;
    size?: keyof typeof CELL_SIZE;
    centered?: boolean;
    autofocus?: boolean;
    disabled?: boolean;
    errorMessage?: string | null;
  }>(),
  { size: 'default' },
);

const model = defineModel<string>({ required: true });

// A code copied as "123 456" or "123-456" still pastes whole.
const digitsOnly = (pasted: string | undefined) => (pasted ?? '').replace(/\D/g, '');

const rootRef = ref<HTMLElement | null>(null);
const focusIfAllowed = () => {
  if (props.autofocus && !props.disabled) rootRef.value?.querySelector('input')?.focus();
};
onMounted(focusIfAllowed);
// A disabled input cannot hold focus. `post`: the input is still disabled before the DOM update.
watch(() => props.disabled, focusIfAllowed, { flush: 'post' });
</script>
