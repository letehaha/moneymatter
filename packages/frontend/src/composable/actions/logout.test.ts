import { describe, expect, it, vi } from 'vitest';

import { useLogout } from './logout';

const mocks = vi.hoisted(() => ({ logout: vi.fn(), replace: vi.fn() }));

vi.mock('@/stores', () => ({ useAuthStore: () => ({ logout: mocks.logout }) }));
vi.mock('vue-router', () => ({ useRouter: () => ({ replace: mocks.replace }) }));
vi.mock('@/routes', () => ({ ROUTES_NAMES: { signIn: 'sign-in' } }));

describe('useLogout', () => {
  it('removes this device from push on sign-out, and navigates only once logout has finished', async () => {
    let finishLogout!: () => void;
    mocks.logout.mockReturnValue(new Promise<void>((resolve) => (finishLogout = resolve)));

    const signingOut = useLogout()();
    await Promise.resolve();

    expect(mocks.logout).toHaveBeenCalledExactlyOnceWith({ disablePush: true });
    expect(mocks.replace).not.toHaveBeenCalled();

    finishLogout();
    await signingOut;

    expect(mocks.replace).toHaveBeenCalledWith({ name: 'sign-in' });
  });
});
