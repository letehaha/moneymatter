<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { ScrollArea } from '@/components/lib/ui/scroll-area';

defineProps<{
  /** The panel sits in a drawer or a dialog. */
  isOverlay: boolean;
  hasQuestions: boolean;
  canSave: boolean;
  isBusy: boolean;
}>();

defineEmits<{ skip: []; save: [] }>();

const ACTION_CLASS = 'flex-1 @xl/review-panel:min-w-24 @xl/review-panel:flex-none';
</script>

<template>
  <div class="@container/review-panel flex h-full min-h-0 w-full flex-col" :aria-busy="isBusy">
    <!-- The dialog on wide screens has its close button in the top right corner, the drawer has none. -->
    <div class="border-b p-2 @xl/review-panel:px-4 @xl/review-panel:py-3">
      <div :class="['flex', isOverlay && 'md:mr-10']"><slot name="record" /></div>
    </div>

    <ScrollArea class="flex min-h-0 flex-1 flex-col" viewport-class="min-h-0">
      <form class="px-4 pt-1 pb-5 @xl/review-panel:px-6 @xl/review-panel:pb-6" @submit.prevent="$emit('save')">
        <div v-if="hasQuestions"><slot /></div>
        <p v-else class="text-muted-foreground py-4 text-sm">{{ $t('review.nothingToAnswer') }}</p>
        <div class="mt-3 flex justify-end gap-3">
          <Button type="button" variant="secondary" :class="ACTION_CLASS" :disabled="isBusy" @click="$emit('skip')">
            {{ hasQuestions ? $t('review.skip') : $t('common.actions.done') }}
          </Button>
          <Button v-if="hasQuestions" type="submit" :class="ACTION_CLASS" :disabled="!canSave || isBusy">
            {{ $t('common.actions.save') }}
          </Button>
        </div>
      </form>
    </ScrollArea>
  </div>
</template>
