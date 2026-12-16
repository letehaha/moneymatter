import transactionsEn from '@/i18n/locales/chunks/en/pages/transactions.json';
import type { TransactionModel } from '@bt/shared/types';
import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

import PlannedIndicator from './planned-indicator.vue';

vi.mock('@/composable/use-date-locale', () => ({ useDateLocale: () => ({ format: () => '1 Dec 2026' }) }));

const i18n = createI18n({ legacy: false, locale: 'en', missingWarn: false, messages: { en: transactionsEn } });

const markerLabels = ({ transaction, hideConfirmed = false }: { transaction: object; hideConfirmed?: boolean }) =>
  mount(PlannedIndicator, {
    props: { transaction: { isPlanned: false, ...transaction } as TransactionModel, hideConfirmed },
    global: { plugins: [i18n] },
  })
    .findAll('[aria-label]')
    .map((marker) => marker.attributes('aria-label'));

describe('PlannedIndicator', () => {
  it('marks a row a bank transaction was merged into, also where confirmed plans are hidden', () => {
    const transaction = { manualMatch: { matchedAt: '2026-12-01T00:00:00.000Z' } };

    expect(markerLabels({ transaction })).toEqual(['Merged with a bank transaction']);
    expect(markerLabels({ transaction, hideConfirmed: true })).toEqual(['Merged with a bank transaction']);
  });

  it('shows nothing for a plain row, and both markers for a pending matched row', () => {
    expect(markerLabels({ transaction: { manualMatch: null } })).toEqual([]);
    expect(markerLabels({ transaction: { isPending: true, manualMatch: { matchedAt: '2026-12-01' } } })).toEqual([
      'Pending',
      'Merged with a bank transaction',
    ]);
  });
});
