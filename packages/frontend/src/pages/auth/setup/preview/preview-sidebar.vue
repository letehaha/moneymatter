<script setup lang="ts">
import { SIDEBAR_NAV_GROUPS, SIDEBAR_NAV_PAGES } from '@/components/sidebar/nav-items';
import { DEFAULT_NAV_TREE } from '@/components/sidebar/nav-tree';
import { TOGGLEABLE_SIDEBAR_SECTIONS } from '@/components/sidebar/use-sidebar-sections';
import { cn } from '@/lib/utils';
import { LayersIcon } from '@lucide/vue';
import { computed } from 'vue';

import { PREVIEW_NAV_LINKS, type PreviewNavLink, type PreviewSection, type PreviewState } from './build-preview';
import PreviewAmount from './preview-amount.vue';

const props = defineProps<{
  shown: PreviewState;
  committed: PreviewState;
  /** Empty slots mark sections still to come; the final step hides them. */
  showSlots: boolean;
  format: (params: { amount: number }) => string;
}>();

const SECTION_SAMPLES: Record<PreviewSection, number> = {
  portfolios: 18600,
  ventures: 12000,
  vehicles: 9400,
  assets: 210000,
  loans: -13200,
};

const isOptionalLink = (id: string): id is PreviewNavLink => PREVIEW_NAV_LINKS.some((link) => link === id);

const navRows = computed(() =>
  DEFAULT_NAV_TREE.flatMap((node) => [
    { id: node.id, child: false, ...(node.children ? SIDEBAR_NAV_GROUPS[node.id] : SIDEBAR_NAV_PAGES[node.id]) },
    // The answers only switch pages of this group, so the other groups stay closed.
    ...(node.children && node.id === 'accounts'
      ? node.children.map(({ id }) => ({ id, child: true, ...SIDEBAR_NAV_PAGES[id] }))
      : []),
  ])
    .filter(({ id }) => !isOptionalLink(id) || props.shown.navLinks.includes(id))
    .map((row) => ({
      ...row,
      active: row.id === 'dashboard',
      ghost: isOptionalLink(row.id) && !props.committed.navLinks.includes(row.id),
    })),
);

const sections = computed(() =>
  TOGGLEABLE_SIDEBAR_SECTIONS.map((section) => ({
    ...section,
    shown: props.shown.sections.includes(section.key),
    ghost: !props.committed.sections.includes(section.key),
  })).filter((section) => section.shown || props.showSlots),
);
</script>

<template>
  <div class="bg-background dark:bg-card flex w-55 shrink-0 flex-col gap-1.5 rounded-2xl border px-2.5 py-3.5">
    <div class="flex items-center gap-2 px-1.5 pb-1.5 text-[15px] font-bold">
      <img src="/img/logo.svg" alt="" class="size-5" />
      MoneyMatter
    </div>

    <div class="flex flex-col gap-px">
      <div
        v-for="row in navRows"
        :key="row.id"
        :class="
          cn(
            'flex h-7 items-center gap-2 rounded-lg border border-transparent px-2 text-[13px]',
            row.child && 'ml-4',
            row.active ? 'bg-accent font-semibold' : 'text-muted-foreground',
            row.ghost && 'border-primary border-dashed opacity-60',
          )
        "
      >
        <component :is="row.icon" class="size-3.5 shrink-0" />
        {{ $t(row.labelKey) }}
      </div>
    </div>

    <div class="bg-border mx-1 my-1 h-px" />
    <span class="text-muted-foreground px-1.5 text-xs font-semibold tracking-wider uppercase">
      {{ $t('sidebar.accountsView.title') }}
    </span>

    <div class="flex flex-col gap-1 rounded-lg px-2 py-1.5">
      <div class="flex items-center gap-2 text-[13px] font-semibold">
        <LayersIcon class="text-muted-foreground size-3.5 shrink-0" />
        <span class="flex-1">{{ $t('sidebar.accountsView.bankAccounts') }}</span>
        <PreviewAmount :text="format({ amount: 4110 })" class="text-muted-foreground text-xs" />
      </div>
      <div class="text-muted-foreground flex justify-between pl-5.5 text-xs">
        <span>{{ $t('auth.welcome.preview.accounts.main') }}</span>
        <PreviewAmount :text="format({ amount: 4250 })" />
      </div>
      <Transition name="preview-pop">
        <div
          v-if="shown.hasCreditCard"
          :class="
            cn(
              'text-muted-foreground flex justify-between pl-5.5 text-xs',
              !committed.hasCreditCard && 'text-primary-text',
            )
          "
        >
          <span>{{ $t('auth.welcome.preview.accounts.creditCard') }}</span>
          <PreviewAmount :text="format({ amount: -140 })" />
        </div>
      </Transition>
    </div>

    <div v-for="section in sections" :key="section.key" class="relative h-8.5">
      <Transition name="preview-pop">
        <div
          v-if="section.shown"
          :key="section.ghost ? 'ghost' : 'on'"
          :class="
            cn(
              'absolute inset-0 flex items-center gap-2 rounded-lg border border-transparent px-2 text-[13px] font-semibold',
              section.ghost && 'border-primary border-dashed opacity-60',
            )
          "
        >
          <component :is="section.icon" class="text-muted-foreground size-3.5 shrink-0" />
          <span class="flex-1">{{ $t(section.labelKey) }}</span>
          <PreviewAmount
            :text="format({ amount: SECTION_SAMPLES[section.key] })"
            class="text-muted-foreground text-xs"
          />
        </div>
        <div v-else class="absolute inset-0 rounded-lg border border-dashed" />
      </Transition>
    </div>
  </div>
</template>
