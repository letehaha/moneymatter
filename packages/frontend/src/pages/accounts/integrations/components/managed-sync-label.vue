<template>
  <span class="min-w-0 flex-1 text-left">
    <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span class="text-sm font-medium">{{ $t('pages.integrations.managed.title') }}</span>
      <span v-if="badge" class="bg-primary/15 text-primary-text rounded px-1.5 py-0.5 text-xs font-semibold">
        {{ badge }}
      </span>
    </span>
    <span class="text-muted-foreground block text-xs font-normal text-wrap">
      {{ $t('pages.integrations.managed.description') }}
    </span>
  </span>
</template>

<script setup lang="ts">
defineProps<{ badge: string | null }>();
</script>
