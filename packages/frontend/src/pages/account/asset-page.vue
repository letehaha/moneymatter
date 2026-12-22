<script setup lang="ts">
import AccountLogo from '@/components/common/account-logo.vue';
import DocsLink from '@/components/common/docs-link.vue';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/common/dropdown-menu';
import ExternalUrlLinkButton from '@/components/common/external-url-link-button.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { Separator } from '@/components/lib/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/lib/ui/tabs';
import { useAccountValuations } from '@/composable/data-queries/account-valuations';
import { useAccountAccess } from '@/composable/use-account-access';
import { cn } from '@/lib/utils';
import OverrideHistoryCard from '@/pages/accounts/components/vehicle-details/override-history-card.vue';
import { ACCOUNT_TYPES, type AccountModel, SHARE_PERMISSIONS, TRANSACTIONS_WRITE_SCOPES } from '@bt/shared/types';
import { LinkIcon, MoreVerticalIcon, PencilIcon, ReceiptIcon, ScaleIcon, SettingsIcon, UsersIcon } from '@lucide/vue';
import { useElementSize } from '@vueuse/core';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import AccountArchiveSection from './components/account-archive-section.vue';
import AccountDeletionSection from './components/account-deletion-section.vue';
import { getAssetPurchase } from './asset-purchase';
import AccountLogoPicker from './components/account-logo-picker.vue';
import EditPurchaseDialog from './components/asset/edit-purchase-dialog.vue';
import EquitySection from './components/asset/equity-section.vue';
import ExternalUrlDialog from './components/asset/external-url-dialog.vue';
import PurchaseCard from './components/asset/purchase-card.vue';
import RenameDialog from './components/asset/rename-dialog.vue';
import WorthCard from './components/asset/worth-card.vue';
import BalanceAdjustmentDialog from './components/balance-adjustment-dialog.vue';
import LinkedTransactionsCard from './components/linked-transactions-card.vue';
import SettingToggleVisibility from './components/setting-toggle-visibility.vue';
import SharingPanel from './components/sharing-panel/sharing-panel.vue';

// The main column's 35rem and the rail's 24rem, with the gap between them.
const RAIL_MIN_PAGE_WIDTH_PX = 960;

const props = defineProps<{ account: AccountModel }>();

const { t } = useI18n();
const { isOwner, isSharedWithCaller, ownerHandle, permission, writeScope, isHouseholdGranted } = useAccountAccess(
  () => props.account,
);

const canSetValue = computed(() => isOwner.value && props.account.type === ACCOUNT_TYPES.system);
const canShare = computed(() => isOwner.value || permission.value === SHARE_PERMISSIONS.manage);

const permissionBadgeLabel = computed(() => {
  if (!isSharedWithCaller.value) return null;
  if (permission.value === SHARE_PERMISSIONS.manage) return t('pages.account.header.shareBadge.manage');
  if (permission.value === SHARE_PERMISSIONS.write) {
    return writeScope.value === TRANSACTIONS_WRITE_SCOPES.own
      ? t('pages.account.header.shareBadge.writeOwn')
      : t('pages.account.header.shareBadge.writeAll');
  }
  return t('pages.account.header.shareBadge.read');
});

const { valuations } = useAccountValuations({ accountId: () => props.account.id });
const purchase = computed(() => getAssetPurchase({ account: props.account }));

// Never render both layouts and hide one with container classes: Equity and Purchase change parent between them,
// and a hidden copy would duplicate their dialogs, queries and test ids.
const pageRef = ref<HTMLElement | null>(null);
const { width: pageWidth } = useElementSize(pageRef);
const hasRail = computed(() => pageWidth.value >= RAIL_MIN_PAGE_WIDTH_PX);

const isSetValueOpen = ref(false);
const isShareOpen = ref(false);
const isRenameOpen = ref(false);
const isLinkOpen = ref(false);
const isPurchaseOpen = ref(false);
const isSettingsOpen = ref(false);
</script>

