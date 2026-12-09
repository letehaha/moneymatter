<template>
  <div class="flex items-center gap-3 px-2 pt-4 pb-1.5">
    <span class="text-sm font-semibold whitespace-nowrap">
      {{ label }}<span v-if="year" class="text-muted-foreground ml-1 font-medium">{{ year }}</span>
    </span>
    <span class="bg-border h-px flex-1" aria-hidden="true" />
  </div>
</template>

<script setup lang="ts">
defineProps<{ label: string; year?: string }>();
</script>
