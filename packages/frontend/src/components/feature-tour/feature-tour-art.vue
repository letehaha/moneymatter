<script setup lang="ts">
import BrandLogo from '@/components/common/brand-logo.vue';
import CategoryCircle from '@/components/common/category-circle.vue';
import { FIRE_WIDGET_ID, WIDGET_REGISTRY } from '@/components/widgets/widget-registry';
import { TONES } from '@/pages/auth/components/tones';
import PreviewWidget from '@/pages/auth/setup/preview/preview-widget.vue';
import { useCategoriesStore, useOnboardingStore } from '@/stores';
import { Icon } from '@iconify/vue';
import {
  ArrowRightIcon,
  CheckIcon,
  FileTextIcon,
  FlameIcon,
  HouseIcon,
  PlusIcon,
  RefreshCwIcon,
  RocketIcon,
  ScaleIcon,
  SparklesIcon,
  ZapIcon,
} from '@lucide/vue';
import { addYears, getYear } from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import {
  SAMPLE_BANKS,
  SAMPLE_BUDGETS,
  SAMPLE_FIRE,
  SAMPLE_GOALS,
  SAMPLE_HOLDINGS,
  SAMPLE_IMPORT_SOURCES,
  SAMPLE_INVESTMENTS_CHANGE,
  SAMPLE_LOANS,
  SAMPLE_MORTGAGE,
  SAMPLE_NET_WORTH,
  SAMPLE_RECORDS,
  SAMPLE_SPENDING,
  SAMPLE_SUBSCRIPTIONS,
  SAMPLE_TAGS,
  SAMPLE_TRANSFER_AMOUNT,
  type SampleSource,
} from './sample-data';
import type { FeatureSlideId } from './slides';

defineProps<{
  slideId: FeatureSlideId;
  format: (params: { amount: number }) => string;
}>();

const { n } = useI18n();
const { ownCategories } = storeToRefs(useCategoriesStore());
const { isBankLinkingHidden } = storeToRefs(useOnboardingStore());

const percent = ({ value, signed = false }: { value: number; signed?: boolean }) =>
  n(value, { style: 'percent', maximumFractionDigits: 1, signDisplay: signed ? 'exceptZero' : 'auto' });

const widgetName = ({ id }: { id: string }) => WIDGET_REGISTRY[id]?.name ?? '';

const categoriesByKey = computed(
  () => new Map(ownCategories.value.flatMap((category) => (category.key ? [[category.key, category] as const] : []))),
);

// A sample whose category the user removed (e.g. fuel without a vehicle) is left out.
const withCategory = <T extends { categoryKey: string }>({ items, limit }: { items: T[]; limit: number }) =>
  items
    .flatMap((item) => {
      const category = categoriesByKey.value.get(item.categoryKey);
      return category ? [{ ...item, category }] : [];
    })
    .slice(0, limit);

const records = computed(() => withCategory({ items: SAMPLE_RECORDS, limit: 4 }));
const expenseRecords = computed(() =>
  withCategory({ items: SAMPLE_RECORDS.filter((record) => record.amount < 0), limit: 3 }),
);
const budgets = computed(() => withCategory({ items: SAMPLE_BUDGETS, limit: 3 }));
const spending = computed(() => withCategory({ items: SAMPLE_SPENDING, limit: 4 }));
const categoryColors = computed(() => spending.value.map(({ category }) => category.color));
const ruleRecord = computed(() => records.value.find((record) => record.name === 'Uber') ?? records.value[0]);
const subscriptionsTotal = SAMPLE_SUBSCRIPTIONS.reduce((sum, item) => sum + item.amount, 0);
const holdingsTotal = SAMPLE_HOLDINGS.reduce((sum, item) => sum + item.value, 0);
const [transferFrom, transferTo, reconciled] = SAMPLE_BANKS;

const SOURCES_PER_KIND = 2;
const sources = computed<SampleSource[]>(() =>
  isBankLinkingHidden.value
    ? SAMPLE_IMPORT_SOURCES
    : [
        ...SAMPLE_BANKS.slice(0, SOURCES_PER_KIND).map(({ name, domain }) => ({ name, domain, isBank: true })),
        ...SAMPLE_IMPORT_SOURCES.slice(0, SOURCES_PER_KIND),
      ],
);

