<script setup lang="ts">
import { ACCOUNT_CATEGORIES_TRANSLATION_KEYS } from '@/common/const/account-categories-verbose';
import AccountCategoryPicker from '@/components/common/account-category-picker.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import FieldLabel from '@/components/fields/components/field-label.vue';
import CreateAccountForm from '@/components/forms/create-account-form.vue';
import CreateVehicleForm from '@/components/forms/create-vehicle-form.vue';
import { Button } from '@/components/lib/ui/button';
import { isMobileSheetOpen } from '@/composable/global-state/mobile-sheet';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { cn } from '@/lib/utils';
import { getAccountTypeIcon, getAccountTypeTintedChipClass } from '@/pages/accounts/account-type-presentation';
import { useOnboardingStore } from '@/stores/onboarding';
import { ACCOUNT_CATEGORIES } from '@bt/shared/types';
import { ChevronLeftIcon } from '@lucide/vue';
import { computed, ref } from 'vue';

const props = defineProps<{ defaultCategory?: ACCOUNT_CATEGORIES }>();
const emit = defineEmits(['created']);

const isOpen = ref(false);
const step = ref<'type' | 'details'>('type');
const category = ref(ACCOUNT_CATEGORIES.general);
// Empty on open: a tile click is the choice itself, so nothing is preselected.
const pickedCategory = ref<ACCOUNT_CATEGORIES>();
const isVehicle = computed(() => category.value === ACCOUNT_CATEGORIES.vehicle);
const isWide = computed(() => step.value === 'type' || isVehicle.value);

// Reset before the dialog renders, so it never opens at the previous session's width.
const setOpen = (open: boolean) => {
  if (open) {
    trackAnalyticsEvent({ event: 'account_creation_opened' });
    category.value = props.defaultCategory ?? ACCOUNT_CATEGORIES.general;
    pickedCategory.value = props.defaultCategory;
    step.value = props.defaultCategory ? 'details' : 'type';
  }
  isOpen.value = open;
};

const onPick = (picked: ACCOUNT_CATEGORIES) => {
  category.value = picked;
  step.value = 'details';
};

const onAccountCreation = () => {
  isOpen.value = false;
  isMobileSheetOpen.value = false;
  useOnboardingStore().completeTask('create-account');
  emit('created');
};
</script>

<template>
  <ResponsiveDialog
    :open="isOpen"
    :dialog-content-class="['transition-none', isWide && 'sm:max-w-2xl']"
    @update:open="setOpen"
  >
    <template #trigger>
      <slot />
    </template>

    <template #title>
      {{ step === 'details' && isVehicle ? $t('common.dialogs.createVehicle') : $t('common.dialogs.createAccount') }}
    </template>

    <div v-if="step === 'type'">
      <AccountCategoryPicker
        v-model="pickedCategory"
        :label="$t('forms.createAccount.accountCategoryLabel')"
        include-vehicle
        @pick="onPick"
      />
      <p class="text-muted-foreground mt-3 text-sm">{{ $t('forms.createAccount.accountCategoryDedicatedHint') }}</p>
    </div>

    <div v-else>
      <FieldLabel :label="$t('forms.createAccount.accountCategoryLabel')" only-template class="mb-6">
        <Button
          type="button"
          variant="field"
          class="w-full justify-start px-3"
          data-testid="change-account-category"
          @click="step = 'type'"
        >
          <span
            :class="
              cn(
                'flex size-6 shrink-0 items-center justify-center rounded-md',
                getAccountTypeTintedChipClass({ category }),
              )
            "
          >
            <component :is="getAccountTypeIcon({ category })" class="size-3.5" />
          </span>
          <span class="min-w-0 flex-1 truncate text-left">
            {{ $t(ACCOUNT_CATEGORIES_TRANSLATION_KEYS[category]) }}
          </span>
          <span class="text-primary-text shrink-0 text-sm">{{ $t('forms.createAccount.changeCategoryButton') }}</span>
        </Button>
      </FieldLabel>

      <component
        :is="isVehicle ? CreateVehicleForm : CreateAccountForm"
        :category="isVehicle ? undefined : category"
        @created="onAccountCreation"
      >
        <template #secondary-action>
          <Button type="button" variant="outline" data-testid="create-account-back" @click="step = 'type'">
            <ChevronLeftIcon class="size-4" />
            {{ $t('common.actions.back') }}
          </Button>
        </template>
      </component>
    </div>
  </ResponsiveDialog>
</template>
