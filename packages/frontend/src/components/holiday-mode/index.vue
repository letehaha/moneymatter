<template>
  <HolidayFrame
    :content-width="isEnabled ? buttonSize * 2 + 1 : buttonSize"
    :content-height="buttonSize"
    :lit="isEnabled"
  >
    <DesktopOnlyTooltip v-if="isEnabled" :content="musicLabel">
      <Button
        variant="success"
        :size="compact ? 'icon-sm' : 'icon'"
        :class="cn(TREE_BUTTON_CLASS, 'rounded-r-none')"
        :aria-label="musicLabel"
        @click="toggleMusic"
      >
        <PauseIcon v-if="isMusicPlaying" class="size-4" />
        <PlayIcon v-else class="size-4" />
      </Button>
    </DesktopOnlyTooltip>

    <DesktopOnlyTooltip :content="$t('header.holidayMode.toggle')">
      <Button
        variant="success"
        :size="compact ? 'icon-sm' : 'icon'"
        :class="cn(TREE_BUTTON_CLASS, isEnabled && 'rounded-l-none')"
        :aria-label="$t('header.holidayMode.toggle')"
        :aria-pressed="isEnabled"
        @click="toggleMode"
      >
        <TreePineIcon class="size-5" />
      </Button>
    </DesktopOnlyTooltip>
  </HolidayFrame>

  <HolidayLights v-if="isEnabled" class="absolute inset-x-0 top-full" />
</template>

<script setup lang="ts">
// Public domain recording: https://commons.wikimedia.org/wiki/File:Anonimo_-_Oh_Tannenbaum.ogg
import musicUrl from '@/assets/audio/oh-tannenbaum.mp3';
import Button from '@/components/lib/ui/button/Button.vue';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { isHolidayModeEnabled as isEnabled } from '@/composable/global-state/holiday-mode';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { captureException } from '@/lib/sentry';
import { cn } from '@/lib/utils';
import { PauseIcon, PlayIcon, TreePineIcon } from '@lucide/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import HolidayFrame from './holiday-frame.vue';
import HolidayLights from './holiday-lights.vue';

const MUSIC_VOLUME = 0.4;
// Lit from above: gradient face in a dark rim, with a thicker bottom edge that flattens on press.
const TREE_BUTTON_CLASS =
  'from-holiday-tree-light to-holiday-tree text-holiday-tree-foreground bg-linear-to-b shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.45),inset_0_2.5px_0_rgb(255_255_255/0.25),inset_0_-4px_0_rgb(0_0_0/0.35)] focus-visible:ring-holiday-tree-foreground focus-visible:ring-inset hover:brightness-110 active:shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.45),inset_0_3px_3px_rgb(0_0_0/0.35)]';

const props = defineProps<{ compact: boolean }>();

const { t } = useI18n();

const buttonSize = computed(() => (props.compact ? 32 : 40));

const isMusicPlaying = ref(false);
const musicLabel = computed(() =>
  isMusicPlaying.value ? t('header.holidayMode.pauseMusic') : t('header.holidayMode.playMusic'),
);

let audio: HTMLAudioElement | null = null;

const createAudio = () => {
  const element = new Audio(musicUrl);
  element.loop = true;
  element.volume = MUSIC_VOLUME;
  // The OS media controls can also start and stop playback.
  element.addEventListener('play', () => (isMusicPlaying.value = true));
  element.addEventListener('pause', () => (isMusicPlaying.value = false));
  element.addEventListener('error', () => (isMusicPlaying.value = false));
  return element;
};

const playMusic = async () => {
  audio ??= createAudio();
  const element = audio;
  // A failed download sticks to the element until it is loaded again.
  if (element.error) element.load();

  try {
    await element.play();
  } catch (error) {
    if (element === audio) isMusicPlaying.value = !element.paused && !element.error;
    // Pausing before playback starts rejects with AbortError.
    if (error instanceof DOMException && error.name === 'AbortError') return;
    captureException({ error, context: { source: 'holidayModeMusic' } });
  }
};

/** Drops the track, because the OS media keys can resume an element that is only paused. */
const stopMusic = () => {
  const element = audio;
  audio = null;
  isMusicPlaying.value = false;
  element?.pause();
  element?.removeAttribute('src');
  element?.load();
};

const toggleMusic = () => {
  if (isMusicPlaying.value) audio?.pause();
  else void playMusic();
};

const toggleMode = () => {
  isEnabled.value = !isEnabled.value;
  trackAnalyticsEvent({ event: 'holiday_mode_toggled', properties: { enabled: isEnabled.value } });
  if (isEnabled.value) void playMusic();
};

// Settings and other tabs can switch the mode off too.
watch(isEnabled, (enabled) => {
  if (!enabled) stopMusic();
});

onBeforeUnmount(stopMusic);
</script>
