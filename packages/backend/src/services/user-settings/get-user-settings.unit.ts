import { AI_PROVIDER } from '@bt/shared/types';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { namespace } from '@models/connection';
import { redisClient } from '@root/redis-client';

jest.mock('@models/user-settings.model', () => {
  const { z } = jest.requireActual('zod') as typeof import('zod');
  return {
    __esModule: true,
    ZodSettingsSchema: z.object({ includeCreditLimitInStats: z.boolean(), timezone: z.string().optional() }),
    default: { findOne: jest.fn() },
  };
});

/* eslint-disable import/first */
import UserSettings from '@models/user-settings.model';

import { getStoredUserSettings, getUserSettings } from './get-user-settings';
/* eslint-enable import/first */

describe('getUserSettings caching', () => {
  const findOneMock = jest.mocked(UserSettings.findOne);
  const getMock = jest.mocked(redisClient.get);
  const setexMock = jest.mocked(redisClient.setex);

  beforeEach(() => {
    jest.clearAllMocks();
    getMock.mockResolvedValue(null);
  });

  it('redacts keyEncrypted before persisting settings to Redis', async () => {
    findOneMock.mockResolvedValue({
      settings: {
        locale: 'uk',
        ai: {
          connections: [
            {
              id: 'conn-1',
              provider: AI_PROVIDER.openai,
              name: 'OpenAI',
              model: 'gpt-4o',
              keyEncrypted: 'secret-ciphertext',
              createdAt: '2026-01-01T00:00:00.000Z',
              status: 'valid',
              lastValidatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        },
      },
    } as never);

    const result = await getStoredUserSettings({ userId: 10 });

    expect(result?.ai?.connections?.[0]).not.toHaveProperty('keyEncrypted');
    const serialized = setexMock.mock.calls[0]?.[2] as string;
    expect(serialized).not.toContain('secret-ciphertext');
    expect(serialized).not.toContain('keyEncrypted');
  });

  it('serves cache hits without querying UserSettings and merges schema defaults', async () => {
    getMock.mockResolvedValueOnce(JSON.stringify({ value: { timezone: 'Europe/Kyiv' } }));

    const settings = await getUserSettings({ userId: 10 });

    expect(findOneMock).not.toHaveBeenCalled();
    expect(settings).toMatchObject({ includeCreditLimitInStats: false, timezone: 'Europe/Kyiv' });
  });

  it('bypasses Redis inside an active CLS transaction', async () => {
    findOneMock.mockResolvedValue({ settings: { locale: 'uk' } } as never);
    getMock.mockResolvedValue(JSON.stringify({ value: { locale: 'en' } }));

    await namespace.runPromise(async () => {
      namespace.set('transaction', { finished: undefined, afterCommit: jest.fn() });
      const result = await getStoredUserSettings({ userId: 10 });
      expect(result).toEqual({ locale: 'uk' });
    });

    expect(getMock).not.toHaveBeenCalled();
    expect(setexMock).not.toHaveBeenCalled();
  });
});
