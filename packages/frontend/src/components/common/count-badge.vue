<script setup lang="ts">
defineProps<{ count: number }>();

const MAX_SHOWN = 99;
</script>

<template>
  <span
    class="bg-primary text-primary-foreground flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs tabular-nums"
  >
    {{ count > MAX_SHOWN ? `${MAX_SHOWN}+` : count }}
  </span>
</template>