const fireYear = getYear(addYears(new Date(), SAMPLE_FIRE.yearsLeft));

const chipStyle = ({ color }: { color: string }) => ({ color, backgroundColor: `${color}26` });
const amountClass = ({ amount }: { amount: number }) =>
  amount > 0 ? 'text-app-income-color' : 'text-app-expense-color';
const progressWidth = ({ part, whole }: { part: number; whole: number }) => ({ width: `${(part / whole) * 100}%` });

const card = 'bg-card flex flex-col gap-1.5 overflow-hidden rounded-2xl border px-4 py-3 shadow-lg';
const cardTitle = 'text-muted-foreground truncate text-xs font-semibold';
const row = 'flex min-w-0 items-center gap-2.5 text-sm';
const chip = 'shrink-0 truncate rounded-full px-2 text-xs leading-5 font-semibold';
const badge = 'rounded-full px-1.5 text-xs font-semibold';
const tile = 'flex size-7 shrink-0 items-center justify-center rounded-lg';
const logo = 'size-7 rounded-lg';
const floating = 'bg-card absolute flex items-center gap-2 rounded-xl border px-3 py-2 shadow-lg';
const bar = 'bg-muted relative h-1.5 rounded-full';
const barFill = 'absolute inset-y-0 left-0 rounded-full';
</script>

