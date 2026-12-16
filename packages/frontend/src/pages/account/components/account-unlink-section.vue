<script setup lang="ts">
import { getUnlinkPreview } from '@/api/accounts';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import AlertDialog from '@/components/common/alert-dialog.vue';
import ClickToCopy from '@/components/common/click-to-copy.vue';
import HintIcon from '@/components/common/hint-icon.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import { Label } from '@/components/lib/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/lib/ui/radio-group';
import { useNotificationCenter } from '@/components/notification-center';
import { useDateLocale } from '@/composable/use-date-locale';
import { useFormatCurrency } from '@/composable/formatters';
import { extractApiErrorMessage } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { cn } from '@/lib/utils';
import { useAccountsStore } from '@/stores';
import { AccountModel, type LinkResidualTarget, TRANSACTION_TYPES, type UnlinkPreview } from '@bt/shared/types';
import { RefreshCwIcon, Unlink } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{
  account: AccountModel;
}>();

const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const accountsStore = useAccountsStore();
const { t } = useI18n();
const { formatAccountAmount } = useFormatCurrency();
const { format: formatDate } = useDateLocale();
const confirmAccountName = ref('');
const isAccountUnlinking = ref(false);

const isAccountLinkedToBank = computed(() => !!props.account.bankDataProviderConnectionId);

const RESIDUAL_OPTIONS = [
  {
    value: 'adjustment',
    labelKey: 'pages.account.unlink.residual.adjustmentLabel',
    hintKey: 'pages.account.unlink.residual.adjustmentHint',
  },
  {
    value: 'opening-balance',
    labelKey: 'pages.account.unlink.residual.openingLabel',
    hintKey: 'pages.account.unlink.residual.openingHint',
  },
] as const satisfies readonly { value: LinkResidualTarget; labelKey: string; hintKey: string }[];

const isDialogOpen = ref(false);
const openCount = ref(0);
const pickedTarget = ref<LinkResidualTarget | null>(null);

// Sync, so the key changes together with `enabled` and a reopen never fetches under the previous key.
watch(
  isDialogOpen,
  (isOpen) => {
    if (!isOpen) return;
    openCount.value += 1;
    pickedTarget.value = null;
  },
  { flush: 'sync' },
);

// One key per open: an answer to an earlier open lands in a dead key and never enables Accept.
const previewQuery = useQuery({
  queryKey: computed(() => [...VUE_QUERY_CACHE_KEYS.accountUnlinkPreview, props.account.id, openCount.value]),
  queryFn: async () => {
    try {
      return await getUnlinkPreview({ id: props.account.id });
    } catch (error) {
      if (!extractApiErrorMessage(error)) {
        captureException({ error, context: { source: 'unlinkPreview', accountId: props.account.id } });
      }
      throw error;
    }
  },
  enabled: isDialogOpen,
  retry: false,
  refetchOnWindowFocus: false,
  gcTime: 0,
});

const preview = computed(() => previewQuery.data.value ?? null);
const previewErrorMessage = computed(
  () => extractApiErrorMessage(previewQuery.error.value) || t('pages.account.unlink.residual.loadFailed'),
);
const residualTarget = computed<LinkResidualTarget>({
  get: () => pickedTarget.value ?? preview.value?.defaultResidualTarget ?? 'adjustment',
  set: (value) => {
    pickedTarget.value = value;
  },
});
const hasDifference = computed(() => !!preview.value && preview.value.difference !== 0);
const hiddenManualRowsCount = computed(() =>
  preview.value ? preview.value.manualTransactionsCount - preview.value.manualTransactions.length : 0,
);

const signedAmount = ({ amount, transactionType }: UnlinkPreview['manualTransactions'][number]) =>
  transactionType === TRANSACTION_TYPES.income ? amount : -amount;

const unlinkAccount = async () => {
  const accountName = props.account.name;

  if (confirmAccountName.value !== accountName) return;

  isAccountUnlinking.value = true;

  try {
    await accountsStore.unlinkAccountFromBankConnection({
      id: props.account.id,
      residualTarget: hasDifference.value ? residualTarget.value : undefined,
    });
    addSuccessNotification(t('pages.account.unlink.success', { accountName }));
    confirmAccountName.value = '';
  } catch (error) {
    const apiMessage = extractApiErrorMessage(error);
    if (!apiMessage) captureException({ error, context: { source: 'unlinkAccount', accountId: props.account.id } });
    addErrorNotification(apiMessage || t('pages.account.unlink.error'));
    isAccountUnlinking.value = false;
  }
};
</script>

