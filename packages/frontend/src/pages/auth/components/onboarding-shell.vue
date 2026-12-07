<script setup lang="ts">
import LanguageSelector from '@/components/common/language-selector.vue';
import Button from '@/components/lib/ui/button/Button.vue';
import { cn } from '@/lib/utils';

defineProps<{
  /** Zero-based index of the current step. */
  step: number;
  /** Furthest step reached; steps up to it can be revisited from the progress bar. */
  maxStep: number;
  stepNames: string[];
}>();

const emit = defineEmits<{ goTo: [step: number] }>();
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <header class="flex flex-wrap items-center justify-between gap-4 px-4 py-5 md:px-10">
      <div class="flex shrink-0 items-center gap-2.5 text-lg font-bold">
        <img src="/img/logo.svg" alt="" class="size-7" />
        MoneyMatter
      </div>
      <nav
        :aria-label="$t('auth.welcome.progressLabel')"
        class="order-last flex w-full flex-col gap-1 md:order-none md:w-auto md:max-w-130 md:flex-1"
      >
        <div class="flex gap-1">
          <Button
            v-for="(name, index) in stepNames"
            :key="name"
            variant="ghost"
            :disabled="index > maxStep || index === step"
            :aria-current="index === step ? 'step' : undefined"
            :aria-label="$t('auth.welcome.goToStep', { current: index + 1, name })"
            class="group h-auto flex-1 rounded-full px-0 py-2 hover:bg-transparent disabled:opacity-100"
            @click="emit('goTo', index)"
          >
            <span
              :class="
                cn(
                  'block h-1.5 w-full rounded-full transition-colors duration-200',
                  index <= step ? 'bg-primary' : 'bg-muted group-enabled:group-hover:bg-muted-foreground/40',
                )
              "
            />
          </Button>
        </div>
        <span class="text-muted-foreground text-xs">
          {{ $t('auth.welcome.progress', { current: step + 1, total: stepNames.length, name: stepNames[step] }) }}
        </span>
      </nav>
      <div class="ml-auto flex items-center gap-2 md:ml-0">
        <LanguageSelector variant="outline" show-label />
        <slot name="action" />
      </div>
    </header>

    <main
      class="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 pt-2 pb-8 md:px-10 lg:flex-row lg:gap-12 2xl:max-w-384"
    >
      <slot />
    </main>
  </div>
</template>
