<template>
  <SettingsPage
    class="@container/custom-investments max-w-4xl"
    :title="$t('settings.customInvestments.title')"
    :description="$t('settings.customInvestments.description')"
  >
    <template #actions>
      <div data-setting-id="add-custom-investment" class="-m-1 rounded-lg p-1">
        <Button size="sm" @click="isCreateOpen = true">
          <PlusIcon class="size-4" />
          {{ $t('settings.customInvestments.addButton') }}
        </Button>
      </div>
    </template>

    <div v-if="securities?.length" class="flex flex-col gap-3">
      <div class="flex flex-wrap gap-2">
        <div class="min-w-0 flex-[999_1_16rem]">
          <InputField
            v-model="query"
            size="sm"
            :placeholder="$t('settings.customInvestments.list.searchPlaceholder')"
            :aria-label="$t('settings.customInvestments.list.searchPlaceholder')"
          >
            <template #iconLeading><SearchIcon class="text-muted-foreground size-4" /></template>
          </InputField>
        </div>
        <SelectField
          v-model="type"
          size="sm"
          class="flex-[1_1_9rem]"
          :values="typeOptions"
          :trigger-aria-label="$t('dialogs.customInvestment.form.typeLabel')"
        />
        <SelectField
          v-model="sort"
          size="sm"
          class="flex-[1_1_11rem]"
          :values="sortOptions"
          :trigger-aria-label="$t('settings.customInvestments.list.sortLabel')"
        />
      </div>
      <PillTabs
        :model-value="usage"
        :items="usageItems"
        @update:model-value="(value) => (usage = value as UsageFilter)"
      />
    </div>

    <Card class="divide-y overflow-hidden">
      <template v-if="securities?.length">
        <div
          v-for="{ security, isDue } in rows"
          :key="security.id"
          class="hover:bg-hover relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition-colors @xl/custom-investments:grid-cols-[auto_minmax(0,1fr)_auto_auto]"
        >
          <BrandLogo v-bind="toEntityLogoDisplayProps(security)" :name="security.name" class="size-9 rounded-full" />
          <div class="min-w-0">
            <RouterLink
              :to="{ name: ROUTES_NAMES.settingsCustomInvestmentDetail, params: { id: security.id } }"
              class="focus-visible:after:ring-ring/25 block truncate font-semibold after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-[3px] focus-visible:after:ring-inset"
            >
              {{ security.name }}
            </RouterLink>
            <p class="text-muted-foreground truncate text-sm">{{ describe({ security }) }}</p>
          </div>

          <div class="text-right text-sm tabular-nums">
            <template v-if="security.latestPrice !== null && security.latestPriceDate">
              <p class="font-semibold">
                {{ formatSecurityPrice({ price: security.latestPrice, currencyCode: security.currencyCode }) }}
              </p>
              <p
                :class="
                  cn(
                    'flex items-center justify-end gap-1 text-xs',
                    isDue ? 'text-warning-text font-semibold' : 'text-muted-foreground',
                  )
                "
              >
                <TriangleAlertIcon v-if="isDue" class="size-3 shrink-0" />
                {{ formatPriceAge({ day: security.latestPriceDate, now, locale: getCurrentLocale() }) }}
              </p>
            </template>
            <p v-else :class="isDue ? 'text-warning-text font-semibold' : 'text-muted-foreground'">
              {{ $t('settings.customInvestments.noPrice') }}
            </p>
          </div>

          <!-- z-1 lifts it above the row's link. -->
          <Button
            variant="outline"
            size="xs"
            :class="
              cn(
                'relative z-1 col-start-2 justify-self-start @xl/custom-investments:col-start-auto',
                !isDue && 'hidden @xl/custom-investments:inline-flex',
              )
            "
            :aria-label="$t('settings.customInvestments.list.updatePriceOf', { name: security.name })"
            @click="openPrice({ security })"
          >
            {{ $t('settings.customInvestments.updatePrice') }}
          </Button>
        </div>

        <div v-if="!rows.length" class="flex flex-col items-center gap-3 px-4 py-10 text-center">
          <p class="text-muted-foreground text-sm">{{ $t('settings.customInvestments.list.noMatches') }}</p>
          <Button variant="outline" size="sm" @click="clearFilters">
            {{ $t('settings.customInvestments.list.clearFilters') }}
          </Button>
        </div>
      </template>

      <template v-else-if="isLoading">
        <div v-for="i in 3" :key="i" class="flex items-center gap-3 px-4 py-3">
          <div class="bg-muted size-9 shrink-0 animate-pulse rounded-full" />
          <div class="flex-1 space-y-2">
            <div class="bg-muted h-4 w-40 animate-pulse rounded" />
            <div class="bg-muted h-3.5 w-28 animate-pulse rounded" />
          </div>
          <div class="bg-muted h-4 w-20 animate-pulse rounded" />
        </div>
      </template>

      <div v-else-if="isError" class="flex flex-col items-center gap-3 px-4 py-10 text-center" role="alert">
        <p class="text-destructive-text text-sm">{{ $t('settings.customInvestments.loadError') }}</p>
        <Button variant="outline" size="sm" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
      </div>

      <div v-else class="flex flex-col items-center px-4 py-12 text-center">
        <div class="bg-muted mb-4 flex size-12 items-center justify-center rounded-full">
          <ChartLineIcon class="text-muted-foreground size-6" />
        </div>
        <h3 class="mb-2 text-lg font-semibold">{{ $t('settings.customInvestments.empty.title') }}</h3>
        <p class="text-muted-foreground mb-4 max-w-md text-sm">
          {{ $t('settings.customInvestments.empty.description') }}
        </p>
        <Button @click="isCreateOpen = true">
          <PlusIcon class="size-4" />
          {{ $t('settings.customInvestments.addButton') }}
        </Button>
      </div>
    </Card>

    <CustomInvestmentFormDialog v-model:open="isCreateOpen" />
    <CustomInvestmentPriceDialog v-if="priceTarget" v-model:open="isPriceOpen" :security="priceTarget" />
  </SettingsPage>
