<template>
  <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden" aria-hidden="true">
    <div class="flex items-start justify-between gap-2">
      <div class="flex min-w-0 flex-col gap-2">
        <div class="bg-muted h-7 w-32 max-w-full animate-pulse rounded" />
        <div class="bg-muted/60 h-3 w-28 max-w-full animate-pulse rounded" />
      </div>
      <div class="bg-muted h-5 w-14 shrink-0 animate-pulse rounded-full" />
    </div>
    <div class="grid grid-cols-3 gap-3">
      <div v-for="i in 3" :key="i" class="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
        <div class="bg-muted/60 h-3 w-10 max-w-full animate-pulse rounded" />
        <div class="bg-muted h-4 w-16 max-w-full animate-pulse rounded" />
      </div>
    </div>
    <div class="mt-auto flex min-h-0 flex-1 flex-col gap-1.5">
      <div class="bg-muted/60 h-3 w-32 max-w-full animate-pulse rounded" />
      <div class="flex h-24 flex-auto items-end gap-2.5">
        <div v-for="(height, i) in BAR_HEIGHTS" :key="i" class="flex h-full flex-1 items-end justify-center">
          <div class="bg-muted w-full max-w-10 animate-pulse rounded-xs" :style="{ height: `${height}%` }" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const BAR_HEIGHTS = [45, 70, 35, 80, 55, 65];
</script>
