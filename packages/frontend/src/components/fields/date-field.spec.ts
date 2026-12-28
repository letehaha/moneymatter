import { i18n } from '@/i18n';
import { flushPromises, mount } from '@vue/test-utils';

import DateField from './date-field.vue';

const safari = vi.hoisted(() => ({ isSafariMobile: false }));
vi.mock('@/composable/detect-safari', () => ({ useSafariDetection: () => safari }));

const CalendarStub = {
  name: 'CalendarStub',
  props: { modelValue: { type: Date, default: undefined } },
  emits: ['update:modelValue'],
  template: '<div />',
};

const SlotStub = { template: '<div><slot /></div>' };
const PopoverStub = { name: 'PopoverStub', props: { open: Boolean }, template: '<div><slot /></div>' };

const mountComponent = (props: {
  modelValue: Date;
  mode?: 'date' | 'dateTime';
  calendarOptions?: { minDate?: Date; maxDate?: Date };
  hideInputTime?: boolean;
  clearable?: boolean;
}) =>
  mount(DateField, {
    props,
    global: {
      stubs: { Popover: PopoverStub, PopoverTrigger: SlotStub, PopoverContent: SlotStub, Calendar: CalendarStub },
      mocks: { $t: (key: string) => key },
    },
  });

describe('DateField component', () => {
  afterEach(() => {
    safari.isSafariMobile = false;
  });

  it('does not emit update:modelValue when the calendar clears its selection', async () => {
    const modelValue = new Date('2024-05-10T12:00:00.000Z');
    const wrapper = mountComponent({ modelValue });

    const calendar = wrapper.findComponent({ name: 'CalendarStub' });
    calendar.vm.$emit('update:modelValue', null);
    await wrapper.vm.$nextTick();

    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    expect(calendar.props('modelValue')).toEqual(modelValue);
  });

  it('keeps the time when only the date is typed into a time-hidden input', async () => {
    const wrapper = mountComponent({ modelValue: new Date('2026-08-22T15:05:42'), hideInputTime: true });

    const input = wrapper.find('input[type="date"]');
    expect((input.element as HTMLInputElement).value).toBe('2026-08-22');
    await input.setValue('2026-08-20');

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([new Date('2026-08-20T15:05:42')]);
  });

  it('keeps the popover open while the time changes and closes it on a day pick', async () => {
    const wrapper = mountComponent({ modelValue: new Date(2026, 7, 22, 15, 5) });
    const popover = wrapper.findComponent({ name: 'PopoverStub' });
    const calendar = wrapper.findComponent({ name: 'CalendarStub' });
    (wrapper.vm as unknown as { open: () => void }).open();
    await wrapper.vm.$nextTick();

    calendar.vm.$emit('update:modelValue', new Date(2026, 7, 22, 18, 5));
    await wrapper.vm.$nextTick();
    expect(popover.props('open')).toBe(true);

    calendar.vm.$emit('update:modelValue', new Date(2026, 7, 20, 18, 5));
    await wrapper.vm.$nextTick();
    expect(popover.props('open')).toBe(false);
  });

  it.each([
    { hideInputTime: false, isEnabled: false },
    { hideInputTime: true, isEnabled: true },
  ])(
    'on Safari mobile enables the calendar trigger only when the input hides the time ($hideInputTime)',
    ({ hideInputTime, isEnabled }) => {
      safari.isSafariMobile = true;
      const wrapper = mountComponent({ modelValue: new Date(2026, 7, 22, 15, 5), hideInputTime });

      const trigger = wrapper.findAll('button').at(-1)!;
      expect(trigger.attributes('disabled') === undefined).toBe(isEnabled);
    },
  );

  it('does not emit dates before year 1900 typed into the input', async () => {
    const wrapper = mountComponent({ modelValue: new Date('2026-08-22T10:00:00') });

    const input = wrapper.find('input[type="datetime-local"]');
    await input.setValue('0026-08-22 10:00');

    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  });

  it('emits dates from year 1900 onward typed into the input', async () => {
    const wrapper = mountComponent({ modelValue: new Date('2026-08-22T10:00:00') });

    const input = wrapper.find('input[type="datetime-local"]');
    await input.setValue('1900-01-01 10:00');

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([new Date('1900-01-01 10:00')]);
  });

  it('reverts a pre-1900 date to the last valid value on blur', async () => {
    const modelValue = new Date('2026-08-22T10:00:00');
    const wrapper = mountComponent({ modelValue });

    const input = wrapper.find('input[type="datetime-local"]');
    await input.setValue('0026-08-22 10:00');
    await input.trigger('blur');

    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    // The native datetime-local getter canonicalizes to the T separator.
    expect((input.element as HTMLInputElement).value).toBe('2026-08-22T10:00');
  });

  it('keeps the 4-digit-year cap and no min when no calendar bounds are given', () => {
    const wrapper = mountComponent({ modelValue: new Date('2026-08-22T10:00:00') });

    const input = wrapper.find('input[type="datetime-local"]');
    expect(input.attributes('max')).toBe('9999-12-31T23:59');
    expect(input.attributes('min')).toBeUndefined();
  });

  it('does not bind the calendar bounds to the native datetime input', () => {
    const wrapper = mountComponent({
      modelValue: new Date('2026-08-22T10:00:00'),
      calendarOptions: { minDate: new Date(2026, 0, 5, 8, 30), maxDate: new Date(2026, 11, 24, 18, 45) },
    });

    const input = wrapper.find('input[type="datetime-local"]');
    expect(input.attributes('min')).toBeUndefined();
    expect(input.attributes('max')).toBe('9999-12-31T23:59');
  });

  describe('emptied input', () => {
    it('clears a clearable field', async () => {
      const wrapper = mountComponent({ modelValue: new Date(2026, 7, 22), mode: 'date', clearable: true });

      await wrapper.find('input[type="date"]').setValue('');

      expect(wrapper.emitted('clear')).toHaveLength(1);
      expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    });

    it('shows the kept date again on blur when the field is not clearable', async () => {
      const wrapper = mountComponent({ modelValue: new Date(2026, 7, 22), mode: 'date' });
      const input = wrapper.find('input[type="date"]');

      await input.setValue('');
      await input.trigger('blur');

      expect(wrapper.emitted('clear')).toBeUndefined();
      expect(wrapper.emitted('update:modelValue')).toBeUndefined();
      expect((input.element as HTMLInputElement).value).toBe('2026-08-22');
    });
  });

  describe('date mode', () => {
    it('renders a date-only input bounded by the calendar options', () => {
      const wrapper = mountComponent({
        modelValue: new Date(2026, 7, 22, 10, 0),
        mode: 'date',
        calendarOptions: { minDate: new Date(2026, 0, 5, 8, 30), maxDate: new Date(2026, 11, 24, 18, 45) },
      });

      const input = wrapper.find('input[type="date"]');
      expect((input.element as HTMLInputElement).value).toBe('2026-08-22');
      expect(input.attributes('min')).toBe('2026-01-05');
      expect(input.attributes('max')).toBe('2026-12-24');
      expect(wrapper.findComponent({ name: 'CalendarStub' }).attributes('mode')).toBe('date');
    });

    it('emits a typed date as local midnight', async () => {
      const wrapper = mountComponent({ modelValue: new Date(2026, 7, 22), mode: 'date' });

      await wrapper.find('input[type="date"]').setValue('2026-03-01');

      expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([new Date(2026, 2, 1)]);
    });
  });

  describe('on a mobile screen', () => {
    const desktopWidth = window.innerWidth;

    beforeEach(() => {
      // vaul-vue's 200ms timer survives unmount and would touch `document` after jsdom is gone.
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      window.innerWidth = 390;
      Element.prototype.scrollIntoView = vi.fn();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
    });

    afterEach(() => {
      vi.useRealTimers();
      window.innerWidth = desktopWidth;
      vi.unstubAllGlobals();
      document.body.innerHTML = '';
    });

    const click = async ({ element }: { element: Element | null | undefined }) => {
      expect(element).toBeTruthy();
      (element as HTMLElement).click();
      await flushPromises();
    };
    const openDrawers = () => [...document.querySelectorAll('[data-vaul-drawer][data-state="open"]')];
    const findOption = ({ label }: { label: string }) =>
      [...document.querySelectorAll('[role="option"]')].find((option) => option.textContent?.trim() === label);

    it('picks the month and year in drawers over the calendar drawer, then the day', async () => {
      const wrapper = mount(DateField, {
        props: { modelValue: new Date(2026, 8, 15), mode: 'date', label: 'Purchase date' },
        global: { plugins: [i18n] },
        attachTo: document.body,
      });
      await click({ element: wrapper.findAll('button').at(-1)!.element });

      const dateDrawer = document.querySelector('[data-vaul-drawer]')!;
      expect(dateDrawer.textContent).toContain('Purchase date');
      const [monthTrigger, yearTrigger] = dateDrawer.querySelectorAll('[aria-haspopup="dialog"]');

      await click({ element: yearTrigger });
      await click({ element: findOption({ label: '2022' }) });
      expect(openDrawers()).toEqual([dateDrawer]);
      await click({ element: monthTrigger });
      await click({ element: findOption({ label: 'March' }) });
      expect(openDrawers()).toEqual([dateDrawer]);

      expect(yearTrigger!.textContent).toContain('2022');
      expect(monthTrigger!.textContent).toContain('March');
      expect(wrapper.emitted('update:modelValue')).toBeUndefined();

      await click({ element: dateDrawer.querySelector('.id-2022-03-10 .vc-day-content') });

      expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([new Date(2022, 2, 10)]);
      expect(dateDrawer.getAttribute('data-state')).toBe('closed');
      wrapper.unmount();
    });
  });
});
