import { mount } from '@vue/test-utils';
import { DrawerRootNested } from 'vaul-vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';

import Drawer from './Drawer.vue';

const mountTree = ({ template }: { template: string }) => mount(defineComponent({ components: { Drawer }, template }));

describe('Drawer', () => {
  // vaul-vue's 200ms timer survives unmount and would touch `document` after jsdom is gone.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the plain root when nothing above it is a drawer', () => {
    const wrapper = mountTree({ template: '<Drawer />' });

    expect(wrapper.findComponent(DrawerRootNested).exists()).toBe(false);
  });

  it('switches to the nested root for a drawer rendered inside another one', () => {
    const wrapper = mountTree({ template: '<Drawer><Drawer /></Drawer>' });

    expect(wrapper.findAllComponents(DrawerRootNested)).toHaveLength(1);
  });
});
