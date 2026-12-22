<template>
  <ResourceNotFound
    v-if="isNotFound"
    :title="$t('settings.customInvestments.detail.notFoundTitle')"
    :description="$t('settings.customInvestments.detail.notFoundDescription')"
    :link-label="$t('settings.customInvestments.title')"
    :link-to="listRoute"
  />

  <SettingsPage
    v-else
    class="@container/custom-investment max-w-5xl"
    :title="security?.name ?? '…'"
    :back-to="{ to: listRoute, label: $t('settings.customInvestments.title') }"
  >
    <template v-if="security" #icon>
      <BrandLogo v-bind="toEntityLogoDisplayProps(security)" :name="security.name" class="size-8 rounded-full" />
    </template>
    <template v-if="security" #title-suffix>
      <span class="text-muted-foreground min-w-16 truncate text-sm">{{ security.symbol }}</span>
    </template>
    <template v-if="security" #actions>
      <Button v-if="security.latestPriceDate !== null" size="sm" @click="openPrice({ price: null })">
        {{ $t('settings.customInvestments.updatePrice') }}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <span class="inline-flex">
            <DesktopOnlyTooltip :content="$t('common.actions.more')">
              <Button variant="outline" size="sm" class="w-9 px-0" :aria-label="$t('common.actions.more')">
                <EllipsisIcon class="size-4" />
              </Button>
            </DesktopOnlyTooltip>
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="min-w-48">
          <DropdownMenuItem @click="isCsvOpen = true">
            <FileUpIcon class="size-4" />
            {{ $t('settings.customInvestments.csv.button') }}
          </DropdownMenuItem>
          <DropdownMenuItem
            class="text-destructive-text"
            :disabled="security.portfolios.length > 0"
            @click="isDeleteOpen = true"
          >
            <Trash2Icon class="size-4" />
            {{ $t('common.actions.delete') }}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </template>

    <Card v-if="isError && !security" class="flex flex-col items-center gap-3 px-4 py-10 text-center" role="alert">
      <p class="text-destructive-text text-sm">{{ $t('settings.customInvestments.loadError') }}</p>
      <Button variant="outline" size="sm" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
    </Card>

    <!-- The sidebar comes before the history: in one column, a long open history would push it far down. -->
    <div
      v-else
      class="grid items-start gap-4 @3xl/custom-investment:grid-cols-[minmax(0,1fr)_17rem] @3xl/custom-investment:grid-rows-[auto_1fr]"
    >
      <template v-if="security">
        <PriceCard :security="security" @update="openPrice({ price: null })" />

        <div
          class="flex min-w-0 flex-col gap-4 @3xl/custom-investment:sticky @3xl/custom-investment:top-[calc(var(--header-height)+1rem)] @3xl/custom-investment:col-start-2 @3xl/custom-investment:row-span-2 @3xl/custom-investment:row-start-1"
        >
          <Card class="flex flex-col gap-3 p-4">
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-sm font-semibold">{{ $t('settings.customInvestments.detail.detailsTitle') }}</h3>
              <Button variant="ghost" size="xs" class="-my-1 -mr-2" @click="isEditOpen = true">
                <PencilIcon class="size-4" />
                {{ $t('common.actions.edit') }}
              </Button>
            </div>
            <dl class="grid gap-2 text-sm">
              <div v-for="fact in facts" :key="fact.label" class="flex justify-between gap-3">
                <dt class="text-muted-foreground shrink-0">{{ fact.label }}</dt>
                <dd class="min-w-0 text-right font-medium wrap-break-word">{{ fact.value }}</dd>
              </div>
            </dl>
          </Card>

          <Card class="flex flex-col gap-3 p-4 text-sm">
            <h3 class="font-semibold">{{ $t('settings.customInvestments.detail.usageTitle') }}</h3>
            <template v-if="security.portfolios.length">
              <ul class="-mx-2 grid gap-1">
                <li v-for="portfolio in security.portfolios" :key="portfolio.id">
                  <component
                    :is="portfolio.isTrashed ? 'div' : RouterLink"
                    :to="
                      portfolio.isTrashed
                        ? undefined
                        : { name: ROUTES_NAMES.portfolioDetail, params: { portfolioId: portfolio.id } }
                    "
                    :class="
                      cn(
                        'flex items-center gap-2 rounded-md px-2 py-1.5',
                        portfolio.isTrashed
                          ? 'text-muted-foreground'
                          : 'hover:bg-hover focus-visible:ring-ring/25 font-medium transition-colors focus-visible:ring-[3px] focus-visible:outline-none',
                      )
                    "
                  >
                    <PortfolioLogo :portfolio="portfolio" class="size-7" />
                    <span class="min-w-0 wrap-break-word">
                      {{
                        portfolio.isTrashed
                          ? $t('settings.customInvestments.detail.trashedPortfolio', { name: portfolio.name })
                          : portfolio.name
                      }}
                    </span>
                  </component>
                </li>
              </ul>
              <p class="text-muted-foreground">{{ $t('settings.customInvestments.detail.inUse') }}</p>
            </template>
            <p v-else class="text-muted-foreground">{{ $t('settings.customInvestments.detail.notInUse') }}</p>
          </Card>
        </div>

        <PriceHistory :security="security" @edit="openPrice({ price: $event })" />
      </template>
      <template v-else>
        <div class="bg-muted h-80 animate-pulse rounded-lg" />
        <div class="bg-muted h-48 animate-pulse rounded-lg" />
      </template>
    </div>

    <template v-if="security">
      <CustomInvestmentFormDialog v-model:open="isEditOpen" :security="security" />
      <CustomInvestmentPriceDialog v-model:open="isPriceOpen" :security="security" :edited-price="editedPrice" />
      <PriceCsvDialog v-model:open="isCsvOpen" :security="security" />

      <ResponsiveAlertDialog
        v-model:open="isDeleteOpen"
        :confirm-label="$t('common.actions.delete')"
        confirm-variant="destructive"
        :confirm-disabled="isDeleting"
        @confirm="handleDelete"
      >
        <template #title>
          {{ $t('settings.customInvestments.detail.deleteTitle', { symbol: security.symbol }) }}
        </template>
        <template #description>{{ $t('settings.customInvestments.detail.deleteDescription') }}</template>
      </ResponsiveAlertDialog>
    </template>
  </SettingsPage>
