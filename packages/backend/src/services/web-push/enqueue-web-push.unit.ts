import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockAdd = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const mockGetConfig = jest.fn<() => unknown>();
const mockWarn = jest.fn();

jest.mock('./push-queue', () => ({
  webPushQueue: { add: mockAdd },
  webPushQueueName: 'web-push-test',
}));
jest.mock('./config', () => ({ getWebPushConfig: mockGetConfig }));
jest.mock('@js/utils/logger', () => ({ logger: { warn: mockWarn, info: jest.fn(), error: jest.fn() } }));

import { enqueueWebPush } from './enqueue-web-push';

const NOTIFICATION_ID = '7c0e1c1e-3d5a-4b7e-9a51-0f6a3c2b9d10';

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

describe('enqueueWebPush', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockAdd.mockReset().mockResolvedValue(undefined);
    mockWarn.mockReset();
    mockGetConfig.mockReset().mockReturnValue({ keyId: 'k' });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('enqueues nothing without a VAPID config', async () => {
    mockGetConfig.mockReturnValue(null);

    await enqueueWebPush({ notificationId: NOTIFICATION_ID });

    expect(mockAdd).not.toHaveBeenCalled();
  });

  it('adds one fan-out job keyed by the notification', async () => {
    await enqueueWebPush({ notificationId: NOTIFICATION_ID });

    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(mockAdd.mock.calls[0]![1]).toMatchObject({ notificationId: NOTIFICATION_ID });
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it('logs one warning without the payload when the queue never answers', async () => {
    mockAdd.mockReturnValue(new Promise(() => {}));

    const done = enqueueWebPush({ notificationId: NOTIFICATION_ID });
    await flush();
    expect(mockWarn).not.toHaveBeenCalled();

    jest.advanceTimersByTime(2000);
    await done;

    expect(mockWarn).toHaveBeenCalledTimes(1);
    expect(String(mockWarn.mock.calls[0]![0])).toContain('[Web Push] enqueue failed or timed out');
    expect(String(mockWarn.mock.calls[0]![0])).not.toContain(NOTIFICATION_ID);
  });

  it('logs and swallows a rejected add', async () => {
    mockAdd.mockRejectedValue(new Error('Connection is closed.'));

    await enqueueWebPush({ notificationId: NOTIFICATION_ID });

    expect(mockWarn).toHaveBeenCalledTimes(1);
    expect(String(mockWarn.mock.calls[0]![0])).toContain('[Web Push] enqueue failed or timed out');
  });

  it('does not leak an unhandled rejection when a timed-out add rejects later', async () => {
    let rejectAdd!: (error: Error) => void;
    mockAdd.mockReturnValue(new Promise((_, reject) => (rejectAdd = reject)));
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);

    const done = enqueueWebPush({ notificationId: NOTIFICATION_ID });
    jest.advanceTimersByTime(2000);
    await done;
    rejectAdd(new Error('late'));
    await flush();

    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
