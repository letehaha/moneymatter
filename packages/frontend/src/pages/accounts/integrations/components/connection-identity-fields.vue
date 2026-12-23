<template>
  <div class="flex items-start gap-4">
    <LogoSquareField
      v-model="logo"
      :name-for-search="name"
      :disabled="disabled"
      :reset-label="$t('common.logo.remove')"
      align="with-labeled-field"
    >
      <template #placeholder>
        <BankConnectionLogo :connection-id="connectionId" size="size-10" default-only>
          <template #fallback><LandmarkIcon class="text-muted-foreground size-10" aria-hidden="true" /></template>
        </BankConnectionLogo>
      </template>
    </LogoSquareField>

    <div class="min-w-0 flex-1">
      <InputField
        v-model="name"
        :label="$t('pages.integrations.dialogs.editName.label')"
        :placeholder="$t('pages.connectionName.placeholder')"
        :disabled="disabled"
        maxlength="255"
        @keyup.enter="emit('submit')"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import BankConnectionLogo from '@/components/common/bank-connection-logo.vue';
import type { LogoSelection } from '@/components/common/logo-selection';
import LogoSquareField from '@/components/common/logo-square-field.vue';
import InputField from '@/components/fields/input-field.vue';
import { LandmarkIcon } from '@lucide/vue';

defineProps<{ connectionId: string; disabled?: boolean }>();
const emit = defineEmits<{ submit: [] }>();

const name = defineModel<string>('name', { required: true });
const logo = defineModel<LogoSelection | null>('logo', { required: true });
</script>
