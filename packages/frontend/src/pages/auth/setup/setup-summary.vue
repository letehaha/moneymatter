<script setup lang="ts">
import TagIcon from '@/components/common/icons/tag-icon.vue';
import Button from '@/components/lib/ui/button/Button.vue';
import { TOGGLEABLE_SIDEBAR_SECTIONS } from '@/components/sidebar/use-sidebar-sections';
import { buildSetupPlan } from '@bt/shared/onboarding-setup/build-setup-plan';
import type { SetupAnswers, SetupCatalog } from '@bt/shared/types';
import { SlidersHorizontalIcon, SparklesIcon } from '@lucide/vue';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import type { PreviewState } from './preview/build-preview';
import type { QuestionId } from './questions';

const props = defineProps<{
  answers: SetupAnswers;
  preview: PreviewState;
  catalog: SetupCatalog | undefined;
  trialDaysLeft: number | null;
}>();

const emit = defineEmits<{ edit: [question: QuestionId] }>();

const { t, locale } = useI18n();
const isCategoriesOpen = ref(false);

const list = ({ items }: { items: string[] }) =>
  new Intl.ListFormat(locale.value, { type: 'conjunction' }).format(items);

const dashboardText = computed(() => {
  const count = new Set(props.preview.widgets.map((widget) => widget.widgetId)).size;
  if (!props.answers.goals.length) return t('auth.welcome.summary.widgetsStandard', { count });
  const goals = props.answers.goals.map((goal) => t(`auth.welcome.questions.goals.options.${goal}.label`));
  return t('auth.welcome.summary.widgetsForGoals', { count, goals: list({ items: goals }) });
});

const sidebarText = computed(() => {
  if (!props.answers.holdings.length) return t('auth.welcome.summary.allSections');
  const sections = TOGGLEABLE_SIDEBAR_SECTIONS.filter((section) => props.preview.sections.includes(section.key));
  return list({ items: [t('sidebar.accountsView.bankAccounts'), ...sections.map((section) => t(section.labelKey))] });
});

const categories = computed(() => {
  const plan = buildSetupPlan({ answers: props.answers });
  const removed = plan.removeCategories.filter((item) => item.parentKey === null).map((item) => item.key);
  return (props.catalog?.categories ?? []).filter(
    (category) => !removed.includes(category.key) && (category.key !== 'business' || plan.addBusinessCategory),
  );
});

const tags = computed(() => props.preview.tagSets.flatMap((set) => props.catalog?.tagSets[set] ?? []));

const rows = computed(() => [
  { id: 'dashboard', question: 'goals' as const, title: t('auth.welcome.summary.dashboard') },
  { id: 'sidebar', question: 'holdings' as const, title: t('auth.welcome.summary.sidebar') },
  { id: 'categories', question: 'holdings' as const, title: t('auth.welcome.summary.categories') },
  { id: 'tags', question: 'tagSets' as const, title: t('auth.welcome.summary.tags') },
]);
</script>

<template>
  <div class="flex flex-col gap-4">
    <TransitionGroup tag="dl" name="summary-row" appear class="flex flex-col">
      <div
        v-for="(row, index) in rows"
        :key="row.id"
        class="flex items-start gap-3 border-t py-3"
        :style="{ transitionDelay: `${index * 60}ms` }"
      >
        <dt class="w-28 shrink-0 text-sm font-semibold">{{ row.title }}</dt>
        <dd class="flex min-w-0 flex-1 flex-col items-start gap-1 text-sm">
          <span v-if="row.id === 'dashboard'">{{ dashboardText }}</span>
          <span v-else-if="row.id === 'sidebar'">{{ sidebarText }}</span>
          <template v-else-if="row.id === 'categories'">
            <Button
              variant="link"
              size="sm"
              class="text-foreground h-auto p-0 underline"
              :aria-expanded="isCategoriesOpen"
              @click="isCategoriesOpen = !isCategoriesOpen"
            >
              {{ $t('auth.welcome.summary.categoriesCount', { count: categories.length }) }}
            </Button>
            <span v-if="isCategoriesOpen" class="text-muted-foreground">
              {{ list({ items: categories.map((category) => category.name) }) }}
            </span>
            <span v-if="preview.hasBusinessCategory" class="text-muted-foreground">
              {{ $t('auth.welcome.summary.withBusiness') }}
            </span>
          </template>
          <div v-else class="flex flex-wrap gap-1.5">
            <span
              v-for="tag in tags"
              :key="tag.key"
              class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium text-white"
              :style="{ backgroundColor: tag.color }"
            >
              <TagIcon :name="tag.icon" class="size-3" />
              {{ tag.name }}
            </span>
          </div>
        </dd>
        <Button
          variant="link"
          size="sm"
          class="text-primary-text h-auto p-0"
          :aria-label="$t('auth.welcome.summary.editLabel', { section: row.title })"
          @click="emit('edit', row.question)"
        >
          {{ $t('auth.welcome.summary.edit') }}
        </Button>
      </div>
    </TransitionGroup>

    <div class="bg-muted/60 flex items-start gap-3 rounded-xl p-3.5 text-sm">
      <SlidersHorizontalIcon class="text-primary-text mt-0.5 size-4 shrink-0" />
      <p>{{ $t('auth.welcome.summary.configurable') }}</p>
    </div>

    <p
      v-if="trialDaysLeft !== null"
      class="bg-primary/10 text-primary-text inline-flex items-center gap-2 self-start rounded-full px-3 py-2 text-sm font-semibold"
    >
      <SparklesIcon class="size-4 shrink-0" />
      {{ $t('auth.welcome.summary.trial', { count: trialDaysLeft }, trialDaysLeft) }}
    </p>
  </div>
</template>

<style scoped>
.summary-row-enter-active {
  transition:
    opacity 200ms ease-out,
    transform 200ms ease-out;
}
.summary-row-enter-from {
  opacity: 0;
  transform: translateY(6px);
}
@media (prefers-reduced-motion: reduce) {
  .summary-row-enter-active {
    transition: none;
  }
}
</style>