</template>

<script setup lang="ts">
import { SECURITY_TYPE_LABEL_KEYS } from '@/common/const/security-type-labels';
import { formatSecurityPrice } from '@/common/utils/format-security-price';
import BrandLogo from '@/components/common/brand-logo.vue';
import { toEntityLogoDisplayProps } from '@/components/common/logo-selection';
import CustomInvestmentFormDialog from '@/components/dialogs/custom-investment-form-dialog.vue';
import InputField from '@/components/fields/input-field.vue';
import SelectField from '@/components/fields/select-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Card } from '@/components/lib/ui/card';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { useCustomSecurities } from '@/composable/data-queries/custom-securities';
import { getCurrentLocale } from '@/i18n';
import { cn } from '@/lib/utils';
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import { ROUTES_NAMES } from '@/routes/constants';
import { CUSTOM_SECURITY_TYPES, type CustomSecurityModel } from '@bt/shared/types/investments';
import { ChartLineIcon, PlusIcon, SearchIcon, TriangleAlertIcon } from '@lucide/vue';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import CustomInvestmentPriceDialog from './custom-investment-price-dialog.vue';
import {
  type SortOrder,
  type TypeFilter,
  type UsageFilter,
  filterAndSortSecurities,
  formatPriceAge,
  matchesUsage,
  needsPrice,
} from './custom-investments-list';

defineOptions({ name: 'settings-custom-investments' });

const USAGE_FILTERS: UsageFilter[] = ['all', 'needsPrice', 'used', 'unused'];
const SORT_ORDERS: SortOrder[] = ['name', 'oldestPrice', 'newestPrice'];

const { t } = useI18n();
const { data: securities, isLoading, isError, refetch } = useCustomSecurities();

const now = new Date();
const isCreateOpen = ref(false);

const query = ref('');
const typeKey = ref<TypeFilter>('all');
const sortKey = ref<SortOrder>('name');
const usage = ref<UsageFilter>('all');

const typeOptions = computed<{ value: TypeFilter; label: string }[]>(() => [
  { value: 'all', label: t('settings.customInvestments.list.allTypes') },
  ...CUSTOM_SECURITY_TYPES.filter(
    (value) => value === typeKey.value || securities.value?.some(({ securityType }) => securityType === value),
  ).map((value) => ({ value, label: t(SECURITY_TYPE_LABEL_KEYS[value]) })),
]);
const type = computed({
  get: () => typeOptions.value.find(({ value }) => value === typeKey.value) ?? null,
  set: (option) => (typeKey.value = option?.value ?? 'all'),
});

const sortOptions = computed(() =>
  SORT_ORDERS.map((value) => ({ value, label: t(`settings.customInvestments.list.sort.${value}`) })),
);
const sort = computed({
  get: () => sortOptions.value.find(({ value }) => value === sortKey.value) ?? null,
  set: (option) => (sortKey.value = option?.value ?? 'name'),
});

const usageItems = computed(() =>
  USAGE_FILTERS.map((value) => ({
    value,
    label: t(`settings.customInvestments.list.usage.${value}`),
    count: (securities.value ?? []).filter((security) => matchesUsage({ security, usage: value, now })).length,
  })),
);

const rows = computed(() =>
  filterAndSortSecurities({
    securities: securities.value ?? [],
    query: query.value,
    type: typeKey.value,
    usage: usage.value,
    sort: sortKey.value,
    now,
  }).map((security) => ({ security, isDue: needsPrice({ security, now }) })),
);

const clearFilters = () => {
  query.value = '';
  typeKey.value = 'all';
  usage.value = 'all';
};

const describe = ({ security }: { security: CustomSecurityModel }) =>
  [
    security.symbol,
    t(SECURITY_TYPE_LABEL_KEYS[security.securityType]),
    security.portfolios
      .map(({ name, isTrashed }) =>
        isTrashed ? t('settings.customInvestments.detail.trashedPortfolio', { name }) : name,
      )
      .join(', ') || t('settings.customInvestments.notUsed'),
  ].join(' · ');

const isPriceOpen = ref(false);
const priceTarget = ref<CustomSecurityModel | null>(null);

const openPrice = ({ security }: { security: CustomSecurityModel }) => {
  priceTarget.value = security;
  isPriceOpen.value = true;
};
</script>
