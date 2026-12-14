<script setup lang="ts">
import { type SharedWithMeRow, leaveShare, listReceivedShareInvitations, listSharedWithMe } from '@/api/share';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const/vue-query';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { useNotificationCenter } from '@/components/notification-center';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import { ApiErrorResponseError } from '@/js/errors';
import { ROUTES_NAMES } from '@/routes';
import { RESOURCE_TYPES, type ResourceType, SHARE_INVITATION_STATUSES, type SharePermission } from '@bt/shared/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { HomeIcon, LandmarkIcon, LogOutIcon, MailIcon, UsersIcon, WalletIcon } from '@lucide/vue';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

const { t } = useI18n();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const queryClient = useQueryClient();
const route = useRoute();
const router = useRouter();

const ICON_BY_RESOURCE_TYPE: Record<ResourceType, typeof LandmarkIcon> = {
  [RESOURCE_TYPES.account]: LandmarkIcon,
  [RESOURCE_TYPES.household]: HomeIcon,
  [RESOURCE_TYPES.tracker]: WalletIcon,
};

const SECTION_LABEL_KEY_BY_RESOURCE_TYPE: Record<ResourceType, string> = {
  [RESOURCE_TYPES.account]: 'pages.sharedWithMe.sections.account',
  [RESOURCE_TYPES.household]: 'pages.sharedWithMe.sections.household',
  [RESOURCE_TYPES.tracker]: 'pages.sharedWithMe.sections.budget',
};

const permissionLabel = ({ resourceType, permission }: { resourceType: ResourceType; permission: SharePermission }) =>
  resourceType === RESOURCE_TYPES.tracker
    ? t(`dialogs.shareBudgetDialog.permissions.${permission}`)
    : t(`pages.sharedWithMe.permissions.${permission}`);

const sharesQuery = useQuery({
  queryKey: VUE_QUERY_CACHE_KEYS.sharedWithMe,
  queryFn: listSharedWithMe,
});

// Pending invitations the recipient has received but not yet accepted/declined. Surfaces
// here as a fallback when the user missed (or dismissed) the in-app notification — the
// notification deep-link and this page are otherwise the only entry points to the
// accept/decline dialog.
const receivedInvitationsQuery = useQuery({
  queryKey: VUE_QUERY_CACHE_KEYS.shareInvitationsReceived,
  queryFn: listReceivedShareInvitations,
});

const pendingReceivedInvitations = computed(() =>
  (receivedInvitationsQuery.data.value ?? []).filter((inv) => inv.status === SHARE_INVITATION_STATUSES.pending),
);

// Reuses the existing dashboard-mounted `ShareInvitationDialog`, which opens whenever
// `?invitation_token=` is in the URL. Avoids duplicating the accept/decline + currency-
// mismatch error handling that already lives inside the dialog.
const reviewInvitation = (token: string) => {
  router.push({
    name: route.name ?? ROUTES_NAMES.settingsSharing,
    query: { ...route.query, invitation_token: token },
  });
};

// `route` is derived alongside the row to avoid recomputing it three times per render
// (template binds to `:is`, `:to`, and `:class`).
type DisplayableRow = SharedWithMeRow & { route: ReturnType<typeof routeForRow> };

// Households have their own section on the Sharing page.
const nonHouseholdShares = computed(() =>
  (sharesQuery.data.value ?? []).filter((row) => row.resourceType !== RESOURCE_TYPES.household),
);

const groupedShares = computed(() => {
  const groups: Record<ResourceType, DisplayableRow[]> = {
    [RESOURCE_TYPES.account]: [],
    [RESOURCE_TYPES.household]: [],
    [RESOURCE_TYPES.tracker]: [],
  };
  for (const row of nonHouseholdShares.value) {
    (groups[row.resourceType] ??= []).push({ ...row, route: routeForRow(row) });
  }
  return groups;
});

const leaveTarget = ref<SharedWithMeRow | null>(null);
const leaveOpen = ref(false);
const openLeave = (row: SharedWithMeRow) => {
  leaveTarget.value = row;
  leaveOpen.value = true;
};

const leaveMutation = useMutation({
  mutationFn: leaveShare,
  onSuccess: () => {
    addSuccessNotification(t('pages.sharedWithMe.leaveSuccess'));
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.sharedWithMe });
    // The recipient's resource lists also drop this row. Invalidating both is a no-op for
    // the bucket the row didn't live in, so we don't need to branch on `resourceType`.
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.allAccounts });
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.trackersList });
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.trackersListItem });
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.trackerStats });
    leaveOpen.value = false;
    leaveTarget.value = null;
  },
  onError: (err) => {
    const message = err instanceof ApiErrorResponseError ? err.data?.message : undefined;
    addErrorNotification(message || t('pages.sharedWithMe.leaveError'));
  },
});

const confirmLeave = () => {
  if (!leaveTarget.value) return;
  leaveMutation.mutate({
    resourceType: leaveTarget.value.resourceType,
    resourceId: leaveTarget.value.resourceId,
  });
};

const routeForRow = (row: SharedWithMeRow) => {
  if (row.resourceType === RESOURCE_TYPES.account) {
    return { name: ROUTES_NAMES.account, params: { id: row.resourceId } };
  }
  if (row.resourceType === RESOURCE_TYPES.tracker) {
    return { name: ROUTES_NAMES.plannedTrackerDetails, params: { id: row.resourceId } };
  }
  return null;
};

