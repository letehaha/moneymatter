<template>
  <div class="flex flex-col">
    <IncludePlannedMenuItem
      :test-id-prefix="testIdPrefix"
      :model-value="includePlanned"
      :tooltip="plannedTooltip"
      :disabled="isDisabled"
      :aria-describedby="describedBy"
      @update:model-value="(value) => setIncludePlanned({ value })"
    />
    <IncludePlannedMenuItem
      :test-id-prefix="testIdPrefix"
      :model-value="includeRecurring"
      :label="$t('dashboard.widgets.common.includeRecurring')"
      :tooltip="recurringTooltip ?? $t('dashboard.widgets.common.includeRecurringTooltip')"
      :disabled="isDisabled"
      :aria-describedby="describedBy"
      :data-testid="`${testIdPrefix}-include-recurring-switch`"
      @update:model-value="(value) => setIncludeRecurring({ value })"
    />
    <p v-if="isForcedGlobally" :id="hintId" class="text-muted-foreground px-2 pb-2 text-xs">
      {{ $t('dashboard.widgets.common.scheduledForcedHint') }}
    </p>
  </div>
</template>

<script lang="ts" setup>
import { useScheduledConfig } from '@/components/widgets/use-include-planned-config';
import { computed, useId } from 'vue';

import IncludePlannedMenuItem from './include-planned-menu-item.vue';

const props = withDefaults(
  defineProps<{
    /** Namespaces the data-testid so two widgets on one page stay addressable. */
    testIdPrefix: string;
    recurringDefault?: boolean;
    plannedTooltip?: string;
    recurringTooltip?: string;
  }>(),
  { recurringDefault: false, plannedTooltip: undefined, recurringTooltip: undefined },
);

const { includePlanned, includeRecurring, isForcedGlobally, isSaving, setIncludePlanned, setIncludeRecurring } =
  useScheduledConfig({ recurringDefault: props.recurringDefault });

const hintId = useId();
const isDisabled = computed(() => isForcedGlobally.value || isSaving.value);
const describedBy = computed(() => (isForcedGlobally.value ? hintId : undefined));
</script>
