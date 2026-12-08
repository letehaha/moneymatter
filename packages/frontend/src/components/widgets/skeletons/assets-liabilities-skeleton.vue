<template>
  <div class="flex min-h-0 flex-1 flex-col gap-3.5 overflow-hidden" aria-hidden="true">
    <div>
      <div class="bg-muted/60 h-3 w-16 animate-pulse rounded" />
      <div class="bg-muted mt-1.5 h-7 w-36 max-w-full animate-pulse rounded" />
      <div class="bg-muted/60 mt-1.5 h-3 w-40 max-w-full animate-pulse rounded" />
    </div>

    <div class="flex flex-col gap-2.5">
      <div v-for="width in BAR_WIDTHS" :key="width">
        <div class="mb-1 flex justify-between gap-2">
          <div class="bg-muted/60 h-3 w-24 animate-pulse rounded" />
          <div class="bg-muted/60 h-3 w-20 animate-pulse rounded" />
        </div>
        <div class="bg-muted h-3.5 animate-pulse rounded" :class="width" />
      </div>
    </div>

    <div class="-mx-2 flex flex-col">
      <div v-for="i in 3" :key="i" class="flex items-center gap-2.5 px-2 py-1">
        <div class="bg-muted size-2 shrink-0 animate-pulse rounded-sm" />
        <div class="bg-muted h-4 w-24 max-w-full min-w-0 animate-pulse rounded" />
        <div class="bg-muted/60 ml-auto h-3 w-8 shrink-0 animate-pulse rounded" />
        <div class="bg-muted h-4 w-16 shrink-0 animate-pulse rounded" />
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
const BAR_WIDTHS = ['w-full', 'w-2/5'];
</script>
