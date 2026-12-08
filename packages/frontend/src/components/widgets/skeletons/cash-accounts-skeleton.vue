<template>
  <div class="flex min-h-0 flex-1 flex-col overflow-hidden" aria-hidden="true">
    <div class="flex items-center justify-between gap-3 pb-3">
      <div class="min-w-0">
        <div class="bg-muted h-7 w-32 max-w-full animate-pulse rounded" />
        <div class="bg-muted/60 mt-1.5 h-3 w-40 max-w-full animate-pulse rounded" />
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <div class="bg-muted size-9 animate-pulse rounded-full" />
        <div class="flex flex-col gap-1.5">
          <div class="bg-muted h-5 w-14 animate-pulse rounded" />
          <div class="bg-muted/60 h-3 w-12 animate-pulse rounded" />
        </div>
      </div>
    </div>

    <div class="-mx-2 flex flex-col gap-0.5">
      <div v-for="i in 5" :key="i" class="flex items-center gap-2.5 px-2 py-1.5">
        <div class="bg-muted size-6 shrink-0 animate-pulse rounded-md" />
        <div class="bg-muted h-4 w-28 max-w-full min-w-0 animate-pulse rounded" />
        <div class="bg-muted ml-auto h-4 w-20 shrink-0 animate-pulse rounded" />
      </div>
    </div>
  </div>
</template>
