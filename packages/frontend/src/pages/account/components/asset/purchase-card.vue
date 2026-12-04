<script setup lang="ts">
import { fromValuationDatePayload } from '@/common/utils/valuation-dates';
import { Button } from '@/components/lib/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/lib/ui/collapsible';
import { useFormatCurrency } from '@/composable';
import { useAccountAccess } from '@/composable/use-account-access';
import { useDateLocale } from '@/composable/use-date-locale';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { getCurrencyDecimals } from '@/js/helpers';
import type { AccountModel } from '@bt/shared/types';
import { ChevronDownIcon, PlusIcon } from '@lucide/vue';
import { createReusableTemplate } from '@vueuse/core';
import { computed, ref } from 'vue';

import { assetGain } from '../../asset-gain';

const props = defineProps<{
  account: AccountModel;
  /** An expandable section of a parent card instead of a card of its own. */
  collapsible?: boolean;
}>();
const emit = defineEmits<{ edit: [] }>();

const [DefineDetails, Details] = createReusableTemplate();

const { isOwner } = useAccountAccess(() => props.account);
const { formatAccountAmount } = useFormatCurrency();
const { format, formatDistanceToNow } = useDateLocale();
const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);

const isExpanded = ref(!isMobile.value);

const purchaseDate = computed(() =>
  props.account.purchaseDate ? fromValuationDatePayload({ value: props.account.purchaseDate }) : null,
);
const totalCost = computed(
  () =>
    assetGain({
      value: props.account.currentBalance,
      purchasePrice: props.account.purchasePrice,
      otherPurchaseCosts: props.account.otherPurchaseCosts,
      decimals: getCurrencyDecimals({ code: props.account.currencyCode, meta: props.account.currencyMeta }),
    })?.onTotalCost?.cost ?? null,
);
const hasDetails = computed(
  () =>
    props.account.purchasePrice !== null || purchaseDate.value !== null || props.account.otherPurchaseCosts !== null,
);

const formatAmount = ({ amount }: { amount: number }) => formatAccountAmount({ amount, account: props.account });
</script>

<template>
  <DefineDetails>
    <dl v-if="hasDetails" class="divide-y text-sm">
      <div v-if="account.purchasePrice !== null" class="flex items-baseline justify-between gap-3 py-2">
        <dt class="text-muted-foreground">{{ $t('pages.account.asset.purchase.price') }}</dt>
        <dd class="tabular-nums">{{ formatAmount({ amount: account.purchasePrice }) }}</dd>
      </div>
      <div class="flex items-center justify-between gap-3 py-2">
        <dt class="text-muted-foreground">{{ $t('pages.account.asset.purchase.otherCosts') }}</dt>
        <dd v-if="account.otherPurchaseCosts !== null" class="tabular-nums">
          {{ formatAmount({ amount: account.otherPurchaseCosts }) }}
        </dd>
        <dd v-else-if="isOwner">
          <Button variant="link" size="xs" class="-my-1.5 px-0" @click="emit('edit')">
            <PlusIcon class="size-4" />
            {{ $t('pages.account.asset.purchase.add') }}
          </Button>
        </dd>
        <dd v-else class="text-muted-foreground">—</dd>
      </div>
      <div v-if="totalCost !== null" class="flex items-baseline justify-between gap-3 py-2 font-semibold">
        <dt>{{ $t('pages.account.asset.purchase.totalCost') }}</dt>
        <dd class="tabular-nums">{{ formatAmount({ amount: totalCost }) }}</dd>
      </div>
      <div v-if="purchaseDate" class="flex items-baseline justify-between gap-3 py-2">
        <dt class="text-muted-foreground">{{ $t('pages.account.asset.purchase.bought') }}</dt>
        <dd>
          {{
            $t('pages.account.asset.purchase.boughtValue', {
              date: format(purchaseDate, 'PP'),
              relative: formatDistanceToNow(purchaseDate, { addSuffix: true }),
            })
          }}
        </dd>
      </div>
    </dl>

    <div v-else class="flex flex-col items-start gap-3">
      <p class="text-muted-foreground text-sm">{{ $t('pages.account.asset.purchase.empty') }}</p>
      <Button v-if="isOwner" variant="outline" size="sm" @click="emit('edit')">
        <PlusIcon class="size-4" />
        {{ $t('pages.account.asset.purchase.addDetails') }}
      </Button>
    </div>
  </DefineDetails>

  <Collapsible v-if="collapsible" v-model:open="isExpanded" class="border-t">
    <CollapsibleTrigger as-child>
      <Button variant="ghost" size="lg" class="w-full justify-between rounded-none px-4">
        {{ $t('pages.account.asset.purchase.detailsTitle') }}
        <ChevronDownIcon
          :class="['text-muted-foreground size-4 transition-transform', isExpanded && 'rotate-180']"
          aria-hidden="true"
        />
      </Button>
    </CollapsibleTrigger>
    <CollapsibleContent>
      <div class="flex flex-col items-start gap-2 px-4 pb-4">
        <div class="w-full"><Details /></div>
        <Button v-if="isOwner && hasDetails" variant="outline" size="sm" @click="emit('edit')">
          {{ $t('pages.account.asset.menu.editPurchase') }}
        </Button>
      </div>
    </CollapsibleContent>
  </Collapsible>

  <section v-else class="bg-card flex flex-col gap-2 rounded-2xl border p-5 shadow-xs">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-base font-semibold tracking-tight">{{ $t('pages.account.asset.purchase.title') }}</h3>
      <Button v-if="isOwner && hasDetails" variant="outline" size="sm" @click="emit('edit')">
        {{ $t('pages.account.asset.purchase.edit') }}
      </Button>
    </div>
    <Details />
  </section>
</template>
