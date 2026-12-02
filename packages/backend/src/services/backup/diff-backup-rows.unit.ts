import { describe, expect, it } from '@jest/globals';

import { diffRows } from './diff-backup-rows';

describe('diffRows', () => {
  it('reports no difference for identical rows', () => {
    const rows = [{ id: 'a', name: 'Cash' }];
    expect(diffRows({ current: rows, backup: structuredClone(rows) })).toEqual({
      addedSinceBackup: 0,
      removedSinceBackup: 0,
      changedSinceBackup: 0,
    });
  });

  it('counts rows added, removed and changed since the backup', () => {
    const backup = [
      { id: 'kept', name: 'Cash' },
      { id: 'edited', name: 'Card' },
      { id: 'deleted', name: 'Old' },
    ];
    const current = [
      { id: 'kept', name: 'Cash' },
      { id: 'edited', name: 'Debit card' },
      { id: 'new', name: 'Savings' },
    ];

    expect(diffRows({ current, backup })).toEqual({
      addedSinceBackup: 1,
      removedSinceBackup: 1,
      changedSinceBackup: 1,
    });
  });

  it('ignores derived columns and columns only one side carries', () => {
    const backup = [{ id: 'a', name: 'Cash', currentBalance: '10', refCurrentBalance: '10', updatedAt: '2026-01-01' }];
    const current = [
      { id: 'a', name: 'Cash', currentBalance: '25', refCurrentBalance: '27', updatedAt: '2026-02-01', addedLater: 1 },
    ];

    expect(diffRows({ current, backup }).changedSinceBackup).toBe(0);
  });

  it('compares nested values by content', () => {
    const backup = [{ id: 'a', location: { lat: 1, lng: 2 } }];

    expect(diffRows({ current: [{ id: 'a', location: { lat: 1, lng: 2 } }], backup }).changedSinceBackup).toBe(0);
    expect(diffRows({ current: [{ id: 'a', location: { lat: 1, lng: 3 } }], backup }).changedSinceBackup).toBe(1);
  });
});
