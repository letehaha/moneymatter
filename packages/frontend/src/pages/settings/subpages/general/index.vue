<template>
  <SettingsPage :title="$t('settings.general.title')" :description="$t('settings.general.description')">
    <SettingsSection :title="$t('settings.general.sections.budget')">
      <PaydayRow />
      <TimezoneRow />
      <CreditLimitRow />
    </SettingsSection>

    <SettingsSection v-if="!config.isBankLinkingDisabled" :title="$t('settings.general.sections.bankSync')">
      <BankSyncRows />
    </SettingsSection>

    <SettingsSection :title="$t('settings.general.sections.categories')">
      <CategoryRows />
    </SettingsSection>

    <SettingsSection :title="$t('settings.general.sections.transactions')">
      <TransactionRows />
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

    <SettingsSection :title="$t('settings.general.sections.other')">
      <QuickStartRow />
    </SettingsSection>

    <SettingsSection
      :title="$t('settings.notifications.title')"
      :description="$t('settings.notifications.description')"
    >
      <NotificationChannelRows category="watchlistAlerts" />
      <div>
        <UnrealizedLossAlertRows />
        <NotificationChannelRows category="unrealizedLoss" />
      </div>
      <NotificationChannelRows category="subscriptionReminders" />
      <NotificationChannelRows category="invitations" />
    </SettingsSection>
  </SettingsPage>
</template>

<script setup lang="ts">
import { config } from '@/common/config';
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';

import AccountDropdownRows from './rows/account-dropdown-rows.vue';
import BankSyncRows from './rows/bank-sync-rows.vue';
import CategoryRows from './rows/category-rows.vue';
import CreditLimitRow from './rows/credit-limit-row.vue';
import IosAddExpenseRows from './rows/ios-add-expense-rows.vue';
import NotificationChannelRows from './rows/notification-channel-rows.vue';
import PaydayRow from './rows/payday-row.vue';
import QuickStartRow from './rows/quick-start-row.vue';
import TimezoneRow from './rows/timezone-row.vue';
import TransactionFieldRows from './rows/transaction-field-rows.vue';
import TransactionRows from './rows/transaction-rows.vue';
import UnrealizedLossAlertRows from './rows/unrealized-loss-alert-rows.vue';
</script>
