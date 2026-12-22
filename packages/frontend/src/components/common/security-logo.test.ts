import { ASSET_CLASS, SECURITY_PROVIDER } from '@bt/shared/types/investments';
import { mount } from '@vue/test-utils';

import BrandLogo from './brand-logo.vue';
import SecurityLogo from './security-logo.vue';

const FUND = {
  symbol: 'FUND',
  name: 'Private fund',
  assetClass: ASSET_CLASS.stocks,
  providerName: SECURITY_PROVIDER.custom,
};

describe('SecurityLogo', () => {
  it('draws the logo picked for a custom security, or its first letter, at the size the caller asks for', () => {
    const picked = mount(SecurityLogo, {
      props: { security: { ...FUND, logoInitials: 'AB' } },
      attrs: { class: 'size-11' },
    });
    expect(picked.text()).toBe('AB');
    expect(picked.classes()).toContain('size-11');
    expect(picked.classes()).not.toContain('size-6');

    expect(mount(SecurityLogo, { props: { security: FUND } }).text()).toBe('P');
  });

  it('never draws a letter for a listed security', () => {
    const listed = mount(SecurityLogo, { props: { security: { ...FUND, providerName: SECURITY_PROVIDER.yahoo } } });
    expect(listed.findComponent(BrandLogo).exists()).toBe(false);
  });
});
