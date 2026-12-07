<template>
  <div ref="scroller" class="max-lg:no-scrollbar relative h-dvh touch-manipulation overflow-y-auto overscroll-none">
    <div v-if="!route.meta.ownsLanguageSelector" class="absolute top-4 right-4 z-10">
      <LanguageSelector variant="outline" show-label />
    </div>

    <router-view />
  </div>
</template>

<script setup lang="ts">
import { useHead } from '@unhead/vue';
import { useTemplateRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import LanguageSelector from '@/components/common/language-selector.vue';

declare module 'vue-router' {
  interface RouteMeta {
    /** The page renders the language selector in its own header. */
    ownsLanguageSelector?: boolean;
  }
}

const route = useRoute();
const scroller = useTemplateRef('scroller');

// The scroller outlives its pages, and iOS keeps the window scrolled for the keyboard when the focused input unmounts.
watch(
  () => route.name,
  () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.scrollTo(0, 0);
    if (scroller.value) scroller.value.scrollTop = 0;
  },
);

useHead({
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
});
</script>
