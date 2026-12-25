<script setup lang="ts">
import UiButton from '@/components/lib/ui/button/Button.vue';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { SlidersHorizontalIcon } from '@lucide/vue';

import { useSidebarEditor } from './use-sidebar-editor';

withDefaults(defineProps<{ size?: 'icon' | 'icon-sm'; side?: 'top' | 'right' }>(), { size: 'icon-sm', side: 'top' });

const { isOpen, toggle } = useSidebarEditor();
</script>

<template>
  <DesktopOnlyTooltip :content="$t('sidebar.manage.title')" :side="side">
    <UiButton
      variant="ghost"
      :size="size"
      :class="isOpen && 'bg-accent hover:bg-accent'"
      :aria-label="$t('sidebar.manage.title')"
      :aria-expanded="isOpen"
      @click="toggle"
    >
      <SlidersHorizontalIcon class="size-4" />
    </UiButton>
  </DesktopOnlyTooltip>
</template>
