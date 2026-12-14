import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, nextTick, provide, ref, type Ref } from 'vue';

import { type DashboardWidgetSize, useDashboardWidgetSize } from './dashboard-widget-context';

const mountWithSize = ({ size }: { size?: Ref<DashboardWidgetSize | null> }) => {
  let result!: ReturnType<typeof useDashboardWidgetSize>;
  const Child = defineComponent(() => {
    result = useDashboardWidgetSize();
    return () => null;
  });
  mount(
    defineComponent(() => {
      if (size) provide('dashboard-widget-size', size);
      return () => h(Child);
    }),
  );
  return result;
};

describe('useDashboardWidgetSize', () => {
  it('switches to the short and narrow layouts at their row and column limits', async () => {
    const size = ref<DashboardWidgetSize | null>({ w: 3, h: 6 });
    const { isShort, isNarrow, isCompact } = mountWithSize({ size });
    expect([isShort.value, isNarrow.value, isCompact.value]).toEqual([false, false, false]);

    size.value = { w: 2, h: 5 };
    await nextTick();
    expect([isShort.value, isNarrow.value, isCompact.value]).toEqual([true, true, true]);
  });

  it('keeps the full layout without a grid size', () => {
    for (const size of [undefined, ref(null)]) {
      const { isShort, isNarrow, isCompact } = mountWithSize({ size });
      expect([isShort.value, isNarrow.value, isCompact.value]).toEqual([false, false, false]);
    }
  });
});
