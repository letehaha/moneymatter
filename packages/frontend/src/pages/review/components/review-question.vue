<script setup lang="ts">
import HintIcon from '@/components/common/hint-icon.vue';
import type { ReviewItemType } from '@bt/shared/types';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import ReviewTypeIcon from './review-type-icon.vue';

const props = defineProps<{
  type: ReviewItemType;
  question: string;
  /** Translation keys of what each answer does. */
  hints?: { confirm: string; reject: string };
}>();

const { t } = useI18n();
const answers = computed(() =>
  props.hints
    ? [
        { key: props.hints.confirm, action: t('common.actions.confirm') },
        { key: props.hints.reject, action: t('review.reject') },
      ]
    : [],
);
</script>

<template>
  <div class="group/question flex gap-3 text-sm">
    <ReviewTypeIcon :type="type" is-large aria-hidden="true" class="mt-4.5" />
    <div
      class="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2 border-t py-3 group-first/question:border-t-0"
    >
      <div class="flex min-h-10 min-w-0 flex-1 items-center font-medium">
        <span class="text-pretty wrap-break-word">
          {{ question }}
          <HintIcon
            v-if="hints"
            :content="answers.map(({ key, action }) => t(key, { action })).join(' ')"
            size="sm"
            class="ml-0.5 inline align-[-2px]"
          >
            <div class="py-1 whitespace-pre-line">
              <i18n-t v-for="{ key, action } in answers" :key="key" :keypath="key" tag="p">
                <template #action>
                  <strong class="font-semibold">{{ action }}</strong>
                </template>
              </i18n-t>
            </div>
          </HintIcon>
        </span>
      </div>
      <div
        :class="[
          'order-last basis-full',
          hints
            ? '@md/review-panel:order-0 @md/review-panel:basis-auto'
            : '@xl/review-panel:order-0 @xl/review-panel:w-60 @xl/review-panel:basis-auto',
        ]"
      >
        <slot />
      </div>
      <div v-if="$slots.record" class="flex min-w-0 basis-full"><slot name="record" /></div>
    </div>
  </div>
</template>
