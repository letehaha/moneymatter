import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

import { I18nT } from './i18n-t';

describe('I18nT', () => {
  it('fills placeholders from slots, keeps attributes and logs no scope warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { read: 'Read the {link} first' } } });

    const wrapper = mount(
      { template: '<i18n-t keypath="read" tag="p" class="note"><template #link><a>terms</a></template></i18n-t>' },
      { global: { plugins: [[i18n, { globalInstall: false }]], components: { 'i18n-t': I18nT } } },
    );

    expect(wrapper.html()).toBe('<p class="note">Read the <a>terms</a> first</p>');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
