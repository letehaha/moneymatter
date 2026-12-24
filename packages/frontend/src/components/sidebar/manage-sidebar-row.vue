<script setup lang="ts">
import { Switch } from '@/components/lib/ui/switch';
import { GripVerticalIcon } from '@lucide/vue';
import type { Component } from 'vue';

defineProps<{ icon: Component; label: string; hideSwitch?: boolean }>();
const visible = defineModel<boolean>('visible', { required: true });
</script>

<template>
  <div class="hover:bg-hover flex h-9 cursor-grab items-center gap-2 rounded-md px-2 text-sm">
    <GripVerticalIcon class="text-muted-foreground size-4 shrink-0" />
    <component :is="icon" class="text-muted-foreground size-4 shrink-0" />
    <span class="min-w-0 flex-1 truncate">{{ label }}</span>
    <slot />
    <Switch v-if="!hideSwitch" v-model="visible" :aria-label="label" />
  </div>
</template>
