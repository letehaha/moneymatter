<script setup lang="ts">
import TimezoneSelectField from '@/components/fields/timezone-select-field.vue';
import { useNow } from '@vueuse/core';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

defineProps<{ disabled?: boolean }>();

const selected = defineModel<string | null>({ required: true });

const { locale } = useI18n();
const now = useNow({ interval: 30_000 });

const localTime = computed(() =>
  selected.value
    ? new Intl.DateTimeFormat(locale.value, { timeZone: selected.value, timeStyle: 'short' }).format(now.value)
    : null,
);
</script>

<template>
  <div class="flex flex-col gap-5">
    <TimezoneSelectField
      v-model="selected"
      :label="$t('auth.welcome.timezone.fieldLabel')"
      :placeholder="$t('auth.welcome.timezone.placeholder')"
      :disabled="disabled"
    />

    <p v-if="localTime" class="text-primary-text text-sm font-medium">
      {{ $t('auth.welcome.timezone.localTime', { time: localTime }) }}
    </p>

    <p class="text-muted-foreground text-sm">{{ $t('auth.welcome.timezone.tip') }}</p>
  </div>
</template>
