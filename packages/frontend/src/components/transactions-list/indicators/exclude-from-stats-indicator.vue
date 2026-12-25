<template>
  <TooltipProvider v-if="transaction.excludeFromStats" :delay-duration="0">
    <Tooltip>
      <TooltipTrigger as-child>
        <div
          :class="
            cn(
              'flex shrink-0 items-center justify-center',
              compact ? 'size-4' : 'size-6 gap-0.5 rounded-sm border px-1 py-0.5 text-xs',
              'border-border text-muted-foreground',
            )
          "
          role="img"
          :aria-label="label"
        >
          <EyeOffIcon :class="compact ? 'size-3.5' : 'size-4'" />
        </div>
      </TooltipTrigger>
      <TooltipContent class="max-w-72">
        <p v-if="accountName" class="font-medium">{{ label }}</p>
        <p>{{ t('transactions.excludeFromStats.tooltip') }}</p>
      </TooltipContent>
    </Tooltip>
  </TooltipProvider>
</template>

<script lang="ts" setup>
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/lib/ui/tooltip';
import { cn } from '@/lib/utils';
import { TransactionModel } from '@bt/shared/types';
import { EyeOffIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();

const props = withDefaults(
  defineProps<{
    transaction: TransactionModel;
    /** Icon-only rendering. */
    compact?: boolean;
    /** Set on one side of a transfer, to say which side is excluded. */
    accountName?: string;
  }>(),
  { compact: false, accountName: undefined },
);

const label = computed(() =>
  props.accountName
    ? t('transactions.excludeFromStats.sideTooltip', { account: props.accountName })
    : t('transactions.excludeFromStats.label'),
);
</script>
