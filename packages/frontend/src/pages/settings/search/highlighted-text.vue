<template>
  <template v-for="(segment, index) in segments" :key="index">
    <mark v-if="segment.isMatch" class="bg-primary/15 text-primary-text rounded-xs font-semibold">{{
      segment.text
    }}</mark>
    <template v-else>{{ segment.text }}</template>
  </template>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import { splitByTerms } from './match-settings';

const props = defineProps<{
  text: string;
  terms: string[];
}>();

const segments = computed(() => splitByTerms({ text: props.text, terms: props.terms }));
</script>
