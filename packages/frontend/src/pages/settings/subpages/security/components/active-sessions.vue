<template>
  <SettingsSection
    setting-id="active-sessions"
    :title="$t('settings.security.activeSessions.title')"
    :description="$t('settings.security.activeSessions.description')"
  >
    <template v-if="!isLoading && !loadFailed && otherSessions.length > 0" #actions>
      <Button variant="outline-destructive" size="xs" @click="handleRevokeAll">
        <LogOutIcon class="size-4" />
        {{ $t('settings.security.activeSessions.revokeAllButton') }}
      </Button>
    </template>

    <div v-if="isLoading" class="flex items-center justify-center py-8">
      <Loader2Icon class="text-muted-foreground size-6 animate-spin" />
    </div>

    <div
      v-else-if="loadFailed"
      data-testid="sessions-load-error"
      class="flex flex-col items-center gap-3 px-4 py-8 text-center"
    >
      <p class="text-destructive-text text-sm">{{ $t('settings.security.activeSessions.loadError') }}</p>
      <Button data-testid="sessions-retry" variant="outline" size="sm" @click="retryLoad">
        {{ $t('common.actions.retry') }}
      </Button>
    </div>

    <p v-else-if="sessions.length === 0" class="text-muted-foreground px-4 py-8 text-center text-sm">
      {{ $t('settings.security.activeSessions.noSessions') }}
    </p>

    <template v-else>
      <div
        v-for="session in sessions"
        :key="session.id"
        data-testid="session-item"
        :class="cn('flex items-center gap-3 px-4 py-3', session.isCurrent && 'bg-primary/5')"
      >
        <div class="bg-muted flex size-8 shrink-0 items-center justify-center rounded-md">
          <component :is="getDeviceIcon(session.userAgent)" class="text-muted-foreground size-4" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <p class="text-sm font-medium">{{ parseUserAgent(session.userAgent) }}</p>
            <span
              v-if="session.isCurrent"
              class="bg-primary/10 text-primary-text rounded-full px-2 py-0.5 text-xs font-medium"
            >
              {{ $t('settings.security.activeSessions.currentBadge') }}
            </span>
          </div>
          <p class="text-muted-foreground text-xs">
            {{ session.ipAddress || $t('settings.security.activeSessions.unknownLocation') }}
            ·
            {{
              $t('settings.security.activeSessions.lastActive', {
                date: formatDate(session.updatedAt || session.createdAt),
              })
            }}
          </p>
        </div>
        <DesktopOnlyTooltip v-if="!session.isCurrent" :content="$t('settings.security.activeSessions.revokeButton')">
          <Button
            variant="ghost-destructive"
            size="icon-sm"
            :aria-label="$t('settings.security.activeSessions.revokeButton')"
            :disabled="isRevokingSession === session.token"
            @click="handleRevokeSession(session.token)"
          >
            <Loader2Icon v-if="isRevokingSession === session.token" class="size-4 animate-spin" />
            <LogOutIcon v-else class="size-4" />
          </Button>
        </DesktopOnlyTooltip>
      </div>
    </template>
  </SettingsSection>
</template>

