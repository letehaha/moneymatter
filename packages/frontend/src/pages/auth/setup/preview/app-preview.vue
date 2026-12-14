<script setup lang="ts">
import { cn } from '@/lib/utils';
import type { SetupCatalog } from '@bt/shared/types';
import { useElementSize } from '@vueuse/core';
import { computed, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';

import { type CameraRect, type PreviewFocus, type PreviewState, fitCamera } from './build-preview';
import PreviewDashboard from './preview-dashboard.vue';
import PreviewSidebar from './preview-sidebar.vue';

const props = defineProps<{
  /** The answers as picked, plus the option under the pointer or focus. */
  shown: PreviewState;
  committed: PreviewState;
  focus: PreviewFocus;
  currencyCode: string | null;
  catalog: SetupCatalog | undefined;
  title: string;
  isFinal: boolean;
}>();

const { locale } = useI18n();

// The scene is laid out at this fixed size; the camera scales the part in focus into view.
const MAX_SCALE = 1.3;
const REGIONS: Record<PreviewFocus, CameraRect> = {
  all: { x: 0, y: 0, w: 960, h: 760 },
  dashboard: { x: 236, y: 0, w: 724, h: 760 },
  sidebar: { x: 0, y: 0, w: 480, h: 620 },
  tags: { x: 236, y: 0, w: 724, h: 760 },
};
const SCENE = REGIONS.all;

const viewport = useTemplateRef('viewport');
const { width, height } = useElementSize(viewport);

const camera = computed(() => {
  if (!width.value || !height.value) return null;
  const { x, y, scale } = fitCamera({
    region: REGIONS[props.focus],
    viewport: { width: width.value, height: height.value },
    maxScale: MAX_SCALE,
  });
  return `translate(${x}px, ${y}px) scale(${scale})`;
});

const format = ({ amount }: { amount: number }) => {
  const code = props.currencyCode ?? 'USD';
  try {
    return new Intl.NumberFormat(locale.value, { style: 'currency', currency: code, maximumFractionDigits: 0 }).format(
      amount,
    );
  } catch {
    return `${amount} ${code}`;
  }
};
</script>

<template>
  <section
    data-onboarding-handoff
    :class="
      cn(
        'bg-muted/40 flex min-w-0 flex-col gap-3 rounded-3xl border p-4 transition-[box-shadow] duration-200',
        isFinal && 'border-primary/60 ring-primary/10 ring-6',
      )
    "
  >
    <span class="text-muted-foreground text-sm font-semibold">{{ title }}</span>
    <div
      ref="viewport"
      role="img"
      :aria-label="$t('auth.welcome.preview.label')"
      class="relative min-h-0 flex-1 overflow-hidden rounded-2xl"
    >
      <div
        aria-hidden="true"
        :class="
          cn(
            'absolute top-0 left-0 flex origin-top-left gap-4 transition-transform duration-250 ease-out will-change-transform motion-reduce:transition-none',
            !camera && 'invisible',
          )
        "
        :style="{ width: `${SCENE.w}px`, height: `${SCENE.h}px`, transform: camera ?? undefined }"
      >
        <PreviewSidebar :shown="shown" :committed="committed" :show-slots="!isFinal" :format="format" />
        <PreviewDashboard
          :shown="shown"
          :committed="committed"
          :focus="focus"
          :show-slots="!isFinal"
          :catalog="catalog"
          :format="format"
        />
      </div>
    </div>
  </section>
</template>
