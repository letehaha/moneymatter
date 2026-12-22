<template>
  <div class="flex min-h-0 flex-1 animate-pulse flex-col justify-center gap-4 overflow-hidden" aria-hidden="true">
    <div class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 @sm:gap-5">
      <div class="border-muted size-26 rounded-full border-10 @sm:size-36" />
      <div class="flex min-w-0 flex-col gap-3">
        <div class="flex flex-col gap-1">
          <div class="bg-muted my-0.5 h-3 w-24 max-w-full rounded" />
          <div class="bg-muted my-1 h-6 w-36 max-w-full rounded @sm:h-7" />
          <div class="bg-muted my-0.5 h-4 w-32 max-w-full rounded" />
        </div>
        <div class="hidden flex-col @sm:flex">
          <div v-for="i in 3" :key="i" class="border-t py-2">
            <div class="bg-muted h-3 w-full rounded" />
          </div>
        </div>
      </div>
    </div>
    <div class="flex flex-col @sm:hidden">
      <div v-for="i in 3" :key="i" class="border-t py-2">
        <div class="bg-muted h-3 w-full rounded" />
      </div>
    </div>
  </div>
</template>
