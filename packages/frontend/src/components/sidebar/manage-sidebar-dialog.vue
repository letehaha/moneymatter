<script setup lang="ts">
import { LIST_DRAG_PROPS } from '@/common/const/list-drag-props';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { useNotificationCenter } from '@/components/notification-center';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { cn } from '@/lib/utils';
import { ChevronRightIcon } from '@lucide/vue';
import { createReusableTemplate } from '@vueuse/core';
import { onBeforeUnmount, ref, useId, watch, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { VueDraggable } from 'vue-draggable-plus';

import ManageSidebarRow from './manage-sidebar-row.vue';
import { SIDEBAR_NAV_GROUPS, SIDEBAR_NAV_PAGES, type SidebarNavGroupId } from './nav-items';
import type { NavPageNode } from './nav-tree';
import { buildSidebarPatch, createSidebarDraft, draftToSettings } from './sidebar-draft';
import { useSidebarNavCollapse } from './use-nav-collapse';
import { type SidebarSettings, useSidebarEditor } from './use-sidebar-editor';
import { SIDEBAR_SECTION_META } from './use-sidebar-sections';

const isOpen = defineModel<boolean>('open', { required: true });

const DRAG_PROPS = { ...LIST_DRAG_PROPS, swapThreshold: 0.65, fallbackOnBody: true } as const;
const PAGES_GROUP = 'sidebar-nav';
// Groups don't nest, so a group's own list takes pages only.
const GROUP_CHILDREN_DROP = {
  name: PAGES_GROUP,
  put: (_to: unknown, _from: unknown, dragged: HTMLElement) => dragged.dataset.navGroup === undefined,
};
// A `put` function skips the library's same-group check, so sections must be kept from leaving their own list.
const SECTIONS_GROUP = { name: 'sidebar-sections', pull: false } as const;

const [DefineEditor, Editor] = createReusableTemplate();
const [DefineActions, Actions] = createReusableTemplate();

const { t } = useI18n();
const { addSuccessNotification } = useNotificationCenter();
const { data: userSettings, isError, isPaused, refetch, patch, isPatching } = useUserSettings();

/** The settings the draft started from. Null until they load. */
const savedSettings = ref<SidebarSettings | null>(null);
const draft = ref(createSidebarDraft({ settings: {} }));

watch(
  // Whether settings exist, not their value: an update while editing must not reset the draft.
  [isOpen, () => !!userSettings.value],
  ([open]) => {
    if (!open) return;
    const settings = userSettings.value;
    if (settings) {
      savedSettings.value = settings;
      draft.value = createSidebarDraft({ settings });
    } else {
      refetch();
    }
  },
  { immediate: true },
);

const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);
const { preview, isSaving } = useSidebarEditor();
watchEffect(() => {
  preview.value =
    isOpen.value && savedSettings.value && !isMobile.value ? draftToSettings({ draft: draft.value }) : null;
});
watchEffect(() => {
  isSaving.value = isPatching.value;
});
onBeforeUnmount(() => {
  isOpen.value = false;
  isSaving.value = false;
  preview.value = null;
});

const panelTitleId = useId();
const panelRef = ref<HTMLElement | null>(null);
watch(panelRef, (panel) => panel?.focus());
let opener: Element | null = null;
watch(
  isOpen,
  (open) => {
    if (open) opener = document.activeElement;
    else if (panelRef.value?.contains(document.activeElement)) (opener as HTMLElement | null)?.focus();
  },
  { immediate: true },
);

const collapsedGroups = ref(new Set<SidebarNavGroupId>());
const isGroupOpen = ({ id }: { id: SidebarNavGroupId }) => isMobile.value || !collapsedGroups.value.has(id);
const toggleGroup = ({ id }: { id: SidebarNavGroupId }) => {
  if (!collapsedGroups.value.delete(id)) collapsedGroups.value.add(id);
};

