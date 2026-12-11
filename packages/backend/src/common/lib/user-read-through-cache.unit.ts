import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { namespace } from '@models/connection';
import { redisClient } from '@root/redis-client';

import { createUserReadThroughCache } from './user-read-through-cache';

describe('createUserReadThroughCache', () => {
  const getMock = jest.mocked(redisClient.get);
  const setexMock = jest.mocked(redisClient.setex);
  const unlinkMock = jest.mocked(redisClient.unlink);
  const scanStreamMock = jest.mocked(redisClient.scanStream);

  const cache = createUserReadThroughCache<{ count: number }>({
    namespace: 'test_ns:v1',
    logPrefix: 'TestCache',
    ttl: 300,
    validate: ({ value }) =>
      Boolean(value) && typeof value === 'object' && typeof (value as { count?: unknown }).count === 'number',
  });

  beforeEach(() => {
    jest.clearAllMocks();
    getMock.mockResolvedValue(null);
  });

  it('returns cached values and cached null without invoking load', async () => {
    const load = jest.fn(async () => ({ count: 99 }));

    getMock.mockResolvedValueOnce(JSON.stringify({ value: { count: 7 } }));
    await expect(cache.getOrLoad({ userId: 1, load })).resolves.toEqual({ count: 7 });

    getMock.mockResolvedValueOnce(JSON.stringify({ value: null }));
    await expect(cache.getOrLoad({ userId: 1, load })).resolves.toBeNull();

    expect(load).not.toHaveBeenCalled();
    expect(setexMock).not.toHaveBeenCalled();
  });

  it('treats malformed Redis payloads as misses and repopulates the cache', async () => {
    const load = jest.fn(async () => ({ count: 5 }));

    getMock.mockResolvedValueOnce(JSON.stringify({ wrongKey: true }));
    await expect(cache.getOrLoad({ userId: 2, load })).resolves.toEqual({ count: 5 });

    getMock.mockResolvedValueOnce(JSON.stringify({ value: { count: 'not-a-number' } }));
    await expect(cache.getOrLoad({ userId: 2, load })).resolves.toEqual({ count: 5 });

    expect(load).toHaveBeenCalledTimes(2);
    expect(setexMock).toHaveBeenCalledWith('test_ns:v1:2', 300, JSON.stringify({ value: { count: 5 } }));
  });

  it('bypasses Redis read and write inside an active CLS transaction', async () => {
    const load = jest.fn(async () => ({ count: 11 }));
    getMock.mockResolvedValue(JSON.stringify({ value: { count: 1 } }));

    await namespace.runPromise(async () => {
      namespace.set('transaction', { finished: undefined, afterCommit: jest.fn() });
      await expect(cache.getOrLoad({ userId: 3, load })).resolves.toEqual({ count: 11 });
    });

    expect(load).toHaveBeenCalledTimes(1);
    expect(getMock).not.toHaveBeenCalled();
    expect(setexMock).not.toHaveBeenCalled();
  });

  it('invalidates single users, deduplicated batches, and bulk options', async () => {
    await cache.invalidate({ userId: 4 });
    expect(unlinkMock).toHaveBeenCalledWith('test_ns:v1:4');

    await cache.invalidateMany({ userIds: [5, 6, 5] });
    expect(unlinkMock).toHaveBeenCalledWith('test_ns:v1:5', 'test_ns:v1:6');

    await cache.invalidateForBulkOptions({ options: { where: { userId: 7 } } });
    expect(unlinkMock).toHaveBeenCalledWith('test_ns:v1:7');

    await cache.invalidateForBulkOptions({ options: { where: { currencyCode: 'USD' } } });
    expect(scanStreamMock).toHaveBeenCalledWith({ match: 'test_ns:v1:*', count: 200 });
  });
});
