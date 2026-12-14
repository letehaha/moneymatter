<script setup lang="ts">
import { clampInitials } from '@/common/utils/monogram-initials';
import LogoColorPicker from '@/components/common/logo-color-picker.vue';
import { Button } from '@/components/lib/ui/button';
import { Label } from '@/components/lib/ui/label';
import { cn } from '@/lib/utils';
import { useId } from 'vue';

const EMOJI_PRESETS = ['🏦', '📈', '🏠', '🚗', '💎', '⚡'];

const letters = defineModel<string>('letters', { required: true });
const color = defineModel<string>('color', { required: true });

const inputId = useId();

function handleInput(event: Event) {
  const input = event.target as HTMLInputElement;
  const clamped = clampInitials({ value: input.value });
  // Vue skips the DOM patch when the clamp leaves the model unchanged, so the over-limit keystroke is written back by hand.
  if (input.value !== clamped) input.value = clamped;
  letters.value = clamped;
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-col gap-2">
      <Label :for="inputId" class="text-muted-foreground text-sm font-normal">{{
        $t('common.logo.lettersHint')
      }}</Label>
      <div class="flex flex-wrap items-center gap-2.5">
        <!-- Raw <input>: the two-grapheme clamp writes back to the DOM node, which InputField does not expose. -->
        <input
          :id="inputId"
          :value="letters"
          type="text"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          class="border-input bg-input-background focus-visible:ring-ring/25 h-11 w-28 rounded-lg border px-2 text-center text-xl font-medium uppercase focus-visible:ring-[3px] focus-visible:outline-hidden"
          :placeholder="$t('common.logo.lettersPlaceholder')"
          data-test="logo-letters-input"
          @input="handleInput"
        />
        <Button
          v-for="emoji in EMOJI_PRESETS"
          :key="emoji"
          type="button"
          variant="outline"
          size="icon"
          :class="cn('rounded-full text-lg', letters === emoji && 'border-foreground bg-accent hover:bg-accent')"
          :aria-label="$t('common.logo.useEmojiAriaLabel', { emoji })"
          :aria-pressed="letters === emoji"
          data-test="logo-emoji-preset"
          @click="letters = emoji"
        >
          {{ emoji }}
        </Button>
      </div>
    </div>

    <LogoColorPicker v-model="color" />
  </div>
</template>
