<script setup lang="ts">
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import HintIcon from '@/components/common/hint-icon.vue';
import { Button } from '@/components/lib/ui/button';
import { Switch } from '@/components/lib/ui/switch';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { ensureChunkLoaded } from '@/i18n';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { cn } from '@/lib/utils';
import { TONES } from '@/pages/auth/components/tones';
import { useCurrenciesStore, useOnboardingStore } from '@/stores';
import { ArrowRightIcon } from '@lucide/vue';
import { usePreferredReducedMotion } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import FeatureTourArt from './feature-tour-art.vue';
import {
  type FeatureSlide,
  type FeatureSlideId,
  buildTourSlides,
  isSidebarAreaHidden,
  sidebarAreaPatch,
  slideDescriptionKey,
} from './slides';

const { locale } = useI18n();
const onboardingStore = useOnboardingStore();
const { setupAnswers, isBankLinkingHidden, shouldShowFeatureTour } = storeToRefs(onboardingStore);
const { baseCurrency } = storeToRefs(useCurrenciesStore());
const { data: settings, patchAsync, isPatching } = useUserSettings();
const reducedMotion = usePreferredReducedMotion();

const slides = computed(() => buildTourSlides({ answers: setupAnswers.value }));
const isOpen = ref(false);
const index = ref(0);
const trackRef = ref<HTMLElement | null>(null);
// Slides whose sidebar area was hidden at some point keep their switch, so it can be flipped back.
const sidebarSlides = ref<FeatureSlideId[]>([]);
const isLast = computed(() => index.value === slides.value.length - 1);

watch(
  shouldShowFeatureTour,
  async (show) => {
    if (!show || isOpen.value) return;
    await Promise.all([ensureChunkLoaded('feature-tour'), ensureChunkLoaded('pages/dashboard')]);
    isOpen.value = true;
    trackAnalyticsEvent({ event: 'feature_tour_opened' });
  },
  { immediate: true },
);

const format = ({ amount }: { amount: number }) => {
  const code = baseCurrency.value?.currencyCode ?? 'USD';
  const digits = Number.isInteger(amount) ? 0 : 2;
  try {
    return new Intl.NumberFormat(locale.value, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount);
  } catch {
    return `${amount} ${code}`;
  }
};

// While Back/Next scrolls, the position still reads the old slide for the first half of the
// animation; following it would flip `index` back and forth.
let scrollTarget: number | null = null;

const onScroll = () => {
  const track = trackRef.value;
  if (!track?.clientWidth) return;
  const position = Math.round(Math.abs(track.scrollLeft) / track.clientWidth);
  if (scrollTarget !== null && position !== scrollTarget) return;
  scrollTarget = null;
  index.value = position;
};

const goTo = ({ to }: { to: number }) => {
  const track = trackRef.value;
  if (!track || to < 0 || to >= slides.value.length) return;
  index.value = to;
  scrollTarget = to;
  track.scrollTo({ left: to * track.clientWidth, behavior: reducedMotion.value === 'reduce' ? 'auto' : 'smooth' });
};

const close = ({ finished }: { finished: boolean }) => {
  if (!isOpen.value) return;
  isOpen.value = false;
  trackAnalyticsEvent({
    event: 'feature_tour_closed',
    properties: { slide_index: index.value, slide_count: slides.value.length, finished },
  });
  onboardingStore.closeFeatureTour();
};

const next = () => (isLast.value ? close({ finished: true }) : goTo({ to: index.value + 1 }));

const isInSidebar = ({ slide }: { slide: FeatureSlide }) =>
  !slide.sidebar || !isSidebarAreaHidden({ area: slide.sidebar, settings: settings.value });

watch(
  [slides, settings],
  () => {
    for (const slide of slides.value) {
      if (!isInSidebar({ slide }) && !sidebarSlides.value.includes(slide.id)) sidebarSlides.value.push(slide.id);
    }
  },
  { immediate: true },
);