</template>

<script setup lang="ts">
import { SECURITY_TYPE_LABEL_KEYS } from '@/common/const/security-type-labels';
import BrandLogo from '@/components/common/brand-logo.vue';
import { toEntityLogoDisplayProps } from '@/components/common/logo-selection';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/common/dropdown-menu';
import PortfolioLogo from '@/components/common/portfolio-logo.vue';
import ResourceNotFound from '@/components/common/resource-not-found.vue';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import CustomInvestmentFormDialog from '@/components/dialogs/custom-investment-form-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { Card } from '@/components/lib/ui/card';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useCustomSecurities, useDeleteCustomSecurity } from '@/composable/data-queries/custom-securities';
import { cn } from '@/lib/utils';
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import { ROUTES_NAMES } from '@/routes/constants';
import type { CustomSecurityPriceInput } from '@bt/shared/types/investments';
import { EllipsisIcon, FileUpIcon, PencilIcon, Trash2Icon } from '@lucide/vue';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute, useRouter } from 'vue-router';

import CustomInvestmentPriceDialog from './custom-investment-price-dialog.vue';
import PriceCard from './price-card.vue';
import PriceCsvDialog from './price-csv-dialog.vue';
import PriceHistory from './price-history.vue';

defineOptions({ name: 'settings-custom-investment-detail' });

const listRoute = { name: ROUTES_NAMES.settingsCustomInvestments };

const route = useRoute();
const router = useRouter();
const { t } = useI18n();

const { data: securities, isSuccess, isFetching, isError, refetch } = useCustomSecurities();
const { mutateAsync: deleteSecurity } = useDeleteCustomSecurity();

const isEditOpen = ref(false);
const isCsvOpen = ref(false);
const isDeleteOpen = ref(false);
const isPriceOpen = ref(false);
const isDeleting = ref(false);
const editedPrice = ref<CustomSecurityPriceInput | null>(null);

const security = computed(() => securities.value?.find(({ id }) => id === route.params.id));
// The refetched list drops a deleted investment before the page has navigated away.
const isNotFound = computed(() => isSuccess.value && !isFetching.value && !security.value && !isDeleting.value);

const facts = computed(() => {
  if (!security.value) return [];
  const { symbol, securityType, currencyCode, exchangeName } = security.value;
  return [
    { label: t('dialogs.customInvestment.form.symbolLabel'), value: symbol },
    { label: t('dialogs.customInvestment.form.typeLabel'), value: t(SECURITY_TYPE_LABEL_KEYS[securityType]) },
    { label: t('dialogs.customInvestment.form.currencyLabel'), value: currencyCode },
    ...(exchangeName ? [{ label: t('settings.customInvestments.detail.exchange'), value: exchangeName }] : []),
  ];
});

const openPrice = ({ price }: { price: CustomSecurityPriceInput | null }) => {
  editedPrice.value = price;
  isPriceOpen.value = true;
};

const handleDelete = async () => {
  if (!security.value || isDeleting.value) return;
  isDeleting.value = true;
  try {
    await deleteSecurity({ id: security.value.id });
    await router.replace(listRoute);
  } catch {
    // The mutation shows the error.
    isDeleting.value = false;
    isDeleteOpen.value = false;
  }
};
</script>
