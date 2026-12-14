<script setup lang="ts">
import { config } from '@/common/config';
import { clampInitials, deriveInitials } from '@/common/utils/monogram-initials';
import BrandLogo from '@/components/common/brand-logo.vue';
import LogoBrandTab from '@/components/common/logo-brand-tab.vue';
import LogoColorPicker from '@/components/common/logo-color-picker.vue';
import LogoLettersTab from '@/components/common/logo-letters-tab.vue';
import {
  DEFAULT_LOGO_TABS,
  DEFAULT_MONOGRAM_COLOR,
  type LogoSelection,
  type LogoTab,
  logoSelectionKey,
  toLogoDisplayProps,
} from '@/components/common/logo-selection';
import { Button } from '@/components/lib/ui/button';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/lib/ui/tabs';
import { cn } from '@/lib/utils';
import { AlertCircleIcon, LayoutGridIcon, RotateCcwIcon, SearchIcon, TypeIcon, UploadIcon } from '@lucide/vue';
import { computed, defineAsyncComponent, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const LogoImageTab = defineAsyncComponent(() => import('./logo-image-tab.vue'));
const IconPickerDropdown = defineAsyncComponent(() => import('./icons/icon-picker-dropdown.vue'));

const props = withDefaults(
  defineProps<{
    /** Stored logo (null = none). Prefills the tab that owns it. */
    selection: LogoSelection | null;
    /** Entity name: shown in the header, seeds the brand search and the derived initials. */
    nameForSearch: string;
    title: string;
    resetLabel: string;
    canReset?: boolean;
    isApplying?: boolean;
    isResetting?: boolean;
    tabs?: LogoTab[];
  }>(),
  { tabs: () => DEFAULT_LOGO_TABS, canReset: true },
);

const emit = defineEmits<{
  (e: 'select', value: LogoSelection): void;
  (e: 'reset'): void;
  (e: 'cancel'): void;
}>();

const { t } = useI18n({ useScope: 'global' });

// Without the token every brand pick renders as a monogram, so the brand tab offers nothing.
const brandLogosAvailable = Boolean(config.logoDevToken);

const TAB_BY_KIND: Record<LogoSelection['kind'], LogoTab> = {
  brand: 'brand',
  monogram: 'letters',
  icon: 'icon',
  image: 'custom',
  'image-upload': 'custom',
};

const TAB_PANEL_CLASS = 'mt-0 flex min-h-0 flex-1 flex-col';

const TAB_LABEL_KEYS = {
  brand: 'common.logo.tabs.brand',
  letters: 'common.logo.tabs.letters',
  icon: 'common.logo.tabs.icon',
  custom: 'common.logo.tabs.custom',
} as const;

const TAB_ICONS = { brand: SearchIcon, letters: TypeIcon, icon: LayoutGridIcon, custom: UploadIcon };

// The panel mounts on each dialog open, so an entity with a logo lands on the tab that owns it.
const selectionTab = props.selection ? TAB_BY_KIND[props.selection.kind] : null;
const activeTab = ref<LogoTab>(
  selectionTab && props.tabs.includes(selectionTab)
    ? selectionTab
    : (props.tabs.find((tab) => tab !== 'brand' || brandLogosAvailable) ?? props.tabs[0]!),
);
const tabsGridStyle = computed(() => ({ gridTemplateColumns: `repeat(${props.tabs.length}, minmax(0, 1fr))` }));

const storedMonogram = props.selection?.kind === 'monogram' ? props.selection : null;
const storedIcon = props.selection?.kind === 'icon' ? props.selection : null;
const storedImage = props.selection?.kind === 'image' ? props.selection : null;

// Each tab keeps its own draft, so switching tabs never loses what was picked on another one.
const brandQuery = ref(props.nameForSearch);
const brandDomain = ref(props.selection?.kind === 'brand' ? props.selection.domain : null);
const letters = ref(
  storedMonogram ? clampInitials({ value: storedMonogram.initials }) : deriveInitials({ name: props.nameForSearch }),
);
const lettersColor = ref(storedMonogram?.color ?? storedIcon?.color ?? DEFAULT_MONOGRAM_COLOR);
const iconName = ref(storedIcon?.icon ?? '');
const iconColor = ref(storedIcon?.color ?? storedMonogram?.color ?? DEFAULT_MONOGRAM_COLOR);
const uploadDataUrl = ref<string | null>(props.selection?.kind === 'image-upload' ? props.selection.dataUrl : null);

const draft = computed<LogoSelection | null>(() => {
  switch (activeTab.value) {
    case 'brand':
      return brandDomain.value ? { kind: 'brand', domain: brandDomain.value } : null;
    case 'letters': {
      const initials = letters.value.trim();
      return initials ? { kind: 'monogram', initials, color: lettersColor.value } : null;
    }
    case 'icon':
      return iconName.value ? { kind: 'icon', icon: iconName.value, color: iconColor.value } : null;
    case 'custom':
      return uploadDataUrl.value ? { kind: 'image-upload', dataUrl: uploadDataUrl.value } : storedImage;
  }
  return null;
});

const draftDisplay = computed(() => toLogoDisplayProps({ selection: draft.value }));

const draftDetail = computed(() => {
  const selection = draft.value;
  if (!selection) return t('common.logo.previewEmpty');
  switch (selection.kind) {
    case 'brand':
      return selection.domain;
    case 'monogram':
      return selection.initials;
    case 'icon':
      return selection.icon.replace(/-\d+-filled$/, '').replaceAll('-', ' ');
  }
  return null;
});

const previewSubtitle = computed(() =>
  [t(TAB_LABEL_KEYS[activeTab.value]), draftDetail.value].filter(Boolean).join(' · '),
);

const isBusy = computed(() => props.isApplying || props.isResetting);
const canApply = computed(
  () =>
    Boolean(draft.value) &&
    logoSelectionKey({ selection: draft.value }) !== logoSelectionKey({ selection: props.selection }),
);

function apply() {
  if (draft.value && canApply.value) emit('select', draft.value);
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="flex min-w-0 items-baseline gap-3 py-5 pr-16 pl-6">
      <h2 class="shrink-0 text-lg font-semibold" aria-hidden="true">{{ title }}</h2>
      <span v-if="nameForSearch" class="text-muted-foreground truncate">{{ nameForSearch }}</span>
    </div>

    <div class="bg-muted/50 @container flex items-center gap-4 border-y px-6 py-5" data-test="logo-preview">
      <BrandLogo
        v-if="draft"
        v-bind="draftDisplay"
        :name="nameForSearch"
        class="size-16 shrink-0 rounded-xl text-2xl"
      />
      <div
        v-else
        class="bg-muted text-muted-foreground flex size-16 shrink-0 items-center justify-center rounded-xl border border-dashed text-2xl"
        aria-hidden="true"
      >
        ?
      </div>

      <div class="min-w-0 flex-1">
        <p v-if="nameForSearch" class="truncate text-base font-medium">{{ nameForSearch }}</p>
        <p class="text-muted-foreground truncate text-sm">{{ previewSubtitle }}</p>
      </div>

      <div
        v-if="nameForSearch"
        class="bg-background hidden max-w-56 shrink-0 items-center gap-2 rounded-full border py-1 pr-4 pl-1 @md:flex"
        aria-hidden="true"
      >
        <BrandLogo v-if="draft" v-bind="draftDisplay" :name="nameForSearch" class="size-7 shrink-0 rounded-full" />
        <div
          v-else
          class="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-full text-xs"
        >
          ?
        </div>
        <span class="truncate text-sm">{{ nameForSearch }}</span>
      </div>
    </div>

    <Tabs v-model="activeTab" class="flex min-h-0 flex-1 flex-col">
      <TabsList variant="underline" class="grid gap-0 px-6" :style="tabsGridStyle">
        <TabsTrigger v-for="tab in tabs" :key="tab" :value="tab" class="justify-center" :data-test="`logo-tab-${tab}`">
          <component :is="TAB_ICONS[tab]" class="size-4" />
          {{ $t(TAB_LABEL_KEYS[tab]) }}
        </TabsTrigger>
      </TabsList>

      <!-- Fixed height so tabs don't jump; each tab scrolls its own content. -->
      <div class="flex h-104 min-h-0 shrink flex-col">
        <TabsContent v-if="tabs.includes('brand')" value="brand" :class="TAB_PANEL_CLASS">
          <LogoBrandTab
            v-if="brandLogosAvailable"
            v-model:query="brandQuery"
            v-model:domain="brandDomain"
            @use-letters="activeTab = 'letters'"
          />
          <div
            v-else
            class="text-muted-foreground flex flex-col items-center gap-1.5 px-10 py-11 text-center"
            data-test="logo-brand-unavailable"
          >
            <AlertCircleIcon class="size-5" />
            <p class="text-sm">{{ $t('common.logo.brandNotConfigured') }}</p>
            <Button
              type="button"
              variant="link"
              size="sm"
              data-test="logo-brand-unavailable-letters"
              @click="activeTab = 'letters'"
            >
              {{ $t('common.logo.noResultsLettersHint') }}
            </Button>
          </div>
        </TabsContent>

        <TabsContent v-if="tabs.includes('letters')" value="letters" :class="TAB_PANEL_CLASS">
          <ScrollArea class="min-h-0 flex-1" viewport-class="px-6 py-5">
            <LogoLettersTab v-model:letters="letters" v-model:color="lettersColor" />
          </ScrollArea>
        </TabsContent>

        <TabsContent v-if="tabs.includes('icon')" value="icon" :class="cn(TAB_PANEL_CLASS, 'gap-6 px-6 py-5')">
          <IconPickerDropdown v-model="iconName" layout="grid" />
          <LogoColorPicker v-model="iconColor" />
        </TabsContent>

        <TabsContent v-if="tabs.includes('custom')" value="custom" :class="TAB_PANEL_CLASS">
          <ScrollArea class="min-h-0 flex-1" viewport-class="px-6 py-5">
            <LogoImageTab v-model:data-url="uploadDataUrl" />
          </ScrollArea>
        </TabsContent>
      </div>
    </Tabs>

    <div class="flex flex-wrap items-center justify-between gap-2 border-t px-6 py-4">
      <Button
        type="button"
        variant="secondary"
        :disabled="!canReset || isBusy"
        :loading="isResetting"
        data-test="logo-reset"
        @click="emit('reset')"
      >
        <RotateCcwIcon class="size-4" />
        {{ resetLabel }}
      </Button>

      <div class="ml-auto flex items-center gap-2">
        <Button type="button" variant="outline" :disabled="isBusy" @click="emit('cancel')">
          {{ $t('common.actions.cancel') }}
        </Button>
        <Button
          type="button"
          :disabled="!canApply || isBusy"
          :loading="isApplying"
          data-test="logo-apply"
          @click="apply"
        >
          {{ $t('common.logo.applyLogo') }}
        </Button>
      </div>
    </div>
  </div>
</template>
