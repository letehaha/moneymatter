<script setup lang="ts">
import HintIcon from '@/components/common/hint-icon.vue';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useHint } from '@/composable/use-hint';
import { InfoIcon, XIcon } from '@lucide/vue';

const props = defineProps<{
  /** Dismissal is remembered per id on this device. */
  id: string;
  text: string;
  /** Render both with the same id: the callout shows until dismissed, the icon (for a label) after. */
  variant: 'callout' | 'icon';
}>();

const { isNew, dismiss } = useHint({ id: () => props.id });
</script>

<template>
  <HintIcon v-if="variant === 'icon' && !isNew" :content="text" size="sm" />
  <div
    v-else-if="variant === 'callout' && isNew"
    class="border-primary-text/20 bg-primary/10 flex items-start gap-2.5 rounded-lg border py-2 pr-1.5 pl-3"
  >
    <InfoIcon class="text-primary-text mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <p class="text-muted-foreground flex-1 text-xs leading-relaxed">{{ text }}</p>
    <DesktopOnlyTooltip :content="$t('common.ui.close')">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        class="size-6 shrink-0"
        :aria-label="$t('common.ui.close')"
        @click="dismiss"
      >
        <XIcon class="size-3.5" />
      </Button>
    </DesktopOnlyTooltip>
  </div>
</template>
