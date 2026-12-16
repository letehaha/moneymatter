import { describe, expect, it } from 'vitest';
import { nextTick, ref } from 'vue';

import { useHint } from './use-hint';

describe('useHint', () => {
  it('stays dismissed per id across instances and follows a reactive id', async () => {
    const id = ref('hint-a');
    const hint = useHint({ id });
    expect(hint.isNew.value).toBe(true);

    hint.dismiss();
    hint.dismiss();
    expect(hint.isNew.value).toBe(false);
    expect(useHint({ id: 'hint-a' }).isNew.value).toBe(false);
    await nextTick();
    expect(JSON.parse(localStorage.getItem('hints:dismissed')!)).toEqual(['hint-a']);

    id.value = 'hint-b';
    expect(hint.isNew.value).toBe(true);
  });
});