const groupToggleLabel = ({ id }: { id: SidebarNavGroupId }) =>
  t(isGroupOpen({ id }) ? 'sidebar.manage.collapseGroup' : 'sidebar.manage.expandGroup', {
    group: t(SIDEBAR_NAV_GROUPS[id].labelKey),
  });

const { setSectionOpen } = useSidebarNavCollapse();
/** The sidebar keeps one group open at a time, so a change inside a closed one would go unseen. */
const revealGroup = ({ id }: { id: SidebarNavGroupId }) => {
  if (!isMobile.value) setSectionOpen({ id, open: true });
};

const isGroupShown = ({ children }: { children: NavPageNode[] }) => children.some(({ id }) => draft.value.pages[id]);
const setGroupShown = ({ children, shown }: { children: NavPageNode[]; shown: boolean }) => {
  for (const { id } of children) draft.value.pages[id] = shown;
};

const reset = () => {
  draft.value = createSidebarDraft({ settings: {} });
};

const close = () => {
  isOpen.value = false;
};

const save = () => {
  if (isPatching.value || !savedSettings.value) return;
  // Save is disabled while it runs, and a disabled button drops the focus out of the panel.
  panelRef.value?.focus();
  patch(buildSidebarPatch({ draft: draft.value, settings: savedSettings.value }), {
    onSuccess: () => {
      addSuccessNotification(t('sidebar.manage.saved'));
      close();
    },
  });
};
</script>

