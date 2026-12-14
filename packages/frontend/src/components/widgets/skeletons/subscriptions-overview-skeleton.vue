<template>
  <div class="flex min-h-0 flex-1 flex-col overflow-hidden" aria-hidden="true">
    <div class="pb-2.5">
      <div class="flex items-baseline gap-2">
        <div class="bg-muted h-7 w-36 max-w-full animate-pulse rounded" />
        <div class="bg-muted/60 h-4 w-20 animate-pulse rounded" />
      </div>
      <div class="bg-muted/60 mt-1.5 h-3 w-48 max-w-full animate-pulse rounded" />
    </div>

    <div class="pb-2.5">
      <div class="flex justify-between gap-2">
        <div class="bg-muted/60 h-3 w-24 animate-pulse rounded" />
        <div class="bg-muted/60 h-3 w-20 animate-pulse rounded" />
      </div>
      <div class="bg-muted/60 mt-1.5 h-7 w-full animate-pulse rounded" />
    </div>

    <div class="border-border/60 flex items-center justify-between gap-2 border-t pt-2 pb-1">
      <div class="bg-muted/60 h-3 w-24 animate-pulse rounded" />
      <div class="bg-muted/60 h-3 w-16 animate-pulse rounded" />
    </div>

    <div class="flex flex-col gap-0.5">
      <div v-for="i in 4" :key="i" class="flex h-9 items-center gap-2.5">
        <div class="bg-muted size-5 shrink-0 animate-pulse rounded-full" />
        <div class="bg-muted h-4 w-32 max-w-full min-w-0 animate-pulse rounded" />
        <div class="bg-muted ml-auto h-4 w-16 shrink-0 animate-pulse rounded" />
      </div>
    </div>
  </div>
</template>
