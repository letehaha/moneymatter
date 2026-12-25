<script lang="ts" setup>
import { roundCoordinate } from '@/common/utils/coordinates';
import { buildMapUrl } from '@/common/utils/map-url';
import FieldLabel from '@/components/fields/components/field-label.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useNotificationCenter } from '@/components/notification-center';
import { LocateIcon, MapIcon, MapPinIcon, XIcon } from '@lucide/vue';
import { createReusableTemplate } from '@vueuse/core';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { useMapPickerSetting } from '../composables/use-map-picker-setting';
import { useReverseGeocodedLabel } from '../composables/use-reverse-geocoded-label';
import { resolveFormLocation } from '../utils/resolve-form-location';
import LocationPickerDialog from './location-picker-dialog.vue';

const latitude = defineModel<number | null | undefined>('latitude', { required: true });
const longitude = defineModel<number | null | undefined>('longitude', { required: true });

defineProps<{
  /** Unset where a parent shows the label; the actions then sit under the inputs. */
  label?: string;
  disabled?: boolean;
  latitudeError?: string;
  longitudeError?: string;
}>();

const emit = defineEmits<{ 'blur-latitude': []; 'blur-longitude': [] }>();

const { t } = useI18n();
const { addErrorNotification } = useNotificationCenter();

const [DefineActions, ReuseActions] = createReusableTemplate();
const [DefineMapLink, ReuseMapLink] = createReusableTemplate();

const isFilled = computed(() => latitude.value != null || longitude.value != null);
const mapUrl = computed(() => {
  const location = resolveFormLocation({ latitude: latitude.value, longitude: longitude.value });
  return location ? buildMapUrl(location) : null;
});

const isLocating = ref(false);
const useCurrentLocation = () => {
  if (!navigator.geolocation) {
    addErrorNotification(t('dialogs.manageTransaction.form.location.unsupported'));
    return;
  }
  isLocating.value = true;
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      latitude.value = roundCoordinate({ value: coords.latitude });
      longitude.value = roundCoordinate({ value: coords.longitude });
      isLocating.value = false;
    },
    (error) => {
      const key = error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable';
      addErrorNotification(t(`dialogs.manageTransaction.form.location.${key}`));
      isLocating.value = false;
    },
    { enableHighAccuracy: true, timeout: 10_000 },
  );
};
const clearLocation = () => {
  latitude.value = null;
  longitude.value = null;
};

const { enabled: isMapPickerEnabled } = useMapPickerSetting();
const isPickerOpen = ref(false);

const { label: placeLabel, setKnownLabel } = useReverseGeocodedLabel({
  latitude,
  longitude,
  enabled: isMapPickerEnabled,
});

const applyPicked = (picked: { latitude: number; longitude: number; label: string | null }) => {
  const rounded = {
    latitude: roundCoordinate({ value: picked.latitude }),
    longitude: roundCoordinate({ value: picked.longitude }),
  };
  latitude.value = rounded.latitude;
  longitude.value = rounded.longitude;
  setKnownLabel({ ...rounded, label: picked.label });
};
</script>

<template>
  <DefineMapLink>
    <DesktopOnlyTooltip v-if="mapUrl" :content="$t('common.transactions.record.locationTooltip')">
      <a
        :href="mapUrl"
        target="_blank"
        rel="noopener noreferrer"
        :aria-label="$t('common.transactions.record.locationTooltip')"
        class="text-muted-foreground hover:text-foreground flex size-5 items-center justify-center"
      >
        <MapPinIcon class="size-3.5" />
      </a>
    </DesktopOnlyTooltip>
  </DefineMapLink>

  <DefineActions>
    <div class="flex items-center gap-1">
      <Button
        type="button"
        variant="ghost-primary"
        size="sm"
        class="h-6 px-2 text-xs"
        :disabled="disabled || isLocating"
        @click="useCurrentLocation"
      >
        <LocateIcon class="size-3.5" />
        {{ $t('dialogs.manageTransaction.form.location.useCurrent') }}
      </Button>
      <DesktopOnlyTooltip v-if="isFilled" :content="$t('dialogs.manageTransaction.form.location.clear')">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          class="size-6"
          :disabled="disabled"
          :aria-label="$t('dialogs.manageTransaction.form.location.clear')"
          @click="clearLocation"
        >
          <XIcon class="size-3.5" />
        </Button>
      </DesktopOnlyTooltip>
    </div>
  </DefineActions>

  <div>
    <FieldLabel :label="label" only-template>
      <template v-if="mapUrl" #label-after>
        <ReuseMapLink />
      </template>
      <template #label-right>
        <ReuseActions />
      </template>
      <div class="grid grid-cols-[1fr_1fr_auto] gap-2">
        <InputField
          v-model="latitude"
          type="number"
          :placeholder="$t('dialogs.manageTransaction.form.location.latitudePlaceholder')"
          :aria-label="$t('dialogs.manageTransaction.form.location.latitudePlaceholder')"
          :disabled="disabled"
          :error-message="latitudeError"
          @blur="emit('blur-latitude')"
        />
        <InputField
          v-model="longitude"
          type="number"
          :placeholder="$t('dialogs.manageTransaction.form.location.longitudePlaceholder')"
          :aria-label="$t('dialogs.manageTransaction.form.location.longitudePlaceholder')"
          :disabled="disabled"
          :error-message="longitudeError"
          @blur="emit('blur-longitude')"
        />
        <DesktopOnlyTooltip :content="$t('dialogs.manageTransaction.form.location.pickOnMap')">
          <Button
            type="button"
            variant="secondary"
            size="icon"
            class="shrink-0"
            :disabled="disabled"
            :aria-label="$t('dialogs.manageTransaction.form.location.pickOnMap')"
            @click="isPickerOpen = true"
          >
            <MapIcon class="size-4" />
          </Button>
        </DesktopOnlyTooltip>
      </div>
      <div v-if="placeLabel" class="text-muted-foreground mt-1.5 flex items-center gap-1 text-xs">
        <MapPinIcon class="size-3 shrink-0" />
        <span class="truncate">{{ placeLabel }}</span>
      </div>
      <div v-if="!label" class="mt-1 flex items-center justify-end gap-1">
        <ReuseMapLink />
        <ReuseActions />
      </div>
    </FieldLabel>

    <LocationPickerDialog
      v-model:open="isPickerOpen"
      :latitude="latitude"
      :longitude="longitude"
      @select="applyPicked"
    />
  </div>
</template>
