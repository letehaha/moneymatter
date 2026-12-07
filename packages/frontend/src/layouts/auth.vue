<template>
  <div class="relative h-dvh overflow-y-auto">
    <div v-if="!route.meta.ownsLanguageSelector" class="absolute top-4 right-4 z-10">
      <LanguageSelector variant="outline" show-label />
    </div>

    <router-view />
  </div>
</template>

<script setup lang="ts">
import { useHead } from '@unhead/vue';
import { useRoute } from 'vue-router';
import LanguageSelector from '@/components/common/language-selector.vue';

declare module 'vue-router' {
  interface RouteMeta {
    /** The page renders the language selector in its own header. */
    ownsLanguageSelector?: boolean;
  }
}

const route = useRoute();

useHead({
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
});
</script>
