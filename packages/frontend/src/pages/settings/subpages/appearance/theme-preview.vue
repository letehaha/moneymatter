<script setup lang="ts">
import { type ThemeMode, buildThemeVars } from '@/common/utils/theme-palette';
import Button from '@/components/lib/ui/button/Button.vue';
import { Checkbox } from '@/components/lib/ui/checkbox';
import { Switch } from '@/components/lib/ui/switch';
import { cn } from '@/lib/utils';
import type { CustomColorTheme } from '@bt/shared/types';
import { PlusIcon } from '@lucide/vue';
import { computed, ref, useId } from 'vue';

const props = defineProps<{
  /** `null` previews the default theme. */
  theme: CustomColorTheme | null;
  mode: ThemeMode;
}>();

const LINE = 'M0 30 C 12 28, 20 18, 32 20 S 52 34, 64 24 S 84 8, 100 10';

const includeInvestments = ref(true);
const showHidden = ref(false);
const gradientId = useId();
const vars = computed(() => (props.theme ? buildThemeVars({ theme: props.theme, mode: props.mode }) : {}));
</script>

<template>
  <div
    :class="
      cn(
        'bg-background text-foreground rounded-xl border p-3',
        mode === 'dark' ? 'theme-scope-dark' : 'theme-scope-light',
      )
    "
    :style="vars"
  >
    <div class="bg-card text-card-foreground flex flex-col gap-3 rounded-lg border p-4 shadow-(--card-shadow)">
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-sm font-semibold">{{ $t('settings.appearance.colorTheme.preview.title') }}</p>
          <p class="text-muted-foreground text-xs">
            {{ $t('settings.appearance.colorTheme.preview.description') }}
            <span class="text-primary-text font-medium">{{ $t('settings.appearance.colorTheme.preview.link') }}</span>
          </p>
        </div>
        <slot name="actions" />
      </div>

      <div class="flex items-baseline gap-2">
        <span class="text-lg font-semibold tabular-nums">$12,480.00</span>
        <span class="text-success-text text-xs font-medium tabular-nums">+4.2%</span>
      </div>

      <svg viewBox="0 0 100 40" preserveAspectRatio="none" class="h-14 w-full" aria-hidden="true">
        <defs>
          <linearGradient :id="gradientId" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.35" />
            <stop offset="100%" stop-color="var(--primary)" stop-opacity="0" />
          </linearGradient>
        </defs>
        <path :d="`${LINE} L 100 40 L 0 40 Z`" :fill="`url(#${gradientId})`" />
        <path :d="LINE" fill="none" stroke="var(--primary)" stroke-width="2" vector-effect="non-scaling-stroke" />
      </svg>

      <div class="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <div class="flex flex-wrap gap-2">
          <Button size="sm">
            <PlusIcon class="size-4" />
            {{ $t('settings.appearance.colorTheme.preview.primaryButton') }}
          </Button>
          <Button size="sm" variant="outline">{{
            $t('settings.appearance.colorTheme.preview.secondaryButton')
          }}</Button>
        </div>
        <div class="flex items-center gap-4 text-xs">
          <label class="flex items-center gap-2">
            <Switch v-model="includeInvestments" />
            {{ $t('settings.appearance.colorTheme.preview.switchLabel') }}
          </label>
          <label class="flex items-center gap-2">
            <Checkbox v-model="showHidden" />
            {{ $t('settings.appearance.colorTheme.preview.checkboxLabel') }}
          </label>
        </div>
      </div>
    </div>
  </div>
</template>
