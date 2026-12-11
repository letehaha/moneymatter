import { describe, expect, it } from '@jest/globals';

import { PeriodBucket, buildBucketLookup } from './index';

const findBucketIndex = ({
  transactionTime,
  buckets,
  timezone,
}: {
  transactionTime: Date;
  buckets: PeriodBucket[];
  timezone?: string;
}): number => buildBucketLookup({ buckets, timezone })({ transactionTime });

describe('buildBucketLookup', () => {
  const buckets: PeriodBucket[] = [
    { periodStart: new Date('2025-01-01T00:00:00Z'), periodEnd: new Date('2025-01-31T23:59:59Z') },
    { periodStart: new Date('2025-02-01T00:00:00Z'), periodEnd: new Date('2025-02-28T23:59:59Z') },
    { periodStart: new Date('2025-03-01T00:00:00Z'), periodEnd: new Date('2025-03-31T23:59:59Z') },
  ];

  it('locates the bucket a time falls inside', () => {
    expect(findBucketIndex({ transactionTime: new Date('2025-01-15T12:00:00Z'), buckets })).toBe(0);
    expect(findBucketIndex({ transactionTime: new Date('2025-02-15T12:00:00Z'), buckets })).toBe(1);
    expect(findBucketIndex({ transactionTime: new Date('2025-03-20T12:00:00Z'), buckets })).toBe(2);
  });

  it('treats both bucket edges as inclusive', () => {
    // Exactly on a periodStart.
    expect(findBucketIndex({ transactionTime: new Date('2025-02-01T00:00:00Z'), buckets })).toBe(1);
    // Exactly on a periodEnd.
    expect(findBucketIndex({ transactionTime: new Date('2025-02-28T23:59:59Z'), buckets })).toBe(1);
  });

  it('returns -1 when the time is outside every bucket', () => {
    expect(findBucketIndex({ transactionTime: new Date('2024-12-31T23:59:59Z'), buckets })).toBe(-1);
    expect(findBucketIndex({ transactionTime: new Date('2025-04-01T00:00:00Z'), buckets })).toBe(-1);
  });

  it('handles DST spring-forward and fall-back boundaries in America/New_York', () => {
    const springBuckets: PeriodBucket[] = [
      { periodStart: new Date('2026-03-07T00:00:00.000Z'), periodEnd: new Date('2026-03-07T23:59:59.999Z') },
      { periodStart: new Date('2026-03-08T00:00:00.000Z'), periodEnd: new Date('2026-03-08T23:59:59.999Z') },
      { periodStart: new Date('2026-03-09T00:00:00.000Z'), periodEnd: new Date('2026-03-09T23:59:59.999Z') },
    ];
    const springLookup = buildBucketLookup({ buckets: springBuckets, timezone: 'America/New_York' });

    // 2026-03-08 04:59:59.999Z is 2026-03-07 23:59:59.999 EST
    expect(springLookup({ transactionTime: new Date('2026-03-08T04:59:59.999Z') })).toBe(0);
    // 2026-03-08 05:00:00.000Z is 2026-03-08 00:00:00.000 EST
    expect(springLookup({ transactionTime: new Date('2026-03-08T05:00:00.000Z') })).toBe(1);
    // 2026-03-09 03:59:59.999Z is 2026-03-08 23:59:59.999 EDT (23-hour day)
    expect(springLookup({ transactionTime: new Date('2026-03-09T03:59:59.999Z') })).toBe(1);
    // 2026-03-09 04:00:00.000Z is 2026-03-09 00:00:00.000 EDT
    expect(springLookup({ transactionTime: new Date('2026-03-09T04:00:00.000Z') })).toBe(2);

    const fallBuckets: PeriodBucket[] = [
      { periodStart: new Date('2026-11-01T00:00:00.000Z'), periodEnd: new Date('2026-11-01T23:59:59.999Z') },
      { periodStart: new Date('2026-11-02T00:00:00.000Z'), periodEnd: new Date('2026-11-02T23:59:59.999Z') },
    ];
    const fallLookup = buildBucketLookup({ buckets: fallBuckets, timezone: 'America/New_York' });

    // 2026-11-01 04:00:00.000Z is 2026-11-01 00:00:00.000 EDT
    expect(fallLookup({ transactionTime: new Date('2026-11-01T04:00:00.000Z') })).toBe(0);
    // 2026-11-02 04:59:59.999Z is 2026-11-01 23:59:59.999 EST (25-hour day)
    expect(fallLookup({ transactionTime: new Date('2026-11-02T04:59:59.999Z') })).toBe(0);
    // 2026-11-02 05:00:00.000Z is 2026-11-02 00:00:00.000 EST
    expect(fallLookup({ transactionTime: new Date('2026-11-02T05:00:00.000Z') })).toBe(1);
  });

  it('handles non-day-aligned buckets with a non-UTC timezone and empty buckets', () => {
    expect(findBucketIndex({ transactionTime: new Date('2025-01-15T12:00:00Z'), buckets: [] })).toBe(-1);
    // 2025-02-01 03:00:00Z is 2025-01-31 22:00:00 EST -> bucket 0
    expect(
      findBucketIndex({ transactionTime: new Date('2025-02-01T03:00:00Z'), buckets, timezone: 'America/New_York' }),
    ).toBe(0);
  });

  it('handles positive-offset timezones on day-aligned buckets', () => {
    const tokyoBuckets: PeriodBucket[] = [
      { periodStart: new Date('2026-06-01T00:00:00.000Z'), periodEnd: new Date('2026-06-01T23:59:59.999Z') },
      { periodStart: new Date('2026-06-02T00:00:00.000Z'), periodEnd: new Date('2026-06-02T23:59:59.999Z') },
    ];
    const lookup = buildBucketLookup({ buckets: tokyoBuckets, timezone: 'Asia/Tokyo' });

    // 2026-05-31 15:00:00.000Z is 2026-06-01 00:00:00.000 JST
    expect(lookup({ transactionTime: new Date('2026-05-31T15:00:00.000Z') })).toBe(0);
    // 2026-06-01 14:59:59.999Z is 2026-06-01 23:59:59.999 JST
    expect(lookup({ transactionTime: new Date('2026-06-01T14:59:59.999Z') })).toBe(0);
    // 2026-06-01 15:00:00.000Z is 2026-06-02 00:00:00.000 JST
    expect(lookup({ transactionTime: new Date('2026-06-01T15:00:00.000Z') })).toBe(1);
  });

  it('returns -1 for an invalid date and for a time in a gap between buckets', () => {
    expect(findBucketIndex({ transactionTime: new Date(Number.NaN), buckets })).toBe(-1);

    const gappedBuckets: PeriodBucket[] = [
      { periodStart: new Date('2025-01-01T00:00:00.000Z'), periodEnd: new Date('2025-01-10T23:59:59.999Z') },
      { periodStart: new Date('2025-01-20T00:00:00.000Z'), periodEnd: new Date('2025-01-31T23:59:59.999Z') },
    ];
    expect(findBucketIndex({ transactionTime: new Date('2025-01-15T12:00:00.000Z'), buckets: gappedBuckets })).toBe(-1);
  });
});
