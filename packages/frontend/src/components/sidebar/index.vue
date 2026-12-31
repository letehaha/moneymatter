<script setup lang="ts">
import FeedbackIcon from '@/components/common/icons/feedback-icon.vue';
import ResizeHandle from '@/components/common/resize-handle.vue';
import FeedbackDialog from '@/components/dialogs/feedback-dialog.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { Card, CardContent, CardHeader } from '@/components/lib/ui/card';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useFeedbackAttention } from '@/composable/use-feedback-attention';
import { useResizableWidth } from '@/composable/use-resizable-width';
import { useSupportButton } from '@/composable/use-support-button';
import { HeartIcon, PanelLeftIcon } from '@lucide/vue';
import { unrefElement } from '@vueuse/core';

import AccountsView from './accounts-view/index.vue';
import HideAmountsButton from './hide-amounts-button.vue';
import ManageSidebarButton from './manage-sidebar-button.vue';
import NavigationLinks from './navigation-links.vue';
import UserMenu from './user-menu.vue';
import { useSidebarCollapsed } from './use-sidebar-collapsed';

defineProps<{ mobileView?: boolean }>();

const { isCollapsed } = useSidebarCollapsed();
const { width, startResize, resetWidth } = useResizableWidth({
  storageKey: 'sidebar:width',
  minWidth: 220,
  maxWidth: 420,
  defaultWidth: 300,
  edge: 'right',
});
// Matches the `min-h-25` floor on the accounts block.
const ACCOUNTS_MIN_HEIGHT = 100;
const NAV_MIN_HEIGHT = 64;
// Not reactive, so a saved height is never re-clamped against the DOM as measured at mount.
const els: { navScroll?: HTMLElement | null; nav?: HTMLElement | null; accounts?: HTMLElement | null } = {};

// Until the first drag the nav keeps its natural height. The max is the height it renders at, and CSS keeps the
// accounts floor when the window shrinks.
const {
  width: navHeight,
  isDefault: isNavHeightAuto,
  startResize: startNavResize,
  resetWidth: resetNavHeight,
} = useResizableWidth({
  storageKey: 'sidebar:nav-height',
  minWidth: NAV_MIN_HEIGHT,
  maxWidth: () =>
    els.navScroll && els.nav && els.accounts
      ? Math.min(els.nav.offsetHeight, els.navScroll.offsetHeight + els.accounts.offsetHeight - ACCOUNTS_MIN_HEIGHT)
      : Infinity,
  defaultWidth: Infinity,
  edge: 'bottom',
});

const { isPulsing: isFeedbackPulsing, onClick: onFeedbackClick } = useFeedbackAttention();
const { isSupportButtonVisible, openSupport } = useSupportButton();
</script>

<template>
  <component
    :is="mobileView ? 'div' : Card"
    class="relative flex h-full flex-col rounded-none"
    :class="!mobileView && 'bg-background dark:bg-card'"
    :style="mobileView ? undefined : { width: `${width}px` }"
  >
    <ResizeHandle
      v-if="!mobileView"
      edge="right"
      :label="$t('sidebar.resize')"
      @start="startResize"
      @reset="resetWidth"
    />
    <CardHeader class="h-14 px-4 py-3">
      <div class="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <img src="/img/logo.svg" alt="" class="size-6 shrink-0" />
        MoneyMatter
      </div>
    </CardHeader>
    <CardContent class="flex max-h-[calc(100%-56px)] grow flex-col gap-3 px-3 pt-0 pb-3 sm:p-3 sm:pt-0">
      <!-- Scrolls when many pages sit at the top level, so the footer never leaves the screen. -->
      <ScrollArea
        :ref="(el) => (els.navScroll = unrefElement(el as HTMLElement))"
        class="-mx-1 flex min-h-0 flex-col"
        viewport-class="min-h-0 px-1"
        :style="!mobileView && !isNavHeightAuto ? { maxHeight: `${navHeight}px` } : undefined"
      >
        <nav :ref="(el) => (els.nav = unrefElement(el as HTMLElement))" class="relative isolate grid gap-0.5">
          <NavigationLinks />
        </nav>
      </ScrollArea>

      <div class="bg-border/50 relative mx-1 h-px shrink-0">
        <ResizeHandle
          v-if="!mobileView"
          edge="bottom"
          :label="$t('sidebar.resizeNavigation')"
          @start="startNavResize"
          @reset="resetNavHeight"
        />
      </div>

      <AccountsView :ref="(el) => (els.accounts = unrefElement(el as HTMLElement))" />

      <div v-if="!mobileView" class="bg-border/50 mx-1 h-px shrink-0" />

      <UserMenu :elevated="mobileView">
        <template #actions>
          <HideAmountsButton />
          <ManageSidebarButton />
          <DesktopOnlyTooltip v-if="!mobileView" :content="$t('sidebar.collapse')">
            <UiButton
              variant="ghost"
              size="icon-sm"
              class="ml-auto"
              :aria-label="$t('sidebar.collapse')"
              @click="isCollapsed = true"
            >
              <PanelLeftIcon class="size-4" />
            </UiButton>
          </DesktopOnlyTooltip>
          <template v-else>
            <FeedbackDialog>
              <UiButton
                variant="ghost"
                size="icon-sm"
                :class="{ 'feedback-pulse': isFeedbackPulsing }"
                :aria-label="$t('header.feedback')"
                @click="onFeedbackClick"
              >
                <FeedbackIcon class="text-primary-text size-4" />
              </UiButton>
            </FeedbackDialog>
            <UiButton
              v-if="isSupportButtonVisible"
              variant="ghost"
              size="icon-sm"
              :aria-label="$t('header.support')"
              @click="openSupport"
            >
              <HeartIcon class="text-heart size-4 fill-current" />
            </UiButton>
          </template>
        </template>
      </UserMenu>
    </CardContent>
  </component>
</template>
