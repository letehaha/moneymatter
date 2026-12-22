<script setup lang="ts">
import { buttonVariants } from '@/components/lib/ui/button';
import { useDateLocale } from '@/composable/use-date-locale';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { i18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { useVModel } from '@vueuse/core';
import { ChevronLeft, ChevronRight } from '@lucide/vue';
import { getYear } from 'date-fns';
import { DatePicker } from 'v-calendar';
import { computed, nextTick, onMounted, ref, useSlots } from 'vue';

import { isVCalendarSlot } from '../calendar';
import CalendarPageSelect from './calendar-page-select.vue';
import { type CalendarPage, clampPage, getSelectableMonths, getSelectableYears } from './calendar-navigation';

/* Extracted from v-calendar */
interface SimpleDateParts {
  year: number;
  month: number;
  day: number;
  hours: number;
  minutes: number;
  seconds: number;
  milliseconds: number;
}
type DateSource = Date | string | number;
type DatePickerDate = DateSource | Partial<SimpleDateParts> | null;
interface DatePickerRangeObject {
  start: Exclude<DatePickerDate, null>;
  end: Exclude<DatePickerDate, null>;
}
type DatePickerModel = DatePickerDate | DatePickerRangeObject;

defineOptions({
  inheritAttrs: false,
});

const props = withDefaults(
  defineProps<{
    modelValue?: string | number | Date | DatePickerModel;
    modelModifiers?: object;
    columns?: number;
    type?: 'single' | 'range';
  }>(),
  {
    type: 'single',
    columns: 1,
    modelValue: undefined,
    modelModifiers: undefined,
  },
);
const emits = defineEmits<{
  (e: 'update:modelValue', payload: typeof props.modelValue): void;
}>();

const modelValue = useVModel(props, 'modelValue', emits, {
  passive: true,
});

const datePicker = ref<InstanceType<typeof DatePicker>>();
// In this current version of v-calendar has the calendarRef instance, which is
// required to handle arrow nav.
const calendarRef = computed(() => datePicker.value?.calendarRef);

const navButtonClass = cn(
  buttonVariants({ variant: 'outline' }),
  'size-7 shrink-0 bg-transparent p-0 opacity-50 shadow-none hover:opacity-100',
);

function handleNav(direction: 'prev' | 'next') {
  if (!calendarRef.value) return;

  if (direction === 'prev') calendarRef.value.movePrev();
  else calendarRef.value.moveNext();
}

const { format } = useDateLocale();
const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);

const currentPage = computed(() => calendarRef.value?.firstPage ?? null);
const pageLimits = computed(() => ({
  minPage: calendarRef.value?.minPage,
  maxPage: calendarRef.value?.maxPage,
}));

const toYearOption = ({ year }: { year: number }) => ({ value: year, label: String(year) });
// 'LLLL' is the standalone form; 'MMMM' declines the month name in Slavic locales.
const toMonthOption = ({ month }: { month: number }) => ({
  value: month,
  label: format(new Date(2000, month - 1, 1), 'LLLL'),
  number: String(month).padStart(2, '0'),
});

const yearOptions = computed(() =>
  currentPage.value
    ? getSelectableYears({
        ...pageLimits.value,
        currentYear: getYear(new Date()),
      }).map((year) => toYearOption({ year }))
    : [],
);
const monthOptions = computed(() =>
  currentPage.value
    ? getSelectableMonths({ year: currentPage.value.year, ...pageLimits.value }).map((month) =>
        toMonthOption({ month }),
      )
    : [],
);

function goTo({ year, month }: Partial<CalendarPage>) {
  if (!calendarRef.value || !currentPage.value) return;

  // v-calendar ignores a move to a page outside its limits, so an unclamped year pick would do nothing.
  const page = clampPage({
    page: { year: year ?? currentPage.value.year, month: month ?? currentPage.value.month },
    ...pageLimits.value,
  });
  calendarRef.value.move(page);
}

onMounted(async () => {
  await nextTick();
  if (modelValue.value instanceof Date && calendarRef.value) calendarRef.value.focusDate(modelValue.value);
});

// Reactive locale for v-calendar - tracks i18n locale changes
const calendarLocale = computed(() => {
  // Access the reactive locale value to ensure reactivity (locale is same as getCurrentLocale())
  return i18n.global.locale.value;
});

const $slots = useSlots();
const vCalendarSlots = computed(() =>
  Object.keys($slots)
    .filter((name) => isVCalendarSlot(name))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .reduce((obj: Record<string, any>, key: string) => {
      // eslint-disable-next-line no-param-reassign
      obj[key] = $slots[key];
      return obj;
    }, {}),
);
</script>

<template>
  <div class="relative">
    <div v-if="$attrs.mode !== 'time'" class="absolute top-3 z-1 flex w-full items-center justify-between gap-1 px-3">
      <button type="button" :class="navButtonClass" @click="handleNav('prev')">
        <ChevronLeft class="size-4" />
      </button>

      <template v-if="currentPage">
        <CalendarPageSelect
          :model-value="toMonthOption({ month: currentPage.month })"
          :options="monthOptions"
          :title="$t('common.dateSelector.periodTypes.month')"
          class="min-w-0 flex-1"
          @update:model-value="({ value }) => goTo({ month: value })"
        />
        <CalendarPageSelect
          :model-value="toYearOption({ year: currentPage.year })"
          :options="yearOptions"
          :title="$t('common.dateSelector.periodTypes.year')"
          with-search
          class="w-20 shrink-0"
          @update:model-value="({ value }) => goTo({ year: value })"
        />
      </template>

      <button type="button" :class="navButtonClass" @click="handleNav('next')">
        <ChevronRight class="size-4" />
      </button>
    </div>

    <!-- Untrimmed weeks keep the height constant, so the arrows in a bottom drawer stay put between months. -->
    <DatePicker
      ref="datePicker"
      v-model="modelValue"
      v-bind="$attrs"
      :model-modifiers="modelModifiers"
      :locale="calendarLocale"
      class="calendar"
      :trim-weeks="!isMobile"
      :transition="'none'"
      :columns="columns"
    >
      <template v-for="(_, slot) of vCalendarSlots" #[slot]="scope">
        <slot :name="slot" v-bind="scope" />
      </template>
    </DatePicker>
  </div>
</template>
