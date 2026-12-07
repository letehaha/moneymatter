<script setup lang="ts">
import { cn } from '@/lib/utils';
import type { SetupCatalog } from '@bt/shared/types';
import { useElementSize } from '@vueuse/core';
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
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
  /** Wide panel beside the questions, or a short strip above them on narrow screens. */
  layout: 'panel' | 'strip';
  isFinal: boolean;
}>();

const { locale } = useI18n();

// The scene is laid out at this fixed size; the camera scales the part in focus into view.
const SCENE = { width: 960, height: 760 };
const MAX_SCALE = 1.3;
const FRAME_PADDING = 24;
const REGIONS: Record<PreviewFocus, Record<'panel' | 'strip', CameraRect>> = {
  all: { panel: { x: 0, y: 0, w: 960, h: 760 }, strip: { x: 0, y: 0, w: 720, h: 300 } },
  dashboard: { panel: { x: 236, y: 0, w: 724, h: 760 }, strip: { x: 236, y: 0, w: 478, h: 300 } },
  sidebar: { panel: { x: 0, y: 0, w: 480, h: 620 }, strip: { x: 0, y: 300, w: 236, h: 220 } },
  tags: { panel: { x: 236, y: 0, w: 724, h: 760 }, strip: { x: 724, y: 0, w: 236, h: 300 } },
};

const viewport = useTemplateRef('viewport');
const scene = useTemplateRef('scene');
const { width, height } = useElementSize(viewport);

const clamp = ({ value, min, max }: { value: number; min: number; max: number }) => Math.min(Math.max(value, min), max);

// The viewport is wider than most strip regions, so the window around one is moved back inside the scene.
const keepInScene = (region: CameraRect): CameraRect => {
  const aspect = width.value / height.value;
  const visible = { w: Math.max(region.w, region.h * aspect), h: Math.max(region.h, region.w / aspect) };
  const centerX = clamp({
    value: region.x + region.w / 2,
    min: visible.w / 2,
    max: SCENE.width - visible.w / 2,
  });
  const centerY = clamp({
    value: region.y + region.h / 2,
    min: visible.h / 2,
    max: SCENE.height - visible.h / 2,
  });
  return { ...region, x: centerX - region.w / 2, y: centerY - region.h / 2 };
};

// The strip is too small to show the whole dashboard, so it pans to the widget or sidebar section an answer just added.
const followed = ref<CameraRect | null>(null);
watch(
  () => props.focus,
  () => (followed.value = null),
);
const keysOf = ({ state }: { state: PreviewState }) => [
  ...state.widgets.map((widget) => widget.key),
  ...state.sections.map((key) => `section:${key}`),
];
// A hovered option already shows its widget as a ghost, so ticking it adds nothing to `shown`; follow `committed` too.
watch(
  (): [string[], string[]] => [keysOf({ state: props.shown }), keysOf({ state: props.committed })],
  async ([shownKeys, committedKeys], [previousShown, previousCommitted]) => {
    const added =
      shownKeys.find((key) => !previousShown.includes(key)) ??
      committedKeys.find((key) => !previousCommitted.includes(key));
    if (props.layout === 'panel' || !added) return;
    await nextTick();
    const cell = scene.value?.querySelector<HTMLElement>(`[data-preview-key="${added}"]`);
    if (!cell) return;
    // Frame every widget of the same kind, so a second tag analysis shows beside the first.
    const { previewWidget } = cell.dataset;
    const cells = previewWidget
      ? [...scene.value!.querySelectorAll<HTMLElement>(`[data-preview-widget="${previewWidget}"]`)]
      : [cell];
    const left = Math.min(...cells.map((item) => item.offsetLeft));
    const top = Math.min(...cells.map((item) => item.offsetTop));
    const right = Math.max(...cells.map((item) => item.offsetLeft + item.offsetWidth));
    const bottom = Math.max(...cells.map((item) => item.offsetTop + item.offsetHeight));
    const base = REGIONS[props.focus].strip;
    const w = Math.max(base.w, right - left + FRAME_PADDING);
    const h = Math.max(base.h, bottom - top + FRAME_PADDING);
    followed.value = { x: (left + right) / 2 - w / 2, y: (top + bottom) / 2 - h / 2, w, h };
  },
);

const camera = computed(() => {
  if (!width.value || !height.value) return null;
  const region =
    props.isFinal || props.layout === 'panel'
      ? REGIONS[props.focus].panel
      : keepInScene(followed.value ?? REGIONS[props.focus].strip);
  const { x, y, scale } = fitCamera({
    region,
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
        ref="scene"
        aria-hidden="true"
        :class="
          cn(
            'absolute top-0 left-0 flex origin-top-left gap-4 transition-transform duration-250 ease-out will-change-transform motion-reduce:transition-none',
            !camera && 'invisible',
          )
        "
        :style="{ width: `${SCENE.width}px`, height: `${SCENE.height}px`, transform: camera ?? undefined }"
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
