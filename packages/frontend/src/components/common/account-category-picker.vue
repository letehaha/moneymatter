<script setup lang="ts">
import { ACCOUNT_CATEGORIES_TRANSLATION_KEYS } from '@/common/const/account-categories-verbose';
import { ACCOUNT_CATEGORY_SECTIONS } from '@/common/const/account-category-sections';
import { cn } from '@/lib/utils';
import { getAccountTypeIcon, getAccountTypeTintedChipClass } from '@/pages/accounts/account-type-presentation';
import { type ACCOUNT_CATEGORIES, getAccountCategoryMeta } from '@bt/shared/types';
import { CheckIcon } from '@lucide/vue';
import { RadioGroupItem, RadioGroupRoot } from 'reka-ui';
import { computed } from 'vue';

const model = defineModel<ACCOUNT_CATEGORIES>({ required: true });

const props = defineProps<{
  label: string;
  /** For an existing account: it can't become a value-tracked one. */
  hideValueTracked?: boolean;
}>();
const sections = computed(() =>
  ACCOUNT_CATEGORY_SECTIONS.map((section) => ({
    ...section,
    categories: section.categories.filter(
      (category) => !props.hideValueTracked || !getAccountCategoryMeta({ category }).valueTracked,
    ),
  })).filter((section) => section.categories.length > 0),
);

const emit = defineEmits<{ pick: [] }>();

// Arrow keys select through a programmatic click (`detail` 0), which must not count as a final pick.
const onTileClick = (event: MouseEvent) => {
  if (event.detail > 0) emit('pick');
};
</script>

<template>
  <RadioGroupRoot v-model="model" :aria-label="label" class="@container/category-picker grid gap-3">
    <section v-for="section in sections" :key="section.id" class="bg-muted/30 rounded-xl border p-3">
      <h3 class="text-sm font-semibold">{{ $t(section.titleKey) }}</h3>
      <p class="text-muted-foreground mt-0.5 text-sm">{{ $t(section.descriptionKey) }}</p>

      <div class="mt-3 grid grid-cols-2 gap-2 @xl/category-picker:grid-cols-4">
        <RadioGroupItem
          v-for="category in section.categories"
          :key="category"
          :value="category"
          :data-testid="`account-category-${category}`"
          @click="onTileClick"
          @keydown.enter="emit('pick')"
          class="border-input focus-visible:ring-ring data-[state=unchecked]:hover:bg-hover data-[state=checked]:border-primary data-[state=checked]:bg-primary/15 flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border bg-(--button-outline-background) px-2 py-1.5 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:outline-hidden data-[state=checked]:font-medium"
        >
          <span
            :class="
              cn(
                'flex size-7 shrink-0 items-center justify-center rounded-lg',
                getAccountTypeTintedChipClass({ category }),
              )
            "
          >
            <component :is="getAccountTypeIcon({ category })" class="size-4" />
          </span>
          <span class="min-w-0 flex-1 leading-tight wrap-break-word">
            {{ $t(ACCOUNT_CATEGORIES_TRANSLATION_KEYS[category]) }}
          </span>
          <CheckIcon v-if="model === category" class="size-4 shrink-0" />
        </RadioGroupItem>
      </div>
    </section>
  </RadioGroupRoot>
</template>
