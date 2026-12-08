<script setup lang="ts">
import Button from '@/components/lib/ui/button/Button.vue';
import { cn } from '@/lib/utils';
import { computed } from 'vue';

const props = defineProps<{
  modelValue: string;
  swatches: string[];
  label: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const isCustomPick = computed(() => !props.swatches.includes(props.modelValue.toLowerCase()));

const ringClass = ({ selected }: { selected: boolean }) =>
  cn(
    'rounded-full ring-offset-2 ring-offset-(--color-dialog) transition-shadow',
    selected ? 'ring-primary ring-2' : 'hover:ring-border hover:ring-2',
  );
</script>

<template>
  <div role="radiogroup" :aria-label="label" class="-m-1 flex flex-wrap gap-3 p-1">
    <Button
      v-for="swatch in swatches"
      :key="swatch"
      variant="ghost"
      size="icon"
      role="radio"
      :aria-checked="modelValue.toLowerCase() === swatch"
      :aria-label="swatch"
      :class="cn(ringClass({ selected: modelValue.toLowerCase() === swatch }), 'hover:bg-transparent')"
      :style="{ backgroundColor: swatch }"
      @click="emit('update:modelValue', swatch)"
    />
    <label
      :class="
        cn(
          ringClass({ selected: isCustomPick }),
          'focus-within:ring-ring relative size-10 cursor-pointer focus-within:ring-2',
        )
      "
      :style="{
        background: isCustomPick
          ? modelValue
          : 'conic-gradient(#f43f5e, #f59e0b, #84cc16, #06b6d4, #6366f1, #d946ef, #f43f5e)',
      }"
    >
      <span class="sr-only">{{ $t('settings.appearance.colorTheme.dialog.pickAnyColor') }}</span>
      <input
        type="color"
        :value="modelValue"
        class="absolute inset-0 size-full cursor-pointer opacity-0"
        @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
      />
    </label>
  </div>
</template>
