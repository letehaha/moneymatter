import { unsubscribeEndpointRaw } from '@/api/web-push';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearStoredEndpoint,
  getEndpointHash,
  getStoredEndpoint,
  removeThisDevice,
  setStoredEndpoint,
} from './web-push-device';

vi.mock('@/api/web-push', () => ({ unsubscribeEndpointRaw: vi.fn().mockResolvedValue(true) }));

const stubRegistration = ({ subscription }: { subscription: unknown }) => {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      getRegistration: vi
        .fn()
        .mockResolvedValue({ pushManager: { getSubscription: vi.fn().mockResolvedValue(subscription) } }),
    },
  });
};

describe('web-push-device', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(unsubscribeEndpointRaw).mockClear();
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
    vi.restoreAllMocks();
  });

  describe('stored endpoint', () => {
    it('is stored per user', () => {
      setStoredEndpoint({ userId: 1, endpoint: 'https://push.example/a' });
      setStoredEndpoint({ userId: 2, endpoint: 'https://push.example/b' });

      expect(getStoredEndpoint({ userId: 1 })).toBe('https://push.example/a');
      expect(getStoredEndpoint({ userId: 2 })).toBe('https://push.example/b');

      clearStoredEndpoint({ userId: 1 });

      expect(getStoredEndpoint({ userId: 1 })).toBeNull();
      expect(getStoredEndpoint({ userId: 2 })).toBe('https://push.example/b');
    });

    it('survives storage that throws', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw new Error('blocked');
      });

      expect(getStoredEndpoint({ userId: 1 })).toBeNull();
      expect(() => setStoredEndpoint({ userId: 1, endpoint: 'x' })).not.toThrow();
      expect(() => clearStoredEndpoint({ userId: 1 })).not.toThrow();
    });
  });

  describe('getEndpointHash', () => {
    // Fixture computed with the backend's definition: SHA-256 hex of the endpoint, first 16 characters.
    it('equals the backend endpointHash for the same input', async () => {
      expect(await getEndpointHash({ endpoint: 'https://web.push.apple.com/QGxyz-abc_DEF' })).toBe('30516879bc5c13c1');
    });
  });

  describe('removeThisDevice', () => {
    it('unsubscribes the browser, then removes the server row with the raw call and clears the stored endpoint', async () => {
      const calls: string[] = [];
      const unsubscribe = vi.fn(async () => {
        calls.push('browser');
        return true;
      });
      vi.mocked(unsubscribeEndpointRaw).mockImplementationOnce(async () => {
        calls.push('server');
        return true;
      });
      stubRegistration({ subscription: { endpoint: 'https://push.example/a', unsubscribe } });
      setStoredEndpoint({ userId: 1, endpoint: 'https://push.example/a' });

      await removeThisDevice({ userId: 1 });

      expect(calls).toEqual(['browser', 'server']);
      expect(unsubscribeEndpointRaw).toHaveBeenCalledWith(
        expect.objectContaining({ endpoint: 'https://push.example/a' }),
      );
      expect(getStoredEndpoint({ userId: 1 })).toBeNull();
    });

    it('still unsubscribes the browser and clears storage when the server call fails', async () => {
      const unsubscribe = vi.fn().mockResolvedValue(true);
      stubRegistration({ subscription: { endpoint: 'https://push.example/a', unsubscribe } });
      vi.mocked(unsubscribeEndpointRaw).mockRejectedValueOnce(new Error('offline'));
      setStoredEndpoint({ userId: 1, endpoint: 'https://push.example/a' });

      await expect(removeThisDevice({ userId: 1 })).resolves.toBeUndefined();

      expect(unsubscribe).toHaveBeenCalledOnce();
      expect(getStoredEndpoint({ userId: 1 })).toBeNull();
    });

    it('gives up on a browser unsubscribe that never settles and still calls the server', async () => {
      vi.useFakeTimers();
      try {
        const unsubscribe = vi.fn(() => new Promise<boolean>(() => {}));
        stubRegistration({ subscription: { endpoint: 'https://push.example/a', unsubscribe } });
        setStoredEndpoint({ userId: 1, endpoint: 'https://push.example/a' });
        let settled = false;

        const removal = removeThisDevice({ userId: 1 }).then(() => {
          settled = true;
        });
        await vi.advanceTimersByTimeAsync(1999);
        expect(settled).toBe(false);
        expect(unsubscribeEndpointRaw).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        await removal;

        expect(unsubscribe).toHaveBeenCalledOnce();
        expect(unsubscribeEndpointRaw).toHaveBeenCalledWith(
          expect.objectContaining({ endpoint: 'https://push.example/a' }),
        );
        expect(getStoredEndpoint({ userId: 1 })).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('does nothing but clear storage when the browser has no subscription', async () => {
      stubRegistration({ subscription: null });
      setStoredEndpoint({ userId: 1, endpoint: 'https://push.example/a' });

      await removeThisDevice({ userId: 1 });

      expect(unsubscribeEndpointRaw).not.toHaveBeenCalled();
      expect(getStoredEndpoint({ userId: 1 })).toBeNull();
    });

    it('works in a browser without service workers', async () => {
      await expect(removeThisDevice({ userId: 1 })).resolves.toBeUndefined();
    });
  });
});
