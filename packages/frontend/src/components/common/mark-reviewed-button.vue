<template>
  <DesktopOnlyTooltip v-if="waitingIds.length" :content="$t('review.markReviewed')">
    <Button
      variant="ghost"
      size="icon-sm"
      class="shrink-0"
      :aria-label="$t('review.markReviewed')"
      :disabled="isPending"
      @click="dismiss({ subjectIds: waitingIds })"
    >
      <ListChecksIcon class="text-warning-text size-4" />
    </Button>
  </DesktopOnlyTooltip>
</template>

<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useDismissReviewItems, useReviewSubjectIds } from '@/composable/data-queries/review';
import type { RecordId } from '@bt/shared/types';
import { ListChecksIcon } from '@lucide/vue';
import { computed } from 'vue';

const props = defineProps<{ subjectIds: RecordId[] }>();

const { data: reviewSubjectIds } = useReviewSubjectIds();
const { mutate: dismiss, isPending } = useDismissReviewItems();

const waitingIds = computed(() => props.subjectIds.filter((id) => reviewSubjectIds.value?.has(id)));
</script>
