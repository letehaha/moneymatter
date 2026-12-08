<template>
  <div class="@container/tag-analysis-skeleton flex min-h-0 flex-1 flex-col overflow-hidden" aria-hidden="true">
    <div class="flex h-52 min-h-24 flex-auto items-center gap-6">
      <svg viewBox="0 0 100 100" class="h-full w-full animate-pulse @sm/tag-analysis-skeleton:w-2/5">
        <circle cx="50" cy="50" r="38" fill="none" class="stroke-muted" stroke-width="16" />
        <rect x="40" y="42" width="20" height="6" rx="2" class="fill-muted" />
        <rect x="35" y="52" width="30" height="4" rx="2" class="fill-muted" />
      </svg>

      <div class="hidden min-w-0 flex-1 flex-col gap-4 @sm/tag-analysis-skeleton:flex">
        <div v-for="i in ROWS" :key="i" class="flex flex-col gap-2">
          <div class="flex items-center gap-2">
            <div class="bg-muted size-2.5 shrink-0 animate-pulse rounded-full" />
            <div class="bg-muted/60 h-4 w-24 max-w-full animate-pulse rounded" />
            <div class="bg-muted/60 ml-auto h-4 w-10 shrink-0 animate-pulse rounded" />
          </div>
          <div class="bg-muted/40 h-1.5 w-full animate-pulse rounded-full" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const ROWS = 4;
</script>