const isLoading = computed(() => sharesQuery.isLoading.value || receivedInvitationsQuery.isLoading.value);
const isLoadError = computed(() => sharesQuery.isError.value || receivedInvitationsQuery.isError.value);
const isEverythingEmpty = computed(() => !pendingReceivedInvitations.value.length && !nonHouseholdShares.value.length);
</script>

<template>
  <div class="flex flex-col gap-6">
    <SettingsSection v-if="isLoading" :title="$t('pages.sharedWithMe.title')">
      <div class="grid gap-2 p-4">
        <div v-for="i in 2" :key="i" class="bg-muted h-12 w-full animate-pulse rounded-md" />
      </div>
    </SettingsSection>

    <SettingsSection v-else-if="isLoadError" :title="$t('pages.sharedWithMe.title')">
      <p class="text-destructive-text px-4 py-3 text-sm">{{ $t('pages.sharedWithMe.loadError') }}</p>
    </SettingsSection>

    <SettingsSection v-else-if="isEverythingEmpty" :title="$t('pages.sharedWithMe.title')">
      <div class="flex flex-col items-center gap-2 px-4 py-6 text-center">
        <div class="bg-muted flex size-10 items-center justify-center rounded-full">
          <UsersIcon class="text-muted-foreground size-5" />
        </div>
        <p class="text-sm font-medium">{{ $t('pages.sharedWithMe.empty.title') }}</p>
        <p class="text-muted-foreground text-sm">{{ $t('pages.sharedWithMe.empty.description') }}</p>
      </div>
    </SettingsSection>

    <template v-else>
      <SettingsSection v-if="pendingReceivedInvitations.length" :title="$t('pages.sharedWithMe.pending.heading')">
        <div
          v-for="invitation in pendingReceivedInvitations"
          :key="invitation.id"
          class="flex flex-col gap-3 px-4 py-3 @sm/sharing:flex-row @sm/sharing:items-center"
        >
          <div class="flex min-w-0 flex-1 items-center gap-3">
            <div class="bg-primary/10 text-primary-text flex size-9 shrink-0 items-center justify-center rounded-full">
              <MailIcon class="size-4" />
            </div>
            <div class="min-w-0">
              <p class="truncate text-sm font-medium">
                {{ invitation.resourceName ?? $t('pages.sharedWithMe.unnamedResource') }}
              </p>
              <p class="text-muted-foreground truncate text-xs">
                <template v-if="invitation.owner">
                  {{ $t('pages.sharedWithMe.sharedBy', { handle: `@${invitation.owner.username}` }) }}
                  ·
                </template>
                {{ permissionLabel(invitation) }}
              </p>
            </div>
          </div>

          <Button variant="default" size="sm" @click="reviewInvitation(invitation.token)">
            {{ $t('pages.sharedWithMe.pending.review') }}
          </Button>
        </div>
      </SettingsSection>

      <template v-for="(rows, type) in groupedShares" :key="type">
        <SettingsSection v-if="rows.length" :title="$t(SECTION_LABEL_KEY_BY_RESOURCE_TYPE[type])">
          <div
            v-for="row in rows"
            :key="row.shareId"
            class="flex flex-col gap-3 px-4 py-3 @sm/sharing:flex-row @sm/sharing:items-center"
          >
            <component
              :is="row.route ? 'router-link' : 'div'"
              :to="row.route ?? undefined"
              class="flex min-w-0 flex-1 items-center gap-3"
              :class="row.route ? 'hover:opacity-80' : ''"
            >
              <div
                class="bg-primary/10 text-primary-text flex size-9 shrink-0 items-center justify-center rounded-full"
              >
                <component :is="ICON_BY_RESOURCE_TYPE[row.resourceType]" class="size-4" />
              </div>
              <div class="min-w-0">
                <p class="truncate text-sm font-medium">
                  {{ row.resourceName ?? $t('pages.sharedWithMe.unnamedResource') }}
                </p>
                <p class="text-muted-foreground truncate text-xs">
                  {{ $t('pages.sharedWithMe.sharedBy', { handle: `@${row.owner.username}` }) }}
                  ·
                  {{ permissionLabel(row) }}
                </p>
              </div>
            </component>

            <Button
              variant="soft-destructive"
              size="sm"
              :disabled="leaveMutation.isPending.value"
              @click="openLeave(row)"
            >
              <LogOutIcon class="size-4" />
              {{ $t('pages.sharedWithMe.leave') }}
            </Button>
          </div>
        </SettingsSection>
      </template>
    </template>

    <ResponsiveAlertDialog
      v-model:open="leaveOpen"
      :confirm-label="$t('pages.sharedWithMe.leaveConfirm')"
      confirm-variant="destructive"
      :confirm-disabled="leaveMutation.isPending.value"
      @confirm="confirmLeave"
    >
      <template #title>{{ $t('pages.sharedWithMe.leaveTitle') }}</template>
      <template #description>
        {{
          $t('pages.sharedWithMe.leaveDescription', {
            resource: leaveTarget?.resourceName ?? '',
            owner: leaveTarget?.owner.username ?? '',
          })
        }}
      </template>
    </ResponsiveAlertDialog>
  </div>
</template>
