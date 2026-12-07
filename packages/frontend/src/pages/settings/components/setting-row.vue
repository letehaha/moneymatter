<template>
  <div
    :data-setting-id="settingId"
    :class="cn('flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3', attrs.class as string)"
  >
    <div class="min-w-48 flex-1">
      <div :id="labelId" class="text-sm font-medium">
        {{ label }}
      </div>
      <p
        v-if="description || docsPath || $slots.description"
        class="text-muted-foreground mt-0.5 text-xs leading-relaxed"
      >
        <slot name="description">{{ description }}</slot>
        <DocsLink v-if="docsPath" :path="docsPath" />
      </p>
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
import DocsLink from '@/components/common/docs-link.vue';
import { cn } from '@/lib/utils';
import { useAttrs } from 'vue';

defineOptions({ inheritAttrs: false });

defineProps<{
  label: string;
  description?: string;
  docsPath?: string;
  labelId?: string;
  /** Target for settings search: must match an entry id in `search/entries`. */
  settingId?: string;
}>();

const attrs = useAttrs();
</script>
