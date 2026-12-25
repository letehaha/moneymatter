<template>
  <SettingsPage :title="$t('settings.transactions.title')" :description="$t('settings.transactions.description')">
    <SettingsSection :title="$t('settings.general.sections.budget')">
      <PaydayRow />
      <CreditLimitRow />
    </SettingsSection>

    <SettingsSection :title="$t('settings.general.sections.categories')">
      <CategoryRows />
    </SettingsSection>

    <SettingsSection :title="$t('settings.general.sections.transactions')">
      <TransactionRows />
    </SettingsSection>

    <SettingsSection
      setting-id="review"
      :title="$t('settings.general.review.label')"
      :description="$t('settings.general.review.description')"
    >
      <ReviewRows />
    </SettingsSection>

    <SettingsSection
      setting-id="transaction-fields"
      :title="$t('settings.general.transactionFields.label')"
      :description="$t('settings.general.transactionFields.description')"
    >
      <TransactionFieldRows />
    </SettingsSection>

    <SettingsSection :title="$t('settings.general.sections.accounts')">
      <AccountDropdownRows />
    </SettingsSection>

    <SettingsSection
      setting-id="ios-add-expense"
      :title="$t('settings.general.iosAddExpense.label')"
      :description="$t('settings.general.iosAddExpense.description')"
    >
      <IosAddExpenseRows />
    </SettingsSection>
  </SettingsPage>
</template>

<script setup lang="ts">
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';

import AccountDropdownRows from './rows/account-dropdown-rows.vue';
import CategoryRows from './rows/category-rows.vue';
import CreditLimitRow from './rows/credit-limit-row.vue';
import IosAddExpenseRows from './rows/ios-add-expense-rows.vue';
import PaydayRow from './rows/payday-row.vue';
import ReviewRows from './rows/review-rows.vue';
import TransactionFieldRows from './rows/transaction-field-rows.vue';
import TransactionRows from './rows/transaction-rows.vue';
</script>
