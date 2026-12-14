<script setup lang="ts">
import { Card } from '@/components/lib/ui/card';
import { useTransactionAutomations } from '@/composable/data-queries/transaction-automations';
import ApplyToHistoryDialog from '@/pages/automations/components/apply-to-history-dialog.vue';
import OptimizationIllustration, {
  type OptimizationKind,
} from '@/pages/optimizations/components/optimization-illustration.vue';
import { ROUTES_NAMES } from '@/routes';
import { ref } from 'vue';
import { useRouter } from 'vue-router';

const router = useRouter();
const { list: automations, isLoading, isError } = useTransactionAutomations();

const isApplyOpen = ref(false);

interface OptimizationCard {
  kind: OptimizationKind;
  titleKey: string;
  descriptionKey: string;
  onClick: () => void;
}

const optimizations: OptimizationCard[] = [
  {
    kind: 'transfers',
    titleKey: 'optimizations.cards.transfers.title',
    descriptionKey: 'optimizations.cards.transfers.description',
    onClick: () => {
      router.push({ name: ROUTES_NAMES.optimizationsTransfers });
    },
  },
  {
    kind: 'aiCategorization',
    titleKey: 'optimizations.cards.aiCategorization.title',
    descriptionKey: 'optimizations.cards.aiCategorization.description',
    onClick: () => {
      router.push({ name: ROUTES_NAMES.optimizationsAiCategorization });
    },
  },
  {
    kind: 'reconciliation',
    titleKey: 'optimizations.cards.reconciliation.title',
    descriptionKey: 'optimizations.cards.reconciliation.description',
    onClick: () => {
      router.push({ name: ROUTES_NAMES.optimizationsReconciliation });
    },
  },
  {
    kind: 'applyRules',
    titleKey: 'optimizations.cards.applyRules.title',
    descriptionKey: 'optimizations.cards.applyRules.description',
    onClick: () => (isApplyOpen.value = true),
  },
];
</script>

<template>
  <div class="@container/optimizations flex flex-col gap-6 p-4 md:p-6">
    <div>
      <h1 class="text-2xl font-bold tracking-tight">
        {{ $t('optimizations.title') }}
      </h1>
      <p class="text-muted-foreground mt-1 text-sm">
        {{ $t('optimizations.landingDescription') }}
      </p>
    </div>

    <div class="grid grid-cols-1 gap-4 @3xl/optimizations:grid-cols-2">
      <Card
        v-for="item in optimizations"
        :key="item.titleKey"
        class="hover:border-primary/50 focus-visible:ring-ring/25 @container/tile cursor-pointer overflow-hidden transition-colors focus-visible:ring-[3px] focus-visible:outline-hidden"
        role="button"
        tabindex="0"
        @click="item.onClick()"
        @keydown.enter.self.prevent="item.onClick()"
        @keydown.space.self.prevent="item.onClick()"
      >
        <OptimizationIllustration :kind="item.kind" />
        <div class="px-5 pt-4 pb-5">
          <h3 class="font-semibold">{{ $t(item.titleKey) }}</h3>
          <p class="text-muted-foreground mt-1 text-sm">
            {{ $t(item.descriptionKey) }}
          </p>
        </div>
      </Card>
    </div>

    <ApplyToHistoryDialog
      v-if="isApplyOpen"
      v-model:open="isApplyOpen"
      :rule="null"
      :rules="automations"
      :rules-loading="isLoading"
      :rules-error="isError"
    />
  </div>
</template>
