<script setup lang="ts">
import BrandLogo from '@/components/common/brand-logo.vue';
import {
  SAMPLE_BANKS,
  SAMPLE_RECORDS,
  SAMPLE_TRANSFER_AMOUNT,
  type SampleBrand,
} from '@/components/feature-tour/sample-data';
import { useFormatCurrency } from '@/composable/formatters';
import { cn } from '@/lib/utils';
import { ArrowRightIcon, CheckIcon, CircleHelpIcon, ZapIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

export type OptimizationKind = 'transfers' | 'aiCategorization' | 'reconciliation' | 'applyRules';

interface Chip {
  label?: string;
  dotClass?: string;
  class?: string;
}

interface Row {
  key: string;
  brands: SampleBrand[];
  amount?: number;
  chip?: Chip;
  isPending?: boolean;
  isResolved?: boolean;
  isRemoved?: boolean;
}

interface RuleCondition extends Chip {
  key: string;
  brand?: SampleBrand;
}

interface Scene {
  rule?: { conditions: RuleCondition[]; chip: Chip };
  before: Row[];
  after: Row[];
}

const props = defineProps<{ kind: OptimizationKind }>();

const { t } = useI18n();
const { formatBaseCurrency } = useFormatCurrency();

const RULE_AMOUNTS = [3200, 3150];
const RULE_AMOUNT_THRESHOLD = 3000;

const UNCATEGORIZED: Chip = { class: 'text-muted-foreground border border-dashed' };

const categoryChip = ({ key, dotClass }: { key: string; dotClass: string }): Chip => ({
  label: t(`optimizations.illustration.categories.${key}`),
  dotClass,
  class: 'bg-muted',
});

const AI_SAMPLES = [
  { name: 'Lidl', category: { key: 'groceries', dotClass: 'bg-tile-green' } },
  { name: 'Shell', category: { key: 'fuel', dotClass: 'bg-tile-orange' } },
  { name: 'Uber', category: { key: 'taxi', dotClass: 'bg-tile-blue' } },
];

const recordByName = ({ name }: { name: string }) => SAMPLE_RECORDS.find((record) => record.name === name)!;

const transferFrom = SAMPLE_BANKS[0]!;
const transferTo = SAMPLE_BANKS[1]!;
const ruleAccount = SAMPLE_BANKS[2]!;

const scenes: Record<OptimizationKind, () => Scene> = {
  transfers: () => ({
    before: [
      {
        key: 'from',
        brands: [transferFrom],
        amount: -SAMPLE_TRANSFER_AMOUNT,
        chip: {
          label: t('optimizations.illustration.expense'),
          class: 'text-app-expense-color bg-app-expense-color/15',
        },
      },
      {
        key: 'to',
        brands: [transferTo],
        amount: SAMPLE_TRANSFER_AMOUNT,
        chip: {
          label: t('optimizations.illustration.income'),
          class: 'text-app-income-color bg-app-income-color/15',
        },
      },
    ],
    after: [
      {
        key: 'transfer',
        brands: [transferFrom, transferTo],
        chip: {
          label: t('optimizations.illustration.transfer'),
          class: 'text-app-transfer-color bg-app-transfer-color/15',
        },
      },
    ],
  }),
  aiCategorization: () => {
    const samples = AI_SAMPLES.map((sample) => ({ record: recordByName(sample), chip: categoryChip(sample.category) }));
    return {
      before: samples.map(({ record }) => ({
        key: record.name,
        brands: [record],
        amount: record.amount,
        chip: UNCATEGORIZED,
      })),
      after: samples.map(({ record, chip }) => ({
        key: record.name,
        brands: [record],
        amount: record.amount,
        chip,
      })),
    };
  },
  reconciliation: () => {
    const uber = recordByName({ name: 'Uber' });
    const shell = recordByName({ name: 'Shell' });
    return {
      before: [
        { key: 'booked', brands: [uber], amount: uber.amount },
        {
          key: 'duplicate',
          brands: [uber],
          amount: uber.amount,
          chip: {
            label: t('optimizations.illustration.duplicate'),
            class: 'text-destructive-text bg-destructive/15',
          },
        },
        {
          key: 'pending',
          brands: [shell],
          amount: shell.amount,
          isPending: true,
          chip: { label: t('optimizations.illustration.pending'), class: 'text-muted-foreground bg-muted' },
        },
      ],
      after: [
        { key: 'booked', brands: [uber], amount: uber.amount, isResolved: true },
        {
          key: 'removed',
          brands: [shell],
          amount: shell.amount,
          isRemoved: true,
          chip: { label: t('optimizations.illustration.removed'), class: 'text-muted-foreground bg-muted' },
        },
      ],
    };
  },
  applyRules: () => {
    const record = recordByName({ name: 'Acme Inc.' });
    const chip = categoryChip({ key: 'salary', dotClass: 'bg-tile-yellow' });
    return {
      rule: {
        conditions: [
          { key: 'account', brand: ruleAccount, label: ruleAccount.name, class: 'bg-muted' },
          {
            key: 'type',
            label: t('optimizations.illustration.income'),
            class: 'text-app-income-color bg-app-income-color/15',
          },
          {
            key: 'amount',
            label: t('optimizations.illustration.amountOver', {
              amount: formatBaseCurrency(RULE_AMOUNT_THRESHOLD, { fractionDigits: 0, revealed: true }),
            }),
            class: 'bg-muted',
          },
        ],
        chip,
      },
      before: RULE_AMOUNTS.map((amount) => ({ key: String(amount), brands: [record], amount, chip: UNCATEGORIZED })),
      after: RULE_AMOUNTS.map((amount) => ({ key: String(amount), brands: [record], amount, chip })),
    };
  },
};

const scene = computed(() => scenes[props.kind]());

const columns = computed(() => [
  { key: 'before', isAfter: false, label: t('optimizations.illustration.before'), rows: scene.value.before },
  { key: 'after', isAfter: true, label: t('optimizations.illustration.after'), rows: scene.value.after },
]);

const chipClass = ({ chip }: { chip: Chip }) =>
  cn('flex min-w-0 items-center gap-1 rounded-full px-1.5 leading-5 font-semibold', chip.class);
</script>

<template>
  <div class="bg-background flex h-36 flex-col items-center justify-center gap-2 border-b px-3" aria-hidden="true">
    <div
      v-if="scene.rule"
      class="bg-card flex max-w-full min-w-0 items-center gap-1 rounded-full border py-0.5 pr-1 pl-2 text-xs"
    >
      <ZapIcon class="text-primary-text size-3.5 shrink-0" />
      <span v-for="condition in scene.rule.conditions" :key="condition.key" :class="chipClass({ chip: condition })">
        <BrandLogo
          v-if="condition.brand"
          :domain="condition.brand.domain"
          :name="condition.brand.name"
          class="size-4 shrink-0 rounded"
        />
        <span :class="cn('truncate', condition.brand && 'hidden @lg/tile:block')">{{ condition.label }}</span>
      </span>
      <ArrowRightIcon class="text-muted-foreground size-3 shrink-0" />
      <span :class="chipClass({ chip: scene.rule.chip })">
        <span :class="cn('size-2 shrink-0 rounded-full', scene.rule.chip.dotClass)" />
        <span class="truncate">{{ scene.rule.chip.label }}</span>
      </span>
    </div>

    <div class="flex w-full items-start justify-center gap-2">
      <template v-for="column in columns" :key="column.key">
        <div v-if="column.isAfter" class="flex shrink-0 flex-col gap-1 self-stretch">
          <span class="h-4" />
          <div class="flex flex-1 items-center">
            <ArrowRightIcon class="text-primary-text size-4" />
          </div>
        </div>
        <div class="flex max-w-64 min-w-0 flex-1 flex-col gap-1">
          <span
            :class="
              cn(
                'text-xs font-bold tracking-wider uppercase',
                column.isAfter ? 'text-primary-text' : 'text-muted-foreground',
              )
            "
          >
            {{ column.label }}
          </span>
          <div
            v-for="row in column.rows"
            :key="row.key"
            :class="
              cn(
                'bg-card flex min-w-0 items-center gap-1.5 rounded-lg border py-1 pr-2 pl-1 text-xs',
                row.isPending && 'border-dashed opacity-60',
                row.isRemoved && 'opacity-50',
              )
            "
          >
            <template v-for="(brand, brandIndex) in row.brands" :key="brand.name">
              <ArrowRightIcon v-if="brandIndex > 0" class="text-muted-foreground size-3 shrink-0" />
              <BrandLogo :domain="brand.domain" :name="brand.name" class="size-5 shrink-0 rounded-md" />
              <span
                :class="cn('hidden min-w-0 truncate font-semibold @lg/tile:block', row.isRemoved && 'line-through')"
              >
                {{ brand.name }}
              </span>
            </template>
            <span v-if="row.chip" :class="chipClass({ chip: row.chip })">
              <span v-if="row.chip.dotClass" :class="cn('size-2 shrink-0 rounded-full', row.chip.dotClass)" />
              <span v-if="row.chip.label" class="truncate">{{ row.chip.label }}</span>
              <CircleHelpIcon v-else class="my-0.5 size-3.5" />
            </span>
            <CheckIcon v-if="row.isResolved" class="text-success-text size-3.5 shrink-0" />
            <span
              v-if="row.amount !== undefined"
              :class="cn('ml-auto shrink-0 font-medium tabular-nums', row.isRemoved && 'line-through')"
            >
              {{ formatBaseCurrency(row.amount, { revealed: true }) }}
            </span>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>
