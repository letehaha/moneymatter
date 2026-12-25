<script lang="ts" setup>
import { safeExternalUrl } from '@/common/utils/external-url';
import InputField from '@/components/fields/input-field.vue';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { createReusableTemplate } from '@vueuse/core';
import { ExternalLinkIcon } from '@lucide/vue';
import { computed } from 'vue';

const model = defineModel<string | undefined>({ required: true });

defineProps<{
  /** Unset where a parent shows the label; the open link then moves into the input. */
  label?: string;
  disabled?: boolean;
  errorMessage?: string;
}>();

const emit = defineEmits<{ blur: [] }>();

const [DefineOpenLink, ReuseOpenLink] = createReusableTemplate();

const href = computed(() => safeExternalUrl({ value: model.value }));
</script>

<template>
  <DefineOpenLink>
    <DesktopOnlyTooltip :content="$t('common.transactions.record.externalLinkTooltip')">
      <a
        :href="href!"
        target="_blank"
        rel="noopener noreferrer"
        :aria-label="$t('common.transactions.record.externalLinkTooltip')"
        class="text-muted-foreground hover:text-foreground flex size-5 items-center justify-center"
      >
        <ExternalLinkIcon class="size-3.5" />
      </a>
    </DesktopOnlyTooltip>
  </DefineOpenLink>

  <InputField
    v-model="model"
    type="url"
    :placeholder="$t('dialogs.manageTransaction.form.externalUrlPlaceholder')"
    :disabled="disabled"
    :label="label"
    :aria-label="label ? undefined : $t('dialogs.manageTransaction.form.externalUrlLabel')"
    :error-message="errorMessage"
    trailing-icon-css-class="px-3"
    @blur="emit('blur')"
  >
    <template v-if="href && label" #label-after>
      <ReuseOpenLink />
    </template>
    <template v-if="href && !label" #iconTrailing>
      <ReuseOpenLink />
    </template>
  </InputField>
</template>
