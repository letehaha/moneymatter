<template>
  <SettingsPage class="@container/account-groups max-w-4xl" :title="$t('settings.accountGroups.page.title')">
    <template #description>
      {{ $t('settings.accountGroups.page.description') }}
      <DocsLink path="/accounts/account-groups/" />
    </template>

    <template #actions>
      <div data-setting-id="create-account-group" class="-m-1 rounded-lg p-1">
        <CreateAccountGroupDialog>
          <Button type="button" size="sm">
            <PlusIcon class="size-4" />
            {{ $t('settings.accountGroups.page.addButton') }}
          </Button>
        </CreateAccountGroupDialog>
      </div>
    </template>

    <AccountGroupsList />
  </SettingsPage>
</template>

<script setup lang="ts">
import DocsLink from '@/components/common/docs-link.vue';
import CreateAccountGroupDialog from '@/components/dialogs/account-groups/create-account-group-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import { PlusIcon } from '@lucide/vue';

import AccountGroupsList from './list.vue';
</script>
