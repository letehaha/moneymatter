<script setup lang="ts">
import { ACCOUNT_CATEGORIES_TRANSLATION_KEYS } from '@/common/const/account-categories-verbose';
import AccountCategoryPicker from '@/components/common/account-category-picker.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import FieldLabel from '@/components/fields/components/field-label.vue';
import { Button } from '@/components/lib/ui/button';
import { cn } from '@/lib/utils';
import { getAccountTypeIcon, getAccountTypeTintedChipClass } from '@/pages/accounts/account-type-presentation';
import type { ACCOUNT_CATEGORIES } from '@bt/shared/types';
import { ChevronDownIcon } from '@lucide/vue';
import { ref } from 'vue';

const model = defineModel<ACCOUNT_CATEGORIES>({ required: true });

defineProps<{ label: string }>();

const isOpen = ref(false);
</script>

<template>
  <FieldLabel :label="label" only-template>
    <ResponsiveDialog v-model:open="isOpen" dialog-content-class="sm:max-w-2xl">
      <template #trigger>
        <Button
          type="button"
          variant="field"
          class="w-full justify-start px-3"
          :aria-label="`${label}: ${$t(ACCOUNT_CATEGORIES_TRANSLATION_KEYS[model])}`"
          data-testid="account-category-field"
        >
          <span
            :class="
              cn(
                'flex size-6 shrink-0 items-center justify-center rounded-md',
                getAccountTypeTintedChipClass({ category: model }),
              )
            "
          >
            <component :is="getAccountTypeIcon({ category: model })" class="size-3.5" />
          </span>
          <span class="min-w-0 flex-1 truncate text-left">
            {{ $t(ACCOUNT_CATEGORIES_TRANSLATION_KEYS[model]) }}
          </span>
          <ChevronDownIcon class="size-4 shrink-0 opacity-50" />
        </Button>
      </template>

      <template #title>{{ label }}</template>

      <AccountCategoryPicker v-model="model" :label="label" @pick="isOpen = false" />
      <p class="text-muted-foreground mt-3 text-sm">{{ $t('forms.createAccount.accountCategoryDedicatedHint') }}</p>
    </ResponsiveDialog>
  </FieldLabel>
</template>
