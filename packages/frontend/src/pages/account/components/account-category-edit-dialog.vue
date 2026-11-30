<script setup lang="ts">
import AccountCategoryPicker from '@/components/common/account-category-picker.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useNotificationCenter } from '@/components/notification-center';
import { useLoansSecuredBy } from '@/composable/use-loans-secured-by';
import { useAccountsStore } from '@/stores';
import { type ACCOUNT_CATEGORIES, type AccountModel, getLoanCollateralKind } from '@bt/shared/types';
import { PencilIcon } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{
  account: AccountModel;
}>();

const { t } = useI18n();
const accountsStore = useAccountsStore();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();

const isOpen = ref(false);
const isSaving = ref(false);
const selected = ref<ACCOUNT_CATEGORIES>(props.account.accountCategory);

const { loans: securedLoans } = useLoansSecuredBy({
  accountId: () => props.account.id,
  enabled: () => getLoanCollateralKind({ category: props.account.accountCategory }) !== null,
});
const losesLoanLinks = computed(
  () => securedLoans.value.length > 0 && getLoanCollateralKind({ category: selected.value }) === null,
);

const updateCategory = async () => {
  if (selected.value === props.account.accountCategory) return;

  isSaving.value = true;
  try {
    await accountsStore.editAccount({
      id: props.account.id,
      accountCategory: selected.value,
    });
    isOpen.value = false;
    addSuccessNotification(t('pages.account.details.accountCategoryUpdateSuccess'));
  } catch {
    addErrorNotification(t('pages.account.details.accountCategoryUpdateError'));
  } finally {
    isSaving.value = false;
  }
};

watch([isOpen, () => props.account.id], () => {
  selected.value = props.account.accountCategory;
});
</script>

<template>
  <DesktopOnlyTooltip :content="$t('pages.account.details.editAccountCategory')" :disabled="isOpen">
    <span class="inline-flex">
      <ResponsiveDialog v-model:open="isOpen" dialog-content-class="sm:max-w-2xl">
        <template #trigger>
          <Button variant="ghost" size="icon-sm" :aria-label="$t('pages.account.details.editAccountCategory')">
            <PencilIcon class="size-3.5" />
          </Button>
        </template>

        <template #title>{{ $t('pages.account.details.editAccountCategory') }}</template>

        <AccountCategoryPicker v-model="selected" :label="$t('pages.account.details.accountCategory')" />

        <p v-if="losesLoanLinks" role="status" class="mt-3 text-sm font-semibold">
          {{ $t('pages.account.deletion.securedLoans', { count: securedLoans.length }, securedLoans.length) }}
        </p>

        <template #footer="{ close }">
          <Button variant="outline" @click="close">{{ $t('common.actions.cancel') }}</Button>
          <Button
            :disabled="selected === account.accountCategory || isSaving"
            :loading="isSaving"
            @click="updateCategory"
          >
            {{ $t('pages.account.details.save') }}
          </Button>
        </template>
      </ResponsiveDialog>
    </span>
  </DesktopOnlyTooltip>
</template>
