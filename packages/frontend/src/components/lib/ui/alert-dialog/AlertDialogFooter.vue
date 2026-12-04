<script setup lang="ts">
import { cn } from '@/lib/utils';

const props = defineProps({
  class: {
    type: String,
    default: '',
  },
});
</script>

<template>
  <div :class="cn('flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end', props.class)">
    <slot />
  </div>
</template>
