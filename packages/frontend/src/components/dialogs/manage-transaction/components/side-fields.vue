<script lang="ts" setup>
import AccountLogo from '@/components/common/account-logo.vue';
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import FieldLabel from '@/components/fields/components/field-label.vue';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { cn } from '@/lib/utils';
import type { AccountModel } from '@bt/shared/types';
import { Rows2Icon } from '@lucide/vue';
import { computed } from 'vue';

import type { TransferSide } from '../types';

/**
 * One field of a transfer: a single control for both sides, or one per account once it is split.
 * Without `accounts` it renders the plain field.
 */
const props = defineProps<{
  label: string;
  accounts: Record<TransferSide, AccountModel> | null;
  isSplit: boolean;
  disabled?: boolean;
  /** Why the sides can't be combined; the toggle does nothing while it is set. */
  mergeBlockedReason?: string;
}>();

const emit = defineEmits<{ toggle: [] }>();

defineSlots<{
  /** `label` is unset when this component already shows it. */
  default(props: { side: TransferSide; label?: string }): unknown;
}>();

const sides = computed<TransferSide[]>(() => (props.accounts && props.isSplit ? ['from', 'to'] : ['from']));
const isMergeBlocked = computed(() => props.isSplit && !!props.mergeBlockedReason);
</script>

<template>
  <FieldLabel v-if="accounts" :label="label" only-template>
    <template #label-right>
      <!-- The reason a toggle is off has to reach touch and keyboard users, so it is never `disabled` for it. -->
      <component
        :is="isMergeBlocked ? ResponsiveTooltip : DesktopOnlyTooltip"
        :content="
          isMergeBlocked
            ? mergeBlockedReason
            : isSplit
              ? $t('dialogs.manageTransaction.form.sides.merge')
              : $t('dialogs.manageTransaction.form.sides.split')
        "
        content-class-name="max-w-64"
      >
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          :class="
            cn(
              '-my-1 h-6 w-7 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
              isSplit && 'text-primary-text hover:text-primary-text',
            )
          "
          data-side-control
          :disabled="disabled"
          :aria-disabled="isMergeBlocked || undefined"
          :aria-label="$t('dialogs.manageTransaction.form.sides.splitFieldAriaLabel', { field: label })"
          :aria-pressed="isSplit"
          @click="!isMergeBlocked && emit('toggle')"
        >
          <Rows2Icon class="size-4" />
        </Button>
      </component>
    </template>

    <div class="flex flex-col gap-1.5">
      <div
        v-for="side in sides"
        :key="side"
        :role="isSplit ? 'group' : undefined"
        :aria-label="isSplit ? accounts[side].name : undefined"
        class="flex items-start gap-2"
      >
        <ResponsiveTooltip v-if="isSplit" :content="accounts[side].name">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            class="w-6 shrink-0 hover:bg-transparent"
            data-side-control
            :aria-label="accounts[side].name"
          >
            <AccountLogo :account="accounts[side]" class="size-6 shrink-0" />
          </Button>
        </ResponsiveTooltip>
        <div class="min-w-0 flex-1">
          <slot :side="side" />
        </div>
      </div>
    </div>
  </FieldLabel>
  <slot v-else side="from" :label="label" />
</template>
