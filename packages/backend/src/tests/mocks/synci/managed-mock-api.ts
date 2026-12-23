import { HttpResponse, http } from 'msw';

import { VALID_SYNCI_TOKEN } from './mock-api';

export const SYNCI_MANAGED_BASE_URL = 'https://api.synci.io/managed/v1';

/** Tests must never reach the real managed API: a call without `useSynciManagedMock` answers 500. */
export const synciManagedHandlers = [
  http.all(`${SYNCI_MANAGED_BASE_URL}/*`, () =>
    HttpResponse.json({ error: 'managed_api_not_mocked' }, { status: 500 }),
  ),
];

interface MockManagedUser {
  user_id: string;
  external_user_id: string;
  email: string;
  connection_limit: number;
}

export const SYNCI_MANAGED_TEST_CONFIG = { clientId: 'test-client', clientSecret: 'test-secret' };
const BASIC_AUTH = `Basic ${Buffer.from(Object.values(SYNCI_MANAGED_TEST_CONFIG).join(':')).toString('base64')}`;
const isAuthed = (request: Request) => request.headers.get('authorization') === BASIC_AUTH;
const unauthorized = () => HttpResponse.json({ message: 'Unauthenticated.' }, { status: 401 });
const missing = () => HttpResponse.json({ message: 'Not found' }, { status: 404 });

/** Stateful stand-in for the Synci managed API. Its tokens open the shared Data API mock. */
export const useSynciManagedMock = () => {
  const state = {
    users: [] as MockManagedUser[],
    portalSessions: [] as { user_id: string; return_url: string; locale: string; connection_limit: number }[],
    /** Synci user id of every token minted. */
    tokensMinted: [] as string[],
  };
  const withUser =
    (respond: (args: { user: MockManagedUser; request: Request }) => Promise<Response> | Response) =>
    async ({
      params,
      request,
    }: {
      params: Record<string, string | readonly string[] | undefined>;
      request: Request;
    }) => {
      if (!isAuthed(request)) return unauthorized();
      const user = state.users.find((u) => u.user_id === params.userId);
      return user ? respond({ user, request }) : missing();
    };

  global.mswMockServer.use(
    http.get(`${SYNCI_MANAGED_BASE_URL}/users`, ({ request }) => {
      if (!isAuthed(request)) return unauthorized();
      const externalId = new URL(request.url).searchParams.get('external_user_id');
      return HttpResponse.json({ data: state.users.filter((u) => u.external_user_id === externalId) });
    }),
    http.post(`${SYNCI_MANAGED_BASE_URL}/users`, async ({ request }) => {
      if (!isAuthed(request)) return unauthorized();
      const body = (await request.json()) as Omit<MockManagedUser, 'user_id'>;
      if (state.users.some((u) => u.email === body.email)) {
        return HttpResponse.json({ error: 'email_already_registered' }, { status: 409 });
      }
      const user = { ...body, user_id: `managed-${state.users.length + 1}-${Date.now()}` };
      state.users.push(user);
      return HttpResponse.json({ ...user, access_token: VALID_SYNCI_TOKEN }, { status: 201 });
    }),
    http.patch(
      `${SYNCI_MANAGED_BASE_URL}/users/:userId`,
      withUser(async ({ user, request }) => {
        Object.assign(user, await request.json());
        return HttpResponse.json({ data: user });
      }),
    ),
    http.delete(
      `${SYNCI_MANAGED_BASE_URL}/users/:userId`,
      withUser(({ user }) => {
        state.users.splice(state.users.indexOf(user), 1);
        return new Response(null, { status: 204 });
      }),
    ),
    http.post(
      `${SYNCI_MANAGED_BASE_URL}/users/:userId/tokens`,
      withUser(({ user }) => {
        state.tokensMinted.push(user.user_id);
        return HttpResponse.json({ access_token: VALID_SYNCI_TOKEN, expires_in: 3600 });
      }),
    ),
    http.post(
      `${SYNCI_MANAGED_BASE_URL}/users/:userId/portal-sessions`,
      withUser(async ({ user, request }) => {
        const body = (await request.json()) as { return_url: string; locale: string };
        state.portalSessions.push({ ...body, user_id: user.user_id, connection_limit: user.connection_limit });
        return HttpResponse.json({
          data: { url: `https://app.synci.io/portal/session?token=${state.portalSessions.length}` },
        });
      }),
    ),
  );

  return state;
};