<template>
  <DefineEditor>
    <div v-if="!savedSettings && (isError || isPaused)" class="grid justify-items-start gap-3" role="alert">
      <p class="text-sm">{{ $t('sidebar.manage.loadFailed') }}</p>
      <Button variant="outline" size="sm" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
    </div>
    <div v-else-if="!savedSettings" class="grid gap-0.5" aria-hidden="true">
      <div v-for="row in 12" :key="row" class="bg-muted/30 h-9 animate-pulse rounded-md" />
    </div>
    <!-- data-vaul-no-drag keeps the mobile drawer from treating a drag as a swipe to close. -->
    <div v-else class="grid gap-6" data-vaul-no-drag :inert="isPatching">
      <section :aria-labelledby="`${panelTitleId}-menu`">
        <h3 :id="`${panelTitleId}-menu`" class="mb-1 text-sm font-semibold">{{ $t('sidebar.manage.menu') }}</h3>
        <VueDraggable v-model="draft.tree" :group="PAGES_GROUP" v-bind="DRAG_PROPS" class="flex flex-col gap-0.5 pb-4">
          <div v-for="node in draft.tree" :key="node.id" :data-nav-group="node.children ? '' : undefined">
            <template v-if="node.children">
              <ManageSidebarRow
                :icon="SIDEBAR_NAV_GROUPS[node.id].icon"
                :label="$t(SIDEBAR_NAV_GROUPS[node.id].labelKey)"
                :hide-switch="!node.children.length"
                :visible="isGroupShown({ children: node.children })"
                @update:visible="(shown) => setGroupShown({ children: node.children, shown })"
              >
                <DesktopOnlyTooltip v-if="!isMobile" :content="groupToggleLabel({ id: node.id })">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    class="hover:bg-transparent"
                    :aria-label="groupToggleLabel({ id: node.id })"
                    :aria-expanded="isGroupOpen({ id: node.id })"
                    @click="toggleGroup({ id: node.id })"
                  >
                    <ChevronRightIcon
                      :class="cn('size-4 transition-transform', isGroupOpen({ id: node.id }) && 'rotate-90')"
                    />
                  </Button>
                </DesktopOnlyTooltip>
              </ManageSidebarRow>
              <div v-show="isGroupOpen({ id: node.id })" class="relative">
                <span
                  v-if="!node.children.length"
                  class="text-muted-foreground pointer-events-none absolute inset-0 flex items-center pl-8 text-sm"
                >
                  {{ $t('sidebar.manage.emptyGroup') }}
                </span>
                <VueDraggable
                  v-model="node.children"
                  :group="GROUP_CHILDREN_DROP"
                  v-bind="DRAG_PROPS"
                  class="flex min-h-9 flex-col gap-0.5"
                  @add="revealGroup({ id: node.id })"
                  @update="revealGroup({ id: node.id })"
                >
                  <ManageSidebarRow
                    v-for="page in node.children"
                    :key="page.id"
                    v-model:visible="draft.pages[page.id]"
                    class="pl-8"
                    :icon="SIDEBAR_NAV_PAGES[page.id].icon"
                    :label="$t(SIDEBAR_NAV_PAGES[page.id].labelKey)"
                    @update:visible="revealGroup({ id: node.id })"
                  />
                </VueDraggable>
              </div>
            </template>
            <ManageSidebarRow
              v-else
              v-model:visible="draft.pages[node.id]"
              :icon="SIDEBAR_NAV_PAGES[node.id].icon"
              :label="$t(SIDEBAR_NAV_PAGES[node.id].labelKey)"
            />
          </div>
        </VueDraggable>
      </section>

      <section :aria-labelledby="`${panelTitleId}-sections`">
        <h3 :id="`${panelTitleId}-sections`" class="mb-1 text-sm font-semibold">
          {{ $t('sidebar.manage.accountSections') }}
        </h3>
        <VueDraggable
          v-model="draft.sectionOrder"
          :group="SECTIONS_GROUP"
          v-bind="DRAG_PROPS"
          class="flex flex-col gap-0.5"
        >
          <ManageSidebarRow
            v-for="key in draft.sectionOrder"
            :key="key"
            v-model:visible="draft.sections[key]"
            :icon="SIDEBAR_SECTION_META[key].icon"
            :label="$t(SIDEBAR_SECTION_META[key].labelKey)"
          />
        </VueDraggable>
      </section>
    </div>
  </DefineEditor>

  <DefineActions>
    <div class="flex w-full items-center gap-2">
      <Button variant="secondary" class="mr-auto" :disabled="!savedSettings || isPatching" @click="reset">
        {{ $t('sidebar.manage.reset') }}
      </Button>
      <Button variant="outline" :disabled="isPatching" @click="close">{{ $t('common.actions.cancel') }}</Button>
      <Button :disabled="isPatching || !savedSettings" @click="save">{{
        isPatching ? $t('common.actions.saving') : $t('common.actions.save')
      }}</Button>
    </div>
  </DefineActions>

  <ResponsiveDialog v-if="isMobile" v-model:open="isOpen" :dismissible="!isPatching">
    <template #title>{{ $t('sidebar.manage.title') }}</template>
    <template #description>{{ $t('sidebar.manage.description') }}</template>
    <Editor />
    <template #footer>
      <Actions />
    </template>
  </ResponsiveDialog>

  <!-- Zero-width, so the panel starts at the sidebar's edge at any sidebar width without moving the page. -->
  <div v-else-if="isOpen" class="relative z-(--z-dialog) w-0">
    <section
      ref="panelRef"
      role="dialog"
      tabindex="-1"
      :aria-labelledby="panelTitleId"
      class="bg-card border-border animate-in fade-in-0 slide-in-from-left-2 absolute top-3 left-3 grid max-h-[calc(100dvh-1.5rem)] w-90 grid-rows-[auto_minmax(0,1fr)_auto] gap-4 overflow-hidden rounded-lg border p-4 shadow-lg outline-hidden"
      @keydown.esc="!isPatching && close()"
    >
      <h2 :id="panelTitleId" class="px-2 text-lg font-semibold tracking-tight">{{ $t('sidebar.manage.title') }}</h2>
      <ScrollArea class="-mx-1 min-h-0" viewport-class="px-1">
        <Editor />
      </ScrollArea>
      <Actions />
    </section>
  </div>
</template>
