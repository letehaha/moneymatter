import { describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import type { RouteLocationNormalized } from 'vue-router';

import { ROUTES_NAMES } from './constants';
import { authPageGuard, baseCurrencyExists, billingPageGuard, redirectRouteGuard } from './guards';

const state = vi.hoisted(() => ({
  isSessionChecked: true,
  isLoggedIn: false,
  canSeeBilling: false,
  isBaseCurrencyExists: false,
}));

vi.mock('pinia', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  storeToRefs: (store: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(store).map(([key, value]) => [key, ref(value)])),
}));
vi.mock('@/stores', () => ({
  useAuthStore: () => ({
    isSessionChecked: state.isSessionChecked,
    isLoggedIn: state.isLoggedIn,
    validateSession: async () => {
      state.canSeeBilling = true;
    },
  }),
  useUserStore: () => ({ canSeeBilling: state.canSeeBilling }),
  useCurrenciesStore: () => ({ isBaseCurrencyExists: state.isBaseCurrencyExists }),
}));
vi.mock('@/api/mcp', () => ({ getOAuthAuthorizeUrl: () => '#authorize' }));

const run = ({ guard, query = {} }: { guard: typeof authPageGuard; query?: Record<string, string> }) => {
  const to = { fullPath: '/target', query } as unknown as RouteLocationNormalized;
  return guard.call(undefined, to as never, to as never, vi.fn());
};

describe('route guards', () => {
  it('redirects when access is missing', async () => {
    Object.assign(state, { isLoggedIn: false, canSeeBilling: false, isBaseCurrencyExists: false });
    expect(await run({ guard: redirectRouteGuard })).toEqual({ path: '/sign-in', query: { redirect: '/target' } });
    expect(await run({ guard: billingPageGuard })).toEqual({ name: ROUTES_NAMES.settings });
    expect(await run({ guard: baseCurrencyExists })).toBe('/welcome');
    expect(await run({ guard: authPageGuard })).toBe(true);
  });

  it('lets a signed-in user through, and away from the sign-in page', async () => {
    Object.assign(state, { isLoggedIn: true, canSeeBilling: true, isBaseCurrencyExists: true });
    expect(await run({ guard: redirectRouteGuard })).toBe(true);
    expect(await run({ guard: billingPageGuard })).toBe(true);
    expect(await run({ guard: baseCurrencyExists })).toBe(true);
    expect(await run({ guard: authPageGuard })).toBe('/dashboard');
    // The browser is already leaving for the authorize page, so the sign-in page must not render.
    expect(await run({ guard: authPageGuard, query: { response_type: 'code', client_id: 'claude' } })).toBe(false);
    expect(window.location.hash).toBe('#authorize');
  });

  it('waits for the session before deciding on billing', async () => {
    Object.assign(state, { isSessionChecked: false, canSeeBilling: false });
    expect(await run({ guard: billingPageGuard })).toBe(true);
  });
});