<template>
  <div class="pointer-events-none flex size-full items-center justify-center p-6 select-none" aria-hidden="true">
    <div v-if="slideId === 'dashboard'" class="relative grid w-full max-w-sm grid-cols-2 gap-2.5">
      <div :class="[card, 'h-32']">
        <span :class="cardTitle">{{ $t(widgetName({ id: 'cash-flow' })) }}</span>
        <PreviewWidget widget-id="cash-flow" :format="format" :category-colors="categoryColors" :tag-colors="[]" />
      </div>
      <div :class="[card, 'h-32']">
        <span :class="cardTitle">{{ $t(widgetName({ id: 'spending-categories' })) }}</span>
        <PreviewWidget
          widget-id="spending-categories"
          :format="format"
          :category-colors="categoryColors"
          :tag-colors="[]"
        />
      </div>
      <div :class="[card, 'absolute -right-3 -bottom-10 w-44 gap-0.5 px-2 py-2']">
        <div
          v-for="(id, index) in ['budget', 'goals', 'net-worth']"
          :key="id"
          :class="['flex items-center gap-2 rounded-md px-2 py-1 text-xs font-semibold', index === 1 && 'bg-accent']"
        >
          <PlusIcon class="text-muted-foreground size-3.5 shrink-0" />
          <span class="truncate">{{ $t(widgetName({ id })) }}</span>
        </div>
      </div>
    </div>

    <div v-else-if="slideId === 'transactions'" class="relative flex w-full max-w-md items-center gap-3">
      <div class="flex shrink-0 flex-col gap-1.5">
        <div
          v-for="source in sources"
          :key="source.name"
          class="bg-card flex items-center gap-2 rounded-xl border px-2.5 py-1.5 shadow-md"
        >
          <img v-if="source.iconSrc" :src="source.iconSrc" alt="" class="size-5 rounded-md" />
          <Icon v-else-if="source.iconify" :icon="source.iconify" class="size-5" />
          <BrandLogo v-else-if="source.domain" :domain="source.domain" :name="source.name" class="size-5 rounded-md" />
          <FileTextIcon v-else class="text-muted-foreground size-5" />
          <span class="text-xs font-bold">{{ source.name }}</span>
          <RefreshCwIcon v-if="source.isBank" class="text-primary-text size-3.5" />
        </div>
      </div>
      <ArrowRightIcon class="text-muted-foreground size-5 shrink-0" />
      <div :class="[card, 'min-w-0 flex-1 gap-2.5 py-3']">
        <div v-for="record in records" :key="record.name" :class="row">
          <BrandLogo :domain="record.domain" :name="record.name" class="size-6 rounded-md" />
          <div class="flex min-w-0 flex-1 flex-col">
            <span class="truncate text-xs font-semibold">{{ record.name }}</span>
            <span class="text-muted-foreground truncate text-xs">{{ record.category.name }}</span>
          </div>
          <span :class="['text-xs font-semibold tabular-nums', amountClass({ amount: record.amount })]">{{
            format({ amount: record.amount })
          }}</span>
        </div>
      </div>
      <div v-if="!isBankLinkingHidden" :class="[floating, '-top-5 -right-3']">
        <RefreshCwIcon class="text-primary-text size-4" />
        <span class="text-sm font-bold tabular-nums">+{{ n(12) }}</span>
      </div>
    </div>

    <div v-else-if="slideId === 'organize'" class="relative w-full max-w-xs">
      <div :class="[card, 'gap-3 py-4']">
        <div v-for="record in records.slice(0, 3)" :key="record.name" :class="row">
          <CategoryCircle :category="record.category" />
          <div class="flex min-w-0 flex-1 flex-col gap-1">
            <span class="truncate font-semibold">{{ record.name }}</span>
            <div class="flex min-w-0 gap-1.5">
              <span :class="chip" :style="chipStyle(record.category)">{{ record.category.name }}</span>
              <span
                v-if="record.tag"
                :class="[chip, 'text-white/90']"
                :style="{ backgroundColor: SAMPLE_TAGS[record.tag].color }"
                >{{ $t(SAMPLE_TAGS[record.tag].nameKey) }}</span
              >
            </div>
          </div>
          <span :class="['text-xs font-semibold tabular-nums', amountClass({ amount: record.amount })]">{{
            format({ amount: record.amount })
          }}</span>
        </div>
      </div>
      <div v-if="ruleRecord" :class="[floating, '-right-3 -bottom-6']">
        <ZapIcon class="text-tile-yellow size-4" />
        <BrandLogo :domain="ruleRecord.domain" :name="ruleRecord.name" class="size-5 rounded-md" />
        <ArrowRightIcon class="text-muted-foreground size-3.5" />
        <span :class="chip" :style="chipStyle(ruleRecord.category)">{{ ruleRecord.category.name }}</span>
      </div>
    </div>

    <div v-else-if="slideId === 'budgets'" class="w-full max-w-xs">
      <div :class="[card, 'gap-3 py-4']">
        <span :class="cardTitle">{{ $t(widgetName({ id: 'budget' })) }}</span>
        <div v-for="budget in budgets" :key="budget.categoryKey" class="flex flex-col gap-1.5">
          <div :class="row">
            <CategoryCircle :category="budget.category" />
            <span class="flex-1 truncate font-semibold">{{ budget.category.name }}</span>
            <span class="text-xs font-semibold tabular-nums">
              {{ format({ amount: budget.spent }) }}
              <span class="text-muted-foreground">/ {{ format({ amount: budget.limit }) }}</span>
            </span>
          </div>
          <div :class="bar">
            <span
              :class="[barFill, budget.spent / budget.limit > 0.9 ? 'bg-warning-text' : 'bg-success-text']"
              :style="progressWidth({ part: budget.spent, whole: budget.limit })"
            />
          </div>
        </div>
      </div>
    </div>

    <div v-else-if="slideId === 'goals'" class="w-full max-w-xs">
      <div :class="[card, 'gap-3 py-4']">
        <span :class="cardTitle">{{ $t(widgetName({ id: 'goals' })) }}</span>
        <div v-for="goal in SAMPLE_GOALS" :key="goal.nameKey" class="flex flex-col gap-1.5">
          <div :class="row">
            <span class="flex-1 truncate font-semibold">{{ $t(goal.nameKey) }}</span>
            <span class="text-xs font-semibold tabular-nums">
              {{ format({ amount: goal.saved }) }}
              <span class="text-muted-foreground">/ {{ format({ amount: goal.target }) }}</span>
            </span>
          </div>
          <div :class="bar">
            <span
              :class="[barFill, 'bg-current', TONES[goal.tone].text]"
              :style="progressWidth({ part: goal.saved, whole: goal.target })"
            />
          </div>
        </div>
      </div>
    </div>

    <div v-else-if="slideId === 'subscriptions'" class="w-full max-w-xs">
      <div :class="[card, 'gap-2.5 py-4']">
        <div class="flex items-baseline justify-between gap-2">
          <span :class="cardTitle">{{ $t(widgetName({ id: 'subscriptions-overview' })) }}</span>
          <span class="font-bold tabular-nums">{{ format({ amount: subscriptionsTotal }) }}</span>
        </div>
        <div v-for="item in SAMPLE_SUBSCRIPTIONS" :key="item.name" :class="row">
          <BrandLogo :domain="item.domain" :name="item.name" :class="logo" />
          <span class="flex-1 truncate font-semibold">{{ item.name }}</span>
          <span class="font-semibold tabular-nums">{{ format({ amount: item.amount }) }}</span>
        </div>
      </div>
    </div>

    <div v-else-if="slideId === 'investments'" class="w-full max-w-xs">
      <div :class="[card, 'gap-2.5 py-4']">
        <div class="flex items-center gap-2">
          <span class="text-xl font-extrabold tabular-nums">{{ format({ amount: holdingsTotal }) }}</span>
          <span :class="[badge, 'bg-success-text/15 text-success-text']">{{
            percent({ value: SAMPLE_INVESTMENTS_CHANGE, signed: true })
          }}</span>
        </div>
        <div v-for="holding in SAMPLE_HOLDINGS" :key="holding.ticker" :class="row">
          <BrandLogo :domain="holding.domain" :name="holding.name" :class="logo" />
          <div class="flex min-w-0 flex-1 flex-col">
            <span class="truncate font-semibold">{{ holding.ticker }}</span>
            <span class="text-muted-foreground truncate text-xs">{{ holding.name }}</span>
          </div>
          <div class="flex flex-col items-end">
            <span class="font-semibold tabular-nums">{{ format({ amount: holding.value }) }}</span>
            <span
              :class="['text-xs font-semibold', holding.change > 0 ? 'text-success-text' : 'text-destructive-text']"
              >{{ percent({ value: holding.change, signed: true }) }}</span
            >
          </div>
        </div>
      </div>
    </div>

    <div v-else-if="slideId === 'loans'" class="w-full max-w-xs">
      <div :class="[card, 'gap-3 py-4']">
        <div v-for="loan in SAMPLE_LOANS" :key="loan.nameKey" class="flex flex-col gap-1.5">
          <div :class="row">
            <span class="flex-1 truncate font-semibold">{{ $t(loan.nameKey) }}</span>
            <span :class="[badge, 'bg-muted text-muted-foreground']">{{ percent({ value: loan.rate }) }}</span>
          </div>
          <span class="text-lg font-extrabold tabular-nums">{{ format({ amount: loan.left }) }}</span>
          <div :class="bar">
            <span :class="[barFill, 'bg-success-text']" :style="progressWidth({ part: loan.paid, whole: 1 })" />
          </div>
        </div>
      </div>
    </div>

    <div v-else-if="slideId === 'net-worth'" class="w-full max-w-xs">
      <div :class="[card, 'gap-2.5 py-4']">
        <div class="flex items-center gap-2">
          <span :class="[cardTitle, 'mr-auto']">{{ $t(widgetName({ id: 'net-worth' })) }}</span>
          <span class="font-extrabold tabular-nums">{{ format({ amount: SAMPLE_NET_WORTH.total }) }}</span>
          <span :class="[badge, 'bg-success-text/15 text-success-text']">{{
            percent({ value: SAMPLE_NET_WORTH.change, signed: true })
          }}</span>
        </div>
        <div :class="row">
          <span :class="[tile, TONES.orange.tint, TONES.orange.text]"><HouseIcon class="size-4" /></span>
          <span class="flex-1 truncate font-semibold">{{ $t('featureTour.samples.assets.apartment') }}</span>
          <span class="font-semibold tabular-nums">{{ format({ amount: SAMPLE_NET_WORTH.apartment }) }}</span>
        </div>
        <div :class="row">
          <BrandLogo domain="tesla.com" name="Tesla" :class="logo" />
          <span class="flex-1 truncate font-semibold">Tesla Model 3</span>
          <span class="font-semibold tabular-nums">{{ format({ amount: SAMPLE_NET_WORTH.car }) }}</span>
        </div>
        <div :class="row">
          <span :class="[tile, TONES.pink.tint, TONES.pink.text]"><RocketIcon class="size-4" /></span>
          <span class="flex-1 truncate font-semibold">{{ $t('featureTour.samples.assets.startup') }}</span>
          <span class="font-semibold tabular-nums">{{ format({ amount: SAMPLE_NET_WORTH.startup }) }}</span>
        </div>
        <div :class="row">
          <span :class="[tile, TONES.red.tint, TONES.red.text]"><HouseIcon class="size-4" /></span>
          <span class="flex-1 truncate font-semibold">{{ $t('featureTour.samples.loans.mortgage') }}</span>
          <span class="text-app-expense-color font-semibold tabular-nums">{{
            format({ amount: -SAMPLE_MORTGAGE.left })
          }}</span>
        </div>
      </div>
    </div>

    <div v-else-if="slideId === 'fire'" class="w-full max-w-xs">
      <div :class="[card, 'gap-2 py-4']">
        <span :class="cardTitle">{{ $t(widgetName({ id: FIRE_WIDGET_ID })) }}</span>
        <div class="flex items-center gap-2">
          <FlameIcon class="text-tile-orange size-5" />
          <span class="text-xl font-extrabold tabular-nums">{{ fireYear }}</span>
          <span class="text-muted-foreground ml-auto text-sm font-semibold tabular-nums">
            {{ format({ amount: SAMPLE_FIRE.saved }) }} / {{ format({ amount: SAMPLE_FIRE.target }) }}
          </span>
        </div>
        <div class="relative h-20">
          <svg viewBox="0 0 120 50" preserveAspectRatio="none" class="size-full" fill="none">
            <path
              d="M0 14 H120"
              class="stroke-warning-text"
              stroke-dasharray="3 3"
              vector-effect="non-scaling-stroke"
            />
            <path
              d="M0 46 C30 44 50 38 70 28 S100 12 120 6"
              class="stroke-primary"
              stroke-width="2"
              vector-effect="non-scaling-stroke"
            />
          </svg>
          <!-- Outside the stretched SVG so it stays round; sits where the line crosses the target. -->
          <span class="bg-warning-text absolute top-[28%] left-[76.7%] size-2.5 -translate-1/2 rounded-full" />
        </div>
      </div>
    </div>

    <div v-else-if="slideId === 'ai'" class="w-full max-w-xs">
      <div :class="[card, 'gap-3 py-4']">
        <div v-for="record in expenseRecords" :key="record.name" :class="row">
          <BrandLogo :domain="record.domain" :name="record.name" :class="logo" />
          <span class="flex-1 truncate font-semibold">{{ record.name }}</span>
          <SparklesIcon class="text-tile-purple size-3.5 shrink-0" />
          <span :class="chip" :style="chipStyle(record.category)">{{ record.category.name }}</span>
        </div>
      </div>
    </div>

    <div v-else-if="slideId === 'optimizations'" class="flex w-full max-w-xs flex-col gap-2.5">
      <div v-if="transferFrom && transferTo" :class="[card, 'flex-row items-center gap-2.5']">
        <BrandLogo :domain="transferFrom.domain" :name="transferFrom.name" :class="logo" />
        <ArrowRightIcon class="text-muted-foreground size-4" />
        <BrandLogo :domain="transferTo.domain" :name="transferTo.name" :class="logo" />
        <span class="flex-1 text-right text-sm font-semibold tabular-nums">{{
          format({ amount: SAMPLE_TRANSFER_AMOUNT })
        }}</span>
        <CheckIcon class="text-success-text size-4 shrink-0" />
      </div>
      <div v-if="expenseRecords[2]" :class="[card, 'translate-x-4 flex-row items-center gap-2.5']">
        <BrandLogo :domain="expenseRecords[2].domain" :name="expenseRecords[2].name" :class="logo" />
        <SparklesIcon class="text-tile-purple size-4" />
        <span :class="[chip, 'mr-auto']" :style="chipStyle(expenseRecords[2].category)">{{
          expenseRecords[2].category.name
        }}</span>
        <CheckIcon class="text-success-text size-4 shrink-0" />
      </div>
      <div v-if="reconciled" :class="[card, 'flex-row items-center gap-2.5']">
        <BrandLogo :domain="reconciled.domain" :name="reconciled.name" :class="logo" />
        <ScaleIcon class="text-tile-green size-4" />
        <span class="flex-1 text-right text-sm font-semibold tabular-nums">{{
          format({ amount: reconciled.balance })
        }}</span>
        <CheckIcon class="text-success-text size-4 shrink-0" />
      </div>
    </div>
  </div>
</template>
