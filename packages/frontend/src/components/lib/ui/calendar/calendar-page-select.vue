<script setup lang="ts">
import SelectField from '@/components/fields/select-field.vue';
import { Button } from '@/components/lib/ui/button';
import * as Drawer from '@/components/lib/ui/drawer';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { cn } from '@/lib/utils';
import { CheckIcon, ChevronDownIcon } from '@lucide/vue';
import { ListboxContent, ListboxItem, ListboxItemIndicator, ListboxRoot } from 'reka-ui';
import { ref } from 'vue';

interface PageOption {
  value: number;
  label: string;
  /** Two-digit number shown before the label in the list. */
  number?: string;
}

defineProps<{
  modelValue: PageOption;
  options: PageOption[];
  /** Never visible: names the control for screen readers. */
  title: string;
  withSearch?: boolean;
}>();

const emit = defineEmits<{ 'update:modelValue': [option: PageOption] }>();

// The number is a pseudo-element because typing in a list matches the option's text, which must start with the label.
const LABEL_CLASS =
  'data-number:before:text-muted-foreground data-number:before:mr-3 data-number:before:tabular-nums data-number:before:content-[attr(data-number)]';

const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);
const isDrawerOpen = ref(false);

const pickInDrawer = ({ option }: { option: PageOption }) => {
  isDrawerOpen.value = false;
  emit('update:modelValue', option);
};
</script>

<template>
  <div>
    <Drawer.Drawer v-if="isMobile" v-model:open="isDrawerOpen">
      <Drawer.DrawerTrigger as-child>
        <Button
          type="button"
          variant="field"
          size="xs"
          class="w-full justify-between px-2 text-sm"
          :aria-label="`${title}: ${modelValue.label}`"
        >
          <span class="truncate capitalize">{{ modelValue.label }}</span>
          <ChevronDownIcon class="size-4 shrink-0 opacity-50" />
        </Button>
      </Drawer.DrawerTrigger>

      <Drawer.DrawerContent class="px-2 pb-4">
        <Drawer.DrawerTitle class="sr-only">{{ title }}</Drawer.DrawerTitle>
        <ListboxRoot :model-value="modelValue" by="value">
          <ScrollArea class="mt-4" viewport-class="max-h-[50dvh]">
            <ListboxContent :aria-label="title">
              <!-- The list scrolls its checked row into view on open; the scroll margin keeps rows visible on both sides of it. -->
              <ListboxItem
                v-for="option in options"
                :key="option.value"
                :value="option"
                class="data-highlighted:bg-hover flex h-11 scroll-my-36 items-center justify-between rounded-md px-3 text-base outline-none data-[state=checked]:font-medium"
                @select.prevent="pickInDrawer({ option })"
              >
                <span :data-number="option.number" :class="cn(LABEL_CLASS, 'capitalize')">{{ option.label }}</span>
                <ListboxItemIndicator>
                  <CheckIcon class="text-primary-text size-4" />
                </ListboxItemIndicator>
              </ListboxItem>
            </ListboxContent>
          </ScrollArea>
        </ListboxRoot>
      </Drawer.DrawerContent>
    </Drawer.Drawer>

    <SelectField
      v-else
      :model-value="modelValue"
      :values="options"
      :trigger-aria-label="`${title}: ${modelValue.label}`"
      :with-search="withSearch"
      size="xs"
      trigger-class="px-2 capitalize"
      content-class="capitalize"
      @update:model-value="(option) => option && emit('update:modelValue', option)"
    >
      <template #item="{ item, label }">
        <span :data-number="item.number" :class="LABEL_CLASS">{{ label }}</span>
      </template>
    </SelectField>
  </div>
</template>
