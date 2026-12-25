<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { cn } from '@/lib/utils';

defineProps<{
  /** The panel sits in a drawer or a dialog. */
  isOverlay: boolean;
  hasQuestions: boolean;
  canSave: boolean;
  isBusy: boolean;
}>();

defineEmits<{ skip: []; save: [] }>();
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
        <div
          :class="
            cn(
              '-mx-4 mt-1 flex justify-end gap-3 border-t px-4 pt-4 *:min-w-25 @xl/review-panel:-mx-6 @xl/review-panel:px-6',
              isOverlay && '*:flex-1 @xl/review-panel:*:flex-none',
            )
          "
        >
          <Button type="button" variant="secondary" :disabled="isBusy" @click="$emit('skip')">
            {{ hasQuestions ? $t('review.skip') : $t('common.actions.done') }}
          </Button>
          <Button v-if="hasQuestions" type="submit" :disabled="!canSave || isBusy">
            {{ $t('common.actions.save') }}
          </Button>
        </div>
      </form>
    </ScrollArea>
  </div>
</template>
