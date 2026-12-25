<script setup lang="ts">
import type { TrackedSelectionChange } from '@/api/tracked-securities';
import type { SecurityLogoSource } from '@/common/utils/security-logo-url';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import SecurityLogo from '@/components/common/security-logo.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Checkbox } from '@/components/lib/ui/checkbox';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { useSecuritySearch } from '@/composable/use-security-search';
import {
  type RecordId,
  TRACKED_SECURITIES_LIMIT,
  type TrackSecurityBody,
  type TrackedSecurityModel,
} from '@bt/shared/types';
import { securityIdentityKey } from '@bt/shared/types/investments';
import { SearchIcon } from '@lucide/vue';
import { computed, ref, watch } from 'vue';

const SKELETON_ROWS = 5;

interface PickerRow {
  key: string;
  security: SecurityLogoSource & { currencyCode: string };
  trackedId: RecordId | null;
  source: TrackSecurityBody;
}

const props = defineProps<{ tracked: TrackedSecurityModel[] }>();
const emit = defineEmits<{ save: [change: TrackedSelectionChange] }>();
const isOpen = defineModel<boolean>('open', { required: true });

const { searchTerm, trimmedTerm, results, error: searchError, isSearching } = useSecuritySearch({ isOpen });

// The draft, applied on save: rows whose tick differs from what is tracked, and every search
// result ticked so far, which stays listed so it can be ticked back.
const toggledKeys = ref(new Set<string>());
const pickedRows = ref(new Map<string, PickerRow>());
watch(isOpen, (open) => {
  if (!open) return;
  searchTerm.value = '';
  toggledKeys.value = new Set();
  pickedRows.value = new Map();
});

// The server resolves a search result to a stored security by this key, whichever provider returned it.
const trackedRows = computed(
  () =>
    new Map(
      props.tracked.map(({ security }): [string, PickerRow] => {
        const key = securityIdentityKey(security);
        return [key, { key, security, trackedId: security.id, source: { securityId: security.id } }];
      }),
    ),
);

const rows = computed<PickerRow[]>(() =>
  trimmedTerm.value
    ? results.value.map((result) => {
        const key = securityIdentityKey(result);
        return (
          trackedRows.value.get(key) ?? { key, security: result, trackedId: null, source: { searchResult: result } }
        );
      })
    : [...trackedRows.value.values(), ...pickedRows.value.values()],
);

const isChecked = (row: PickerRow) => toggledKeys.value.has(row.key) !== !!row.trackedId;

const toggle = (row: PickerRow) => {
  if (!toggledKeys.value.delete(row.key)) toggledKeys.value.add(row.key);
  if (!row.trackedId) pickedRows.value.set(row.key, row);
};

const changedRows = computed(() =>
  [...toggledKeys.value].flatMap((key) => trackedRows.value.get(key) ?? pickedRows.value.get(key) ?? []),
);
const selectedCount = computed(
  () => props.tracked.length + changedRows.value.reduce((sum, row) => sum + (row.trackedId ? -1 : 1), 0),
);

const save = () => {
  emit('save', {
    removeIds: changedRows.value.flatMap((row) => row.trackedId ?? []),
    add: changedRows.value.filter((row) => !row.trackedId).map((row) => row.source),
  });
  isOpen.value = false;
};
</script>

<template>
  <ResponsiveDialog v-model:open="isOpen">
    <template #title>{{ $t('dashboard.widgets.trackedSecurities.chooseSecurities') }}</template>

    <div class="grid gap-3">
      <InputField
        v-model="searchTerm"
        size="sm"
        autofocus
        :placeholder="$t('dashboard.widgets.trackedSecurities.dialog.searchPlaceholder')"
      >
        <template #iconLeading>
          <SearchIcon class="text-muted-foreground size-4" />
        </template>
      </InputField>

      <div class="h-72 overflow-hidden">
        <div v-if="isSearching" class="animate-pulse" aria-hidden="true">
          <div v-for="i in SKELETON_ROWS" :key="i" class="flex items-center gap-2 px-2 py-2.5">
            <div class="bg-muted size-4 rounded" />
            <div class="bg-muted size-5 rounded-full" />
            <div class="bg-muted h-4 w-14 rounded" />
            <div class="bg-muted h-4 w-40 rounded opacity-60" />
          </div>
        </div>
        <p
          v-else-if="trimmedTerm && searchError"
          class="text-destructive-text flex h-full items-center justify-center p-4 text-center text-sm"
        >
          {{ $t('dashboard.widgets.trackedSecurities.dialog.searchError') }}
        </p>
        <p
          v-else-if="!rows.length"
          class="text-muted-foreground flex h-full items-center justify-center p-4 text-center text-sm"
        >
          {{
            trimmedTerm
              ? $t('dashboard.widgets.trackedSecurities.dialog.noResults')
              : $t('dashboard.widgets.trackedSecurities.dialog.hint')
          }}
        </p>
        <ScrollArea v-else class="h-full">
          <ul>
            <li v-for="row in rows" :key="row.key">
              <label class="hover:bg-hover flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 py-2">
                <Checkbox
                  :model-value="isChecked(row)"
                  :disabled="!isChecked(row) && selectedCount >= TRACKED_SECURITIES_LIMIT"
                  @update:model-value="toggle(row)"
                />
                <SecurityLogo :security="row.security" class="size-5" />
                <span class="text-sm font-semibold">{{ row.security.symbol }}</span>
                <span class="text-muted-foreground min-w-0 flex-1 truncate text-xs">{{ row.security.name }}</span>
                <span class="text-muted-foreground text-xs">{{ row.security.currencyCode.toUpperCase() }}</span>
              </label>
            </li>
          </ul>
        </ScrollArea>
      </div>
    </div>

    <template #footer="{ close }">
      <Button variant="outline" @click="close">{{ $t('common.actions.cancel') }}</Button>
      <Button :disabled="!changedRows.length" @click="save">{{ $t('common.actions.save') }}</Button>
    </template>
  </ResponsiveDialog>
</template>
