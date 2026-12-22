<template>
  <span class="text-sm font-medium">
    {{ head }}
    <span :class="head && 'whitespace-nowrap'">
      {{ lastWord }}
      <ResponsiveTooltip :delay-duration="100" :content="tooltip" content-class-name="max-w-60">
        <InfoIcon class="text-muted-foreground inline size-3.5 -translate-y-px cursor-help" @click.prevent.stop />
      </ResponsiveTooltip>
    </span>
  </span>
</template>

<script lang="ts" setup>
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import { InfoIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{ tooltip: string; label?: string }>();

const { t } = useI18n();

// The last word and the icon share a no-wrap span, so the icon never lands alone on a new line.
const words = computed(() => (props.label ?? t('dashboard.widgets.common.includePlanned')).split(' '));
const head = computed(() => words.value.slice(0, -1).join(' '));
const lastWord = computed(() => words.value.at(-1));
</script>
