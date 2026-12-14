import { REDIS_KEY_PREFIX, redisClient } from '@root/redis-client';

import { logger } from './logger';

interface CacheConfig {
  ttl?: number; // TTL in seconds, default 1 hour
  logPrefix?: string; // Prefix for log messages
  parseJson?: boolean; // Whether to parse JSON or return raw strings
}

export class CacheClient<T = unknown> {
  private readonly ttl: number;
  private readonly logPrefix: string;
  private readonly parseJson: boolean;

  constructor(config: CacheConfig = {}) {
    this.ttl = config.ttl ?? 3600;
    this.logPrefix = config.logPrefix ?? 'Cache';
    this.parseJson = config.parseJson ?? true;
  }

  async read(key: string): Promise<T | null> {
    try {
      const cached = await redisClient.get(key);
      if (cached !== null) {
        return this.parseJson ? JSON.parse(cached) : (cached as T);
      } else {
        return null;
      }
    } catch (error) {
      logger.error({ message: `${this.logPrefix} read error for key ${key}:`, error: error as Error });
      return null;
    }
  }

  async write(params: { key: string; value: T; ttl?: number }): Promise<void> {
    const ttl = params.ttl ?? this.ttl;

    try {
      const serializedValue = typeof params.value === 'string' ? params.value : JSON.stringify(params.value);
      await redisClient.setex(params.key, ttl, serializedValue);
    } catch (error) {
      logger.error({ message: `${this.logPrefix} write error for key ${params.key}:`, error: error as Error });
    }
  }

  async delete(keyOrPattern: string, isPattern = false): Promise<void> {
    try {
      if (isPattern) {
        // ioredis applies `keyPrefix` to key arguments but not to SCAN MATCH, so the pattern
        // carries the prefix itself; otherwise a prefixed client matches nothing.
        const prefix = REDIS_KEY_PREFIX;
        const stream = redisClient.scanStream({
          match: `${prefix ?? ''}${keyOrPattern}`,
          count: 200,
        });
        for await (const batch of stream as AsyncIterable<string[]>) {
          if (batch.length === 0) continue;
          // Strip keyPrefix from keys returned by SCAN to avoid double-prefixing on UNLINK.
          const strippedKeys = prefix ? batch.map((k) => k.slice(prefix.length)) : batch;
          await this.deleteBatch({ keys: strippedKeys });
        }
      } else {
        await redisClient.unlink(keyOrPattern);
      }
    } catch (error) {
      logger.error({ message: `${this.logPrefix} delete error for ${keyOrPattern}:`, error: error as Error });
    }
  }

  async deleteBatch({ keys }: { keys: string[] }): Promise<void> {
    if (keys.length === 0) return;

    const UNLINK_CHUNK_SIZE = 500;
    try {
      for (let i = 0; i < keys.length; i += UNLINK_CHUNK_SIZE) {
        await redisClient.unlink(...keys.slice(i, i + UNLINK_CHUNK_SIZE));
      }
    } catch (error) {
      logger.error({ message: `${this.logPrefix} batch delete error:`, error: error as Error });
    }
  }

  async readBatch(keys: string[]): Promise<Map<string, T | null>> {
    const results = new Map<string, T | null>();
    if (keys.length === 0) return results;

    try {
      const cachedResults = await redisClient.mget(...keys);

      keys.forEach((key, index) => {
        const cached = cachedResults[index];
        if (cached !== null && cached !== undefined) {
          const parsedValue = this.parseJson ? JSON.parse(cached) : (cached as T);
          results.set(key, parsedValue);
        } else {
          results.set(key, null);
        }
      });
    } catch (error) {
      console.warn(`${this.logPrefix} batch read error:`, error);
      keys.forEach((key) => results.set(key, null));
    }

    return results;
  }
}
