import type { RecordId, ReviewAnswers, ReviewEntry, ReviewItem } from '@bt/shared/types';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';

import { useReviewForm } from './use-review-form';

const { saveReviewAnswers } = vi.hoisted(() => ({ saveReviewAnswers: vi.fn() }));

vi.mock('@/api/review', () => ({ saveReviewAnswers, dismissReviewItems: vi.fn() }));
vi.mock('@/components/notification-center', () => ({
  NotificationType: { error: 'error' },
  useNotificationCenter: () => ({ addErrorNotification: vi.fn(), addSuccessNotification: vi.fn() }),
}));
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: (key: string) => key }),
}));

const mountForm = ({ entry }: { entry: Pick<ReviewEntry, 'kind' | 'items'> }) => {
  let form!: ReturnType<typeof useReviewForm>;
  const Wrapper = defineComponent({
    setup() {
      form = useReviewForm({ entry: () => entry as ReviewEntry });
      return () => null;
    },
  });
  mount(Wrapper, { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] } });
  return form;
};

const id = (value: string) => value as RecordId;
const uncategorized: ReviewItem = { id: id('item-1'), type: 'uncategorized' };
const withCategory: ReviewAnswers = { categoryId: id('category-1') };

describe('useReviewForm', () => {
  beforeEach(() => saveReviewAnswers.mockReset().mockResolvedValue(undefined));

  it('sends only the answers to questions that are still open', async () => {
    const form = mountForm({ entry: { kind: 'transaction', items: [uncategorized] } });
    form.answers.value = { ...withCategory, tagId: id('tag-1') };
    await form.save();
    expect(saveReviewAnswers.mock.calls[0]![0]).toEqual({
      itemIds: ['item-1'],
      answers: withCategory,
      confirmOverpay: undefined,
    });
    expect(form.answers.value).toEqual({});
  });

  it('sends the default category of a payee, which is not a question of its own', async () => {
    const form = mountForm({ entry: { kind: 'payee', items: [{ id: id('item-1'), type: 'new_payee' }] } });
    form.answers.value = { ...withCategory };
    await form.save();
    expect(saveReviewAnswers.mock.calls[0]![0].answers).toEqual(withCategory);
  });

  it('keeps the answers after a refused save, so they can be sent again', async () => {
    const form = mountForm({ entry: { kind: 'transaction', items: [uncategorized] } });
    form.answers.value = { ...withCategory };
    saveReviewAnswers.mockRejectedValueOnce(new Error('refused'));
    await expect(form.save()).rejects.toThrow('refused');
    expect(form.answers.value).toEqual(withCategory);
  });
});
