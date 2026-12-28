import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import OtpField from './otp-field.vue';

const mountField = ({ modelValue }: { modelValue: string }) => {
  const wrapper = mount(OtpField, {
    props: {
      modelValue,
      label: 'Code',
      'onUpdate:modelValue': (value: string) => wrapper.setProps({ modelValue: value }),
    },
    attachTo: document.body,
  });
  return wrapper;
};

const cellTexts = ({ wrapper }: { wrapper: ReturnType<typeof mountField> }) =>
  wrapper.findAll('[data-testid="otp-cell"]').map((cell) => cell.text());

describe('OtpField', () => {
  it('is one input that browsers can fill with a code from a message or email', async () => {
    const wrapper = mountField({ modelValue: '' });
    const inputs = wrapper.findAll('input');
    expect(inputs).toHaveLength(1);
    expect(inputs[0]!.attributes()).toMatchObject({
      'aria-label': 'Code',
      autocomplete: 'one-time-code',
      inputmode: 'numeric',
      maxlength: '6',
    });

    await inputs[0]!.setValue('041');
    expect(wrapper.props('modelValue')).toBe('041');
    expect(cellTexts({ wrapper })).toEqual(['0', '4', '1', '', '', '']);

    await inputs[0]!.setValue('04a');
    expect(wrapper.props('modelValue')).toBe('041');

    await wrapper.setProps({ modelValue: '' });
    expect(cellTexts({ wrapper })).toEqual(['', '', '', '', '', '']);

    await inputs[0]!.trigger('paste', { clipboardData: { getData: () => '123-456' } });
    expect(wrapper.props('modelValue')).toBe('123456');
    wrapper.unmount();
  });

  it('shows a preset code with rounded outer cells', () => {
    const wrapper = mountField({ modelValue: '012345' });
    expect(cellTexts({ wrapper })).toEqual(['0', '1', '2', '3', '4', '5']);

    const cells = wrapper.findAll('[data-testid="otp-cell"]');
    expect(cells[0]!.classes()).toContain('rounded-l-md');
    expect(cells[5]!.classes()).toContain('rounded-r-md');
    wrapper.unmount();
  });

  it('takes the focus back when a request that disabled it ends', async () => {
    const wrapper = mountField({ modelValue: '' });
    await wrapper.setProps({ autofocus: true, disabled: true });
    expect(document.activeElement).not.toBe(wrapper.find('input').element);

    await wrapper.setProps({ disabled: false });
    expect(document.activeElement).toBe(wrapper.find('input').element);
    wrapper.unmount();
  });
});
