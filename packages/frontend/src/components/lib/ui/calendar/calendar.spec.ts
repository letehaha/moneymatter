import SelectField from '@/components/fields/select-field.vue';
import { i18n } from '@/i18n';
import { type VueWrapper, mount } from '@vue/test-utils';
import { type DefineComponent, nextTick } from 'vue';

import Calendar from './Calendar.vue';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal('ResizeObserver', ResizeObserverStub);

interface Option {
  value: number;
  label: string;
}

const mountCalendar = async (props: { modelValue: Date; minDate?: Date; maxDate?: Date }) => {
  const wrapper = mount(Calendar, {
    props: { mode: 'date', ...props } as InstanceType<typeof Calendar>['$props'],
    global: { plugins: [i18n] },
  });
  await nextTick();
  await nextTick();
  return wrapper;
};

const getSelects = ({ wrapper }: { wrapper: VueWrapper }) => {
  const [month, year] = wrapper.findAllComponents(
    SelectField as unknown as DefineComponent<{ modelValue: Option; values: Option[] }>,
  );
  return { month: month!, year: year! };
};

const getShown = ({ wrapper }: { wrapper: VueWrapper }) => {
  const { month, year } = getSelects({ wrapper });
  return [year.props('modelValue').value, month.props('modelValue').value];
};

const pick = async ({ select, value }: { select: ReturnType<typeof getSelects>['month']; value: number }) => {
  const option = select.props('values').find((item: Option) => item.value === value);
  expect(option).toBeDefined();
  select.vm.$emit('update:modelValue', option);
  await nextTick();
  await nextTick();
};

describe('Calendar month and year selects', () => {
  it('moves the calendar without changing the date until a day is clicked', async () => {
    const wrapper = await mountCalendar({ modelValue: new Date(2026, 8, 15) });
    expect(getShown({ wrapper })).toEqual([2026, 9]);

    await pick({ select: getSelects({ wrapper }).year, value: 2022 });
    expect(getShown({ wrapper })).toEqual([2022, 9]);

    await pick({ select: getSelects({ wrapper }).month, value: 3 });
    expect(getShown({ wrapper })).toEqual([2022, 3]);
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();

    await wrapper.find('.id-2022-03-10 .vc-day-content').trigger('click');
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([new Date(2022, 2, 10)]);
  });

  it('follows the arrows across a year boundary', async () => {
    const wrapper = await mountCalendar({ modelValue: new Date(2026, 0, 15) });

    const [prev, , , next] = wrapper.findAll('button');

    await prev!.trigger('click');
    await nextTick();

    expect(getShown({ wrapper })).toEqual([2025, 12]);

    await next!.trigger('click');
    await nextTick();

    expect(getShown({ wrapper })).toEqual([2026, 1]);
  });

  it('opens on a month the selects offer when the date is outside the limits', async () => {
    const wrapper = await mountCalendar({
      modelValue: new Date(2026, 5, 15),
      minDate: new Date(2026, 8, 10),
      maxDate: new Date(2027, 1, 3),
    });
    const { month, year } = getSelects({ wrapper });

    expect(year.props('values')).toContainEqual(year.props('modelValue'));
    expect(month.props('values')).toContainEqual(month.props('modelValue'));
  });

  it('lands on the nearest allowed month when the picked year does not hold the current one', async () => {
    const wrapper = await mountCalendar({
      modelValue: new Date(2025, 5, 15),
      minDate: new Date(2024, 10, 20),
      maxDate: new Date(2026, 1, 3),
    });
    expect(
      getSelects({ wrapper })
        .year.props('values')
        .map(({ value }: Option) => value),
    ).toEqual([2026, 2025, 2024]);

    await pick({ select: getSelects({ wrapper }).year, value: 2024 });

    expect(getShown({ wrapper })).toEqual([2024, 11]);
    expect(
      getSelects({ wrapper })
        .month.props('values')
        .map(({ value }: Option) => value),
    ).toEqual([11, 12]);
  });

  it('names months in the standalone form', async () => {
    i18n.global.locale.value = 'uk';
    const wrapper = await mountCalendar({ modelValue: new Date(2026, 8, 15) });

    expect(getSelects({ wrapper }).month.props('modelValue').label).toBe('вересень');
    i18n.global.locale.value = 'en';
  });
});
