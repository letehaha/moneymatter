<template>
  <div class="flex items-center justify-between gap-2 rounded-md px-2 py-2">
    <IncludePlannedLabel
      :id="labelId"
      class="max-w-45"
      :label="label"
      :tooltip="tooltip ?? $t('dashboard.widgets.common.includePlannedTooltip')"
    />
    <Switch
      class="shrink-0"
      :model-value="modelValue ?? includePlanned"
      :disabled="isSaving"
      :aria-labelledby="labelId"
      :data-testid="`${testIdPrefix}-include-planned-switch`"
      v-bind="$attrs"
      @update:model-value="onToggle"
    />
  </div>
</template>

<script lang="ts" setup>
import { Switch } from '@/components/lib/ui/switch';
import { useIncludePlannedConfig } from '@/components/widgets/use-include-planned-config';
import { useId } from 'vue';

import IncludePlannedLabel from './include-planned-label.vue';

// Attributes (`disabled`, `aria-describedby`, `data-testid`) go to the switch, not the row.
defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** Namespaces the data-testid so two widgets on one page stay addressable. */
    testIdPrefix: string;
    defaultValue?: boolean;
    /** When set, the parent owns the value and persists `update:modelValue` itself. */
    modelValue?: boolean;
    label?: string;
    tooltip?: string;
  }>(),
  { defaultValue: true, modelValue: undefined, label: undefined, tooltip: undefined },
);

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

const labelId = useId();
const { includePlanned, setIncludePlanned, isSaving } = useIncludePlannedConfig({ defaultValue: props.defaultValue });

const onToggle = async (value: boolean) => {
  if (props.modelValue === undefined) await setIncludePlanned({ value });
  else emit('update:modelValue', value);
};
</script>
