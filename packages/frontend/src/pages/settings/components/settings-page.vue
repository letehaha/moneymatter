<template>
  <div :class="cn('flex max-w-3xl flex-col gap-6', attrs.class as string)">
    <header class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div class="min-w-0 flex-1 basis-64">
        <div :class="cn('flex items-center', $slots.icon ? 'gap-2' : 'gap-1')">
          <DesktopOnlyTooltip v-if="back" :content="back.label">
            <Button as-child variant="ghost" size="icon-sm" class="-ml-2 shrink-0">
              <RouterLink :to="back.to" :aria-label="back.label">
                <ChevronLeftIcon class="size-4" />
              </RouterLink>
            </Button>
          </DesktopOnlyTooltip>
          <slot name="icon" />
          <h2 class="min-w-0 text-xl font-semibold wrap-break-word">{{ title }}</h2>
          <slot name="title-suffix" />
        </div>
        <p v-if="description || $slots.description" class="text-muted-foreground mt-1 text-sm">
          <slot name="description">{{ description }}</slot>
        </p>
      </div>
      <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2">
        <slot name="actions" />
      </div>
    </header>

    <slot />
  </div>
</template>

<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { cn } from '@/lib/utils';
import { ChevronLeftIcon } from '@lucide/vue';
import { computed, inject, useAttrs } from 'vue';
import { RouterLink } from 'vue-router';

import { SETTINGS_BACK_LINK, type SettingsBackLink } from '../settings-pages';

defineOptions({ inheritAttrs: false });

const props = defineProps<{
  title: string;
  description?: string;
  /** A page nested under another settings page points back to it; others get the layout's link. */
  backTo?: SettingsBackLink;
}>();

const attrs = useAttrs();
const layoutBack = inject(SETTINGS_BACK_LINK, null);
const back = computed(() => props.backTo ?? layoutBack?.value ?? null);
</script>
