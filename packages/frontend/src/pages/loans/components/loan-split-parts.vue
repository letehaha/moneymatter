<template>
  <DesktopOnlyTooltip side="left">
    <span class="text-muted-foreground flex items-center justify-end gap-3 text-xs whitespace-nowrap tabular-nums">
      <span v-for="part in parts" :key="part.key" class="flex items-center gap-1.5">
        <span :class="cn('size-1.5 rounded-full', part.dotClass)" aria-hidden="true" />
        <span class="sr-only">{{ part.label }}</span>
        {{ formatMoney(part.amount) }}
      </span>
      <slot />
    </span>
    <template #content>
      <span class="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-xs tabular-nums">
        <template v-for="part in parts" :key="part.key">
          <span class="flex items-center gap-1.5">
            <span :class="cn('size-1.5 rounded-full', part.dotClass)" aria-hidden="true" />
            {{ part.label }}
          </span>
          <span class="text-right">{{ formatMoney(part.amount) }}</span>
        </template>
      </span>
    </template>
  </DesktopOnlyTooltip>
</template>

<script setup lang="ts">
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useFormatCurrency } from '@/composable/formatters';
import { cn } from '@/lib/utils';
import { computed } from 'vue';

const props = defineProps<{
  /** Interest and other are null while the payment isn't split into interest. */
  split: { principal: number; interest: number | null; other: number | null };
  currencyCode: string;
  labels: { principal: string; interest: string; other: string };
}>();

const { formatAmountByCurrencyCode } = useFormatCurrency();

const formatMoney = (amount: number) => formatAmountByCurrencyCode({ amount, currencyCode: props.currencyCode });

const parts = computed(() => {
  const { principal, interest, other } = props.split;
  const { labels } = props;
  return [
    { key: 'principal', label: labels.principal, dotClass: 'bg-loan-principal', amount: principal },
    ...(interest === null || other === null
      ? []
      : [
          { key: 'interest', label: labels.interest, dotClass: 'bg-loan-interest', amount: interest },
          { key: 'other', label: labels.other, dotClass: 'bg-loan-charges', amount: other },
        ]),
  ];
});
</script>