<template>
  <div ref="pageRef" class="@container/asset flex w-full max-w-320 flex-col gap-4 p-6">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex min-w-0 items-center gap-3">
        <AccountLogoPicker v-if="isOwner" :account-id="account.id" class="size-10" />
        <AccountLogo v-else :account="account" class="size-10" />

        <div class="min-w-0">
          <div class="flex min-w-0 items-center gap-1">
            <h1 v-if="isOwner" class="flex min-w-0">
              <Button variant="ghost" class="-ml-2 min-w-0 px-3 text-xl font-semibold" @click="isRenameOpen = true">
                <span class="truncate">{{ account.name }}</span>
              </Button>
            </h1>
            <h1 v-else class="truncate text-xl font-semibold">{{ account.name }}</h1>

            <ExternalUrlLinkButton :url="account.externalUrl" :label="$t('pages.account.header.openExternalUrl')" />
          </div>

          <div
            v-if="isSharedWithCaller && ownerHandle"
            class="text-muted-foreground flex flex-wrap items-center gap-2 text-sm"
          >
            <span v-if="isHouseholdGranted">{{ $t('accounts.viaHousehold', { handle: `@${ownerHandle}` }) }}</span>
            <span v-else>{{ $t('accounts.sharedBy', { handle: `@${ownerHandle}` }) }}</span>
            <span
              v-if="permissionBadgeLabel"
              class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-medium"
            >
              {{ permissionBadgeLabel }}
            </span>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-2">
        <Button v-if="canSetValue" @click="isSetValueOpen = true">
          <ScaleIcon class="size-4" />
          {{ $t('pages.account.header.setValue') }}
        </Button>

        <Button
          v-if="canShare"
          variant="outline"
          class="px-3"
          :aria-label="$t('pages.account.header.share')"
          @click="isShareOpen = true"
        >
          <UsersIcon class="size-4" />
          <span class="hidden @lg/asset:inline">{{ $t('pages.account.header.share') }}</span>
        </Button>

        <DropdownMenu v-if="isOwner">
          <DropdownMenuTrigger as-child>
            <Button variant="outline" class="px-3" :aria-label="$t('pages.account.header.accountActions')">
              <MoreVerticalIcon class="size-4" />
              <span class="hidden @lg/asset:inline">{{ $t('common.actions.more') }}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem @select="isRenameOpen = true">
              <PencilIcon class="size-4" />
              {{ $t('pages.account.header.renameAccount') }}
            </DropdownMenuItem>
            <DropdownMenuItem @select="isPurchaseOpen = true">
              <ReceiptIcon class="size-4" />
              {{ $t('pages.account.asset.menu.editPurchase') }}
            </DropdownMenuItem>
            <DropdownMenuItem @select="isLinkOpen = true">
              <LinkIcon class="size-4" />
              {{ $t('pages.account.asset.menu.editLink') }}
            </DropdownMenuItem>
            <DropdownMenuItem @select="isSettingsOpen = true">
              <SettingsIcon class="size-4" />
              {{ $t('pages.account.asset.menu.settings') }}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>

    <div :class="cn('grid items-start gap-4', hasRail && 'grid-cols-[minmax(0,1fr)_24rem]')">
      <div class="flex min-w-0 flex-col gap-4">
        <WorthCard
          :account="account"
          :purchase="purchase"
          :can-set-value="canSetValue"
          :stacked="!hasRail"
          @set-value="isSetValueOpen = true"
        >
          <template v-if="!hasRail && isOwner" #equity>
            <EquitySection :account="account" />
          </template>
          <template v-if="!hasRail" #purchase>
            <PurchaseCard :account="account" collapsible @edit="isPurchaseOpen = true" />
          </template>
        </WorthCard>

        <section class="bg-card overflow-hidden rounded-2xl border shadow-xs">
          <Tabs :default-value="isOwner ? 'money' : 'history'">
            <TabsList variant="underline" class="px-5">
              <TabsTrigger v-if="isOwner" value="money">{{ $t('pages.account.linkedTransactions.title') }}</TabsTrigger>
              <TabsTrigger value="history">
                {{ $t('pages.account.valuationHistory.title') }}
                <span v-if="valuations.length > 0" class="text-muted-foreground tabular-nums">
                  {{ valuations.length }}
                </span>
              </TabsTrigger>
            </TabsList>
            <!-- Stays mounted so the picked period survives a visit to another tab. -->
            <TabsContent
              v-if="isOwner"
              value="money"
              force-mount
              class="mt-0 min-h-60 p-5 data-[state=inactive]:hidden"
            >
              <LinkedTransactionsCard :account="account" bare />
            </TabsContent>
            <TabsContent value="history" class="mt-0 p-5">
              <OverrideHistoryCard
                :account-id="account.id"
                :currency-code="account.currencyCode"
                :readonly="!isOwner"
                :purchase="purchase"
                value-tracked
                bare
                @edit-purchase="isPurchaseOpen = true"
              />
              <p v-if="canSetValue && valuations.length === 1" class="text-muted-foreground mt-4 text-sm">
                {{ $t('pages.account.valuationHistory.singleValueHint') }}
              </p>
            </TabsContent>
          </Tabs>
        </section>
      </div>

      <div v-if="hasRail" class="flex flex-col gap-4">
        <section v-if="isOwner" class="bg-card rounded-2xl border p-5 shadow-xs">
          <EquitySection :account="account" />
        </section>
        <PurchaseCard :account="account" @edit="isPurchaseOpen = true" />
      </div>
    </div>

    <BalanceAdjustmentDialog v-if="isSetValueOpen" :account="account" @close="isSetValueOpen = false" />

    <template v-if="isOwner">
      <RenameDialog v-model:open="isRenameOpen" :account="account" />
      <ExternalUrlDialog v-model:open="isLinkOpen" :account="account" />
      <EditPurchaseDialog v-model:open="isPurchaseOpen" :account="account" />

      <ResponsiveDialog v-model:open="isSettingsOpen">
        <template #title>{{ $t('pages.account.asset.menu.settings') }}</template>
        <div class="grid gap-4">
          <SettingToggleVisibility :account="account" />
          <Separator />
          <AccountArchiveSection :account="account" />
          <Separator />
          <AccountDeletionSection :account="account" />
          <Separator />
          <p class="text-sm">
            <DocsLink path="/accounts/manage-accounts/#archive-exclude-or-delete">
              {{ $t('pages.account.archive.compareOptionsLink') }}
            </DocsLink>
          </p>
        </div>
      </ResponsiveDialog>
    </template>

    <ResponsiveDialog v-if="canShare" v-model:open="isShareOpen" dialog-content-class="sm:max-w-xl">
      <template #title>{{ $t('pages.account.sharing.title') }}</template>
      <template #description>{{ $t('pages.account.sharing.description') }}</template>
      <SharingPanel :account="account" hide-heading />
    </ResponsiveDialog>
  </div>
</template>