const setInSidebar = async ({ slide, visible }: { slide: FeatureSlide; visible: boolean }) => {
  if (!slide.sidebar) return;
  // A failed patch already shows an error notification.
  const saved = await patchAsync(sidebarAreaPatch({ area: slide.sidebar, visible })).catch(() => null);
  if (saved) trackAnalyticsEvent({ event: 'feature_tour_sidebar_toggled', properties: { slide: slide.id, visible } });
};
</script>

<template>
  <ResponsiveDialog
    :open="isOpen"
    sr-only-header
    no-internal-scroll
    drawer-custom-indicator
    dialog-content-class="max-w-xl gap-0 overflow-hidden p-0"
    drawer-content-class="overflow-hidden px-0 pb-0"
    @update:open="(open: boolean) => !open && close({ finished: false })"
  >
    <template #title>{{ $t('featureTour.title') }}</template>
    <template #description>{{ $t('featureTour.description') }}</template>

    <div
      class="flex min-h-0 flex-col"
      @keydown.left.prevent="goTo({ to: index - 1 })"
      @keydown.right.prevent="goTo({ to: index + 1 })"
    >
      <div
        ref="trackRef"
        class="no-scrollbar flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
        @scroll.passive="onScroll"
        @pointerdown="scrollTarget = null"
      >
        <section
          v-for="(slide, slideIndex) in slides"
          :key="slide.id"
          role="group"
          aria-roledescription="slide"
          :aria-label="$t('featureTour.position', { current: slideIndex + 1, total: slides.length })"
          :inert="slideIndex !== index || undefined"
          class="flex w-full shrink-0 snap-start flex-col"
        >
          <div :class="cn('flex h-56 items-center justify-center overflow-hidden sm:h-64', TONES[slide.tone].tint)">
            <FeatureTourArt :slide-id="slide.id" :format="format" />
          </div>

          <div class="flex flex-col gap-2 px-6 pt-5 pb-2">
            <span class="flex items-center gap-2 text-sm font-semibold">
              <span :class="cn('size-2 rounded-full bg-current', TONES[slide.tone].text)" />
              {{ $t(`featureTour.slides.${slide.id}.label`) }}
            </span>
            <h3 class="text-xl font-bold">{{ $t(`featureTour.slides.${slide.id}.title`) }}</h3>
            <p class="text-muted-foreground text-sm">
              {{ $t(slideDescriptionKey({ slide, hideBankLinking: isBankLinkingHidden })) }}
            </p>

            <div v-if="sidebarSlides.includes(slide.id)" class="mt-1 flex items-center gap-2">
              <label class="flex cursor-pointer items-center gap-2.5 text-sm font-semibold">
                <Switch
                  :model-value="isInSidebar({ slide })"
                  :disabled="isPatching"
                  @update:model-value="(visible: boolean) => setInSidebar({ slide, visible })"
                />
                {{ $t('featureTour.sidebarToggle') }}
              </label>
              <HintIcon :content="$t('featureTour.sidebarHint')" />
            </div>
          </div>
        </section>
      </div>

      <div class="flex items-center gap-3 px-6 pt-3 pb-5">
        <div class="flex flex-wrap items-center gap-1.5" aria-hidden="true">
          <span
            v-for="(slide, slideIndex) in slides"
            :key="slide.id"
            :class="
              cn(
                'h-1.5 rounded-full transition-all',
                slideIndex === index ? 'bg-foreground w-4' : 'bg-muted-foreground/40 w-1.5',
              )
            "
          />
        </div>
        <div class="ml-auto flex gap-2">
          <Button v-if="index > 0" variant="ghost" @click="goTo({ to: index - 1 })">
            {{ $t('featureTour.back') }}
          </Button>
          <Button @click="next">
            {{ isLast ? $t('featureTour.finish') : $t('featureTour.next') }}
            <ArrowRightIcon v-if="!isLast" class="size-4" />
          </Button>
        </div>
      </div>
    </div>
  </ResponsiveDialog>
</template>