<template>
  <div
    v-if="isAccountLinkedToBank"
    class="flex flex-col justify-between gap-2 @[400px]/danger-zone:flex-row @[400px]/danger-zone:items-center"
  >
    <div>
      <p class="mb-1 font-bold">{{ t('pages.account.unlink.title') }}</p>
      <p class="text-xs">{{ t('pages.account.unlink.collapsedDescription') }}</p>
      <p class="text-muted-foreground mt-0.5 text-xs">{{ t('pages.account.unlink.collapsedNote') }}</p>
    </div>

    <AlertDialog
      v-model:open="isDialogOpen"
      :title="t('pages.account.unlink.confirmTitle')"
      :accept-disabled="confirmAccountName !== account.name || !previewQuery.isSuccess.value"
      accept-variant="destructive"
      @accept="unlinkAccount"
    >
      <template #trigger>
        <Button variant="outline-destructive" :disabled="isAccountUnlinking">
          <Unlink class="size-4" />
          <template v-if="isAccountUnlinking"> {{ t('pages.account.unlink.unlinkingButton') }} </template>
          <template v-else> {{ t('pages.account.unlink.unlinkButton') }} </template>
        </Button>
      </template>
      <template #description>
        <p class="mb-2">
          {{ t('pages.account.unlink.dialogDescription') }}
        </p>
        <p class="mb-2">
          <strong>{{ t('pages.account.unlink.whatWillHappen') }}</strong>
        </p>
        <ul class="mb-3 ml-4 list-disc text-sm">
          <li>{{ t('pages.account.unlink.willBecomeSystemType') }}</li>
          <li>{{ t('pages.account.unlink.transactionsPreserved') }}</li>
          <li>{{ t('pages.account.unlink.syncWillStop') }}</li>
          <li>{{ t('pages.account.unlink.connectionHistorySaved') }}</li>
        </ul>
        <p class="text-sm text-green-600">
          <strong>{{ t('pages.account.unlink.note') }}</strong> {{ t('pages.account.unlink.reconnectionInfo') }}
        </p>
      </template>
      <template #content>
        <div v-if="previewQuery.isFetching.value" class="mb-3 space-y-2" aria-hidden="true">
          <div class="bg-muted h-4 w-3/4 animate-pulse rounded" />
          <div class="bg-muted h-4 w-1/2 animate-pulse rounded" />
        </div>
        <Callout v-else-if="previewQuery.isError.value" variant="destructive" class="mb-3">
          <p>{{ previewErrorMessage }}</p>
          <Button variant="outline" size="xs" class="mt-2" @click="previewQuery.refetch()">
            <RefreshCwIcon class="size-4" />
            {{ t('common.actions.retry') }}
          </Button>
        </Callout>
        <div v-else-if="preview && hasDifference" class="mb-4 space-y-3 rounded-md border p-3 text-sm">
          <p>
            {{
              t('pages.account.unlink.residual.differenceLine', {
                amount: formatAccountAmount({ amount: preview.difference, account }),
              })
            }}
          </p>

          <div v-if="preview.manualTransactionsCount" class="flex items-baseline justify-between gap-3">
            <p>
              {{
                t(
                  'pages.account.unlink.residual.manualRowsSummary',
                  { count: preview.manualTransactionsCount },
                  preview.manualTransactionsCount,
                )
              }}
            </p>
            <ResponsiveDialog>
              <template #trigger>
                <Button variant="link" size="sm" class="h-auto shrink-0 px-0">
                  {{ t('pages.account.unlink.residual.viewManualRows') }}
                </Button>
              </template>
              <template #title>{{ t('pages.account.unlink.residual.manualRowsTitle') }}</template>
              <ul class="space-y-1 text-sm">
                <li
                  v-for="tx in preview.manualTransactions"
                  :key="tx.id"
                  class="flex items-baseline justify-between gap-3"
                >
                  <span class="min-w-0 truncate">
                    {{ formatDate(tx.time, 'd MMM yyyy') }}<template v-if="tx.note"> · {{ tx.note }}</template>
                  </span>
                  <span
                    :class="
                      cn(
                        'shrink-0 font-mono',
                        tx.transactionType === TRANSACTION_TYPES.income
                          ? 'text-app-income-color'
                          : 'text-app-expense-color',
                      )
                    "
                  >
                    {{ formatAccountAmount({ amount: signedAmount(tx), account }) }}
                  </span>
                </li>
              </ul>
              <p v-if="hiddenManualRowsCount > 0" class="text-muted-foreground mt-2 text-sm">
                {{
                  t('pages.account.unlink.residual.andMore', { count: hiddenManualRowsCount }, hiddenManualRowsCount)
                }}
              </p>
            </ResponsiveDialog>
          </div>

          <p class="font-medium">{{ t('pages.account.unlink.residual.question') }}</p>
          <RadioGroup v-model="residualTarget" class="gap-3">
            <div v-for="option in RESIDUAL_OPTIONS" :key="option.value" class="flex items-center gap-2">
              <RadioGroupItem :id="`unlink-residual-${option.value}`" :value="option.value" />
              <Label :for="`unlink-residual-${option.value}`" class="cursor-pointer">{{ t(option.labelKey) }}</Label>
              <HintIcon :content="t(option.hintKey)" />
            </div>
          </RadioGroup>
        </div>

        <div class="mb-3">
          <p class="text-muted-foreground mb-1 text-xs">{{ t('pages.account.deletion.accountNameLabel') }}</p>
          <ClickToCopy :value="account.name" />
        </div>

        <p class="mb-2 text-sm">{{ t('pages.account.unlink.confirmAccountName') }}</p>
        <InputField
          v-model="confirmAccountName"
          :placeholder="$t('pages.account.unlink.confirmPlaceholder')"
          class="border-destructive focus-visible:outline-destructive"
        />
      </template>
    </AlertDialog>
  </div>
</template>
