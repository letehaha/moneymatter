<script setup lang="ts">
import { THEME_PRESETS, type ThemeMode, themeSwatch } from '@/common/utils/theme-palette';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
} from '@/components/lib/ui/select';
import { COLOR_THEME_PRESETS, type ColorThemeId, type CustomColorTheme } from '@bt/shared/types';
import { PencilIcon, PlusIcon } from '@lucide/vue';
import { computed } from 'vue';

const CREATE_VALUE = '__create';

const props = defineProps<{
  modelValue: ColorThemeId;
  custom: CustomColorTheme | undefined;
  /** Which mode's accent the dots show. */
  mode: ThemeMode;
  ariaLabelledby?: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: ColorThemeId];
  editCustom: [];
}>();

const options = computed(() =>
  COLOR_THEME_PRESETS.map((id) => ({ id, color: themeSwatch({ theme: THEME_PRESETS[id], mode: props.mode }) })),
);
const customColor = computed(() => (props.custom ? themeSwatch({ theme: props.custom, mode: props.mode }) : undefined));
const selectedColor = computed(() =>
  props.modelValue === 'custom' ? customColor.value : options.value.find((o) => o.id === props.modelValue)?.color,
);

const onUpdate = (value: unknown) => {
  if (value === CREATE_VALUE) emit('editCustom');
  else emit('update:modelValue', value as ColorThemeId);
};
</script>

<template>
  <Select :model-value="modelValue" @update:model-value="onUpdate">
    <SelectTrigger class="w-56" :aria-labelledby="ariaLabelledby">
      <span class="flex items-center gap-2">
        <span class="size-3.5 shrink-0 rounded-full" :style="{ backgroundColor: selectedColor }" />
        {{ $t(`settings.appearance.colorTheme.names.${modelValue}`) }}
      </span>
    </SelectTrigger>
    <SelectContent>
      <SelectGroup>
        <SelectLabel class="text-muted-foreground text-xs">{{
          $t('settings.appearance.colorTheme.yourTheme')
        }}</SelectLabel>
        <SelectItem v-if="custom" value="custom">
          <span class="flex items-center gap-2">
            <span class="size-3.5 shrink-0 rounded-full" :style="{ backgroundColor: customColor }" />
            {{ $t('settings.appearance.colorTheme.names.custom') }}
          </span>
        </SelectItem>
        <SelectItem :value="CREATE_VALUE">
          <span class="flex items-center gap-2">
            <component :is="custom ? PencilIcon : PlusIcon" class="size-3.5" />
            {{
              custom
                ? $t('settings.appearance.colorTheme.editCustom')
                : $t('settings.appearance.colorTheme.createCustom')
            }}
          </span>
        </SelectItem>
      </SelectGroup>
      <SelectSeparator />
      <SelectGroup>
        <SelectLabel class="text-muted-foreground text-xs">{{
          $t('settings.appearance.colorTheme.featured')
        }}</SelectLabel>
        <SelectItem v-for="option in options" :key="option.id" :value="option.id">
          <span class="flex items-center gap-2">
            <span class="size-3.5 shrink-0 rounded-full" :style="{ backgroundColor: option.color }" />
            {{ $t(`settings.appearance.colorTheme.names.${option.id}`) }}
          </span>
        </SelectItem>
      </SelectGroup>
    </SelectContent>
  </Select>
</template>