<script setup lang="ts">
import { getAuthSessions } from '@/api/user';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const/vue-query';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useNotificationCenter } from '@/components/notification-center';
import { UnexpectedError, getAuthErrorMessage } from '@/js/errors';
import { authClient, getSession } from '@/lib/auth-client';
import { cn } from '@/lib/utils';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import type { AuthSessionInfo } from '@bt/shared/types';
import { Loader2Icon, LogOutIcon, MonitorIcon, SmartphoneIcon, TabletIcon } from '@lucide/vue';
import { format } from 'date-fns';
import { useQuery } from '@tanstack/vue-query';
import { type Component, computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

type Session = AuthSessionInfo & { isCurrent: boolean };

const { addErrorNotification, addSuccessNotification } = useNotificationCenter();
const { t } = useI18n();

const isRevokingSession = ref<string | null>(null);

const sessionsQuery = useQuery({
  queryKey: VUE_QUERY_CACHE_KEYS.authSessions,
  queryFn: async (): Promise<Session[]> => {
    const currentSession = await getSession();
    if (currentSession.error) throw new UnexpectedError(currentSession.error.message, currentSession.error);
    const currentToken = currentSession.data?.session.token ?? null;

    const result = await getAuthSessions();
    return (
      result
        .map((s) => ({ ...s, isCurrent: s.token === currentToken }))
        // Current session first
        .sort((a, b) => (a.isCurrent ? -1 : b.isCurrent ? 1 : 0))
    );
  },
});
const sessions = computed(() => sessionsQuery.data.value ?? []);
// A failed refetch keeps showing the cached list.
const loadFailed = computed(() => sessionsQuery.isError.value && !sessionsQuery.data.value);
const isLoading = computed(() => sessionsQuery.isPending.value || (loadFailed.value && sessionsQuery.isFetching.value));

const otherSessions = computed(() => sessions.value.filter((s) => !s.isCurrent));

const formatDate = (dateStr: string | Date) => {
  const date = dateStr instanceof Date ? dateStr : new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return t('settings.security.activeSessions.timeAgo.justNow');
  if (diffMins < 60) return t('settings.security.activeSessions.timeAgo.minutesAgo', { count: diffMins });
  if (diffHours < 24) return t('settings.security.activeSessions.timeAgo.hoursAgo', { count: diffHours });
  if (diffDays < 7) return t('settings.security.activeSessions.timeAgo.daysAgo', { count: diffDays });

  return format(date, 'P');
};

const parseUserAgent = (userAgent: string | null | undefined): string => {
  if (!userAgent) return t('settings.security.activeSessions.deviceTypes.unknownDevice');

  // Simple parsing for common browsers
  if (userAgent.includes('Chrome') && !userAgent.includes('Edg')) {
    const match = userAgent.match(/Chrome\/(\d+)/);
    return `Chrome ${match?.[1] || ''}`;
  }
  if (userAgent.includes('Firefox')) {
    const match = userAgent.match(/Firefox\/(\d+)/);
    return `Firefox ${match?.[1] || ''}`;
  }
  if (userAgent.includes('Safari') && !userAgent.includes('Chrome')) {
    const match = userAgent.match(/Version\/(\d+)/);
    return `Safari ${match?.[1] || ''}`;
  }
  if (userAgent.includes('Edg')) {
    const match = userAgent.match(/Edg\/(\d+)/);
    return `Edge ${match?.[1] || ''}`;
  }

  return t('settings.security.activeSessions.deviceTypes.unknownBrowser');
};

const getDeviceIcon = (userAgent: string | null | undefined): Component => {
  if (!userAgent) return MonitorIcon;

  if (userAgent.includes('Mobile') || userAgent.includes('Android') || userAgent.includes('iPhone')) {
    return SmartphoneIcon;
  }
  if (userAgent.includes('iPad') || userAgent.includes('Tablet')) {
    return TabletIcon;
  }

  return MonitorIcon;
};

const retryLoad = () => sessionsQuery.refetch();

const handleRevokeSession = async (token: string) => {
  try {
    isRevokingSession.value = token;
    const { error } = await authClient.revokeSession({ token });
    if (error) throw new UnexpectedError(error.message, error);
    addSuccessNotification(t('settings.security.activeSessions.notifications.revokeSuccess'));
    await sessionsQuery.refetch();
  } catch (error) {
    addErrorNotification(
      await getAuthErrorMessage({ error, fallbackKey: 'settings.security.activeSessions.notifications.revokeFailed' }),
    );
  } finally {
    isRevokingSession.value = null;
  }
};

const handleRevokeAll = async () => {
  try {
    const { error } = await authClient.revokeOtherSessions();
    if (error) throw new UnexpectedError(error.message, error);
    addSuccessNotification(t('settings.security.activeSessions.notifications.revokeAllSuccess'));
    await sessionsQuery.refetch();
  } catch (error) {
    addErrorNotification(
      await getAuthErrorMessage({
        error,
        fallbackKey: 'settings.security.activeSessions.notifications.revokeAllFailed',
      }),
    );
  }
};
</script>
