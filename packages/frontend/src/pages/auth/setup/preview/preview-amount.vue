<script setup lang="ts">
defineProps<{ text: string }>();
</script>

<template>
  <Transition name="amount-fade" mode="out-in">
    <span :key="text" class="inline-block tabular-nums">{{ text }}</span>
  </Transition>
</template>

<style scoped>
.amount-fade-enter-active,
.amount-fade-leave-active {
  transition: opacity 120ms ease-out;
}
.amount-fade-enter-from,
.amount-fade-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .amount-fade-enter-active,
  .amount-fade-leave-active {
    transition: none;
  }
}
</style>
