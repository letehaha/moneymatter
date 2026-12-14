import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { redisClient } from '@root/redis-client';

import { CacheClient } from './cache';

async function* batchesOf({ batches }: { batches: string[][] }) {
  for (const batch of batches) {
    yield batch;
  }
}

async function* failingStream() {
  yield ['k:1'];
  throw new Error('redis scan failure');
}

describe('CacheClient', () => {
  const unlinkMock = jest.mocked(redisClient.unlink);
  const scanStreamMock = jest.mocked(redisClient.scanStream);
  const mgetMock = jest.mocked(redisClient.mget);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('unlinks a single key when isPattern is false', async () => {
    const cache = new CacheClient();
    await cache.delete('user_settings:v1:42');

    expect(unlinkMock).toHaveBeenCalledTimes(1);
    expect(unlinkMock).toHaveBeenCalledWith('user_settings:v1:42');
    expect(scanStreamMock).not.toHaveBeenCalled();
  });

  it('scans and unlinks batches without calling KEYS when isPattern is true', async () => {
    scanStreamMock.mockReturnValue(batchesOf({ batches: [['k:1', 'k:2'], [], ['k:3']] }) as never);
    const cache = new CacheClient();

    await cache.delete('k:*', true);

    expect(scanStreamMock).toHaveBeenCalledWith({ match: 'k:*', count: 200 });
    expect(unlinkMock).toHaveBeenCalledTimes(2);
    expect(unlinkMock).toHaveBeenNthCalledWith(1, 'k:1', 'k:2');
    expect(unlinkMock).toHaveBeenNthCalledWith(2, 'k:3');
    expect(redisClient.keys).not.toHaveBeenCalled();
  });

  it('applies REDIS_KEY_PREFIX to SCAN MATCH and strips it before UNLINK', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mockedRedis = require('@root/redis-client') as { REDIS_KEY_PREFIX: string | undefined };
    const replaced = jest.replaceProperty(mockedRedis, 'REDIS_KEY_PREFIX', 'worker1:');
    try {
      scanStreamMock.mockReturnValue(batchesOf({ batches: [['worker1:k:1', 'worker1:k:2']] }) as never);
      const cache = new CacheClient();

      await cache.delete('k:*', true);

      expect(scanStreamMock).toHaveBeenCalledWith({ match: 'worker1:k:*', count: 200 });
      expect(unlinkMock).toHaveBeenCalledWith('k:1', 'k:2');
    } finally {
      replaced.restore();
    }
  });

  it('swallows stream and unlink errors without rejecting', async () => {
    scanStreamMock.mockReturnValue(failingStream() as never);
    unlinkMock.mockRejectedValueOnce(new Error('redis unlink failure'));
    const cache = new CacheClient();

    await expect(cache.delete('k:*', true)).resolves.toBeUndefined();
    await expect(cache.deleteBatch({ keys: ['k:1'] })).resolves.toBeUndefined();
  });

  it('deleteBatch unlinks in chunks and skips empty lists', async () => {
    const cache = new CacheClient();

    await cache.deleteBatch({ keys: [] });
    expect(unlinkMock).not.toHaveBeenCalled();

    const keys = Array.from({ length: 505 }, (_, i) => `key:${i}`);
    await cache.deleteBatch({ keys });

    expect(unlinkMock).toHaveBeenCalledTimes(2);
    expect(unlinkMock.mock.calls[0]).toHaveLength(500);
    expect(unlinkMock.mock.calls[1]).toHaveLength(5);
  });

  it('readBatch returns an empty map without calling mget when given no keys', async () => {
    const cache = new CacheClient();

    const result = await cache.readBatch([]);

    expect(result.size).toBe(0);
    expect(mgetMock).not.toHaveBeenCalled();
  });
});
