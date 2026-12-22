<template>
  <div class="@container flex min-h-0 flex-1 flex-col gap-3 overflow-hidden" aria-hidden="true">
    <div class="flex items-start justify-between gap-3">
      <div class="flex min-w-0 flex-col gap-1.5">
        <div class="bg-muted/60 h-3 w-20 animate-pulse rounded" />
        <div class="bg-muted h-7 w-32 max-w-full animate-pulse rounded" />
        <div class="bg-muted/60 h-4 w-40 max-w-full animate-pulse rounded-full" />
      </div>

      <div class="hidden gap-4.5 @lg:flex">
        <div v-for="i in 3" :key="i" class="flex flex-col items-end gap-1.5">
          <div class="bg-muted/60 h-3 w-12 animate-pulse rounded" />
          <div class="bg-muted h-4 w-16 animate-pulse rounded" />
        </div>
      </div>
    </div>

    <div class="bg-muted/60 min-h-32 flex-1 animate-pulse rounded-lg" />

    <div class="flex flex-wrap gap-x-3.5 gap-y-1">
      <div v-for="i in 3" :key="i" class="flex items-center gap-1.25">
        <div class="bg-muted h-0.5 w-3.5 animate-pulse rounded-full" />
        <div class="bg-muted/60 h-3 w-16 animate-pulse rounded" />
      </div>
    </div>
  </div>
</template>
