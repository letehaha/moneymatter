<script setup lang="ts">
import PlanRestricted from '@/components/billing/plan-restricted.vue';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import { FEATURES } from '@bt/shared/types';
import { SparklesIcon } from '@lucide/vue';

import { useGoalsAccess } from '../composables/use-goals-access';

const { isPlanGated, hasTrialRecord, isTrialAvailable, isStartingTrial, startTrial } = useGoalsAccess();
</script>

<template>
  <Callout v-if="isTrialAvailable" variant="info" :icon="SparklesIcon" :title="$t('goals.access.trialTitle')">
    <p class="text-muted-foreground text-sm">{{ $t('goals.access.trialDescription') }}</p>
    <Button size="sm" variant="soft-primary" class="mt-3" :disabled="isStartingTrial" @click="startTrial">
      {{ $t('goals.access.startTrial') }}
    </Button>
  </Callout>

  <PlanRestricted
    v-else-if="isPlanGated"
    :feature="FEATURES.goals"
    :hint="hasTrialRecord ? $t('goals.access.trialEnded') : undefined"
  />
</template>
