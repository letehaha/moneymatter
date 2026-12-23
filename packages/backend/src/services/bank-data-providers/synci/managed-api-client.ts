import { t } from '@i18n/index';
import { ServiceUnavailableError } from '@js/errors';
import { logger } from '@js/utils/logger';
import axios, { type AxiosInstance } from 'axios';

const BASE_URL = 'https://api.synci.io/managed/v1';

interface SynciManagedConfig {
  clientId: string;
  clientSecret: string;
}

/** Credentials of our Synci app; null turns managed bank sync off. */
export const getSynciManagedConfig = (): SynciManagedConfig | null => {
  const clientId = process.env.SYNCI_MANAGED_CLIENT_ID?.trim();
  const clientSecret = process.env.SYNCI_MANAGED_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
};

interface ManagedUser {
  user_id: string;
  external_user_id: string | null;
  email: string;
}

/** An answer callers handle themselves: the user is gone (404) or already registered (409). */
export class SynciManagedApiError extends Error {
  readonly status: 404 | 409;
  readonly code: string | null;

  constructor({ status, code }: { status: 404 | 409; code: string | null }) {
    super(`Synci managed API answered ${status} ${code ?? ''}`.trim());
    this.name = 'SynciManagedApiError';
    this.status = status;
    this.code = code;
  }
}

export const isManagedUserMissing = (error: unknown): boolean =>
  error instanceof SynciManagedApiError && error.status === 404;

const unavailable = () =>
  new ServiceUnavailableError({ message: t({ key: 'bankDataProviders.synci.managedUnavailable' }) });

/** Synci managed users API: registers our users at Synci and mints their tokens and portal links. */
export class SynciManagedApiClient {
  private readonly client: AxiosInstance;

  constructor({ config }: { config: SynciManagedConfig }) {
    this.client = axios.create({
      baseURL: BASE_URL,
      auth: { username: config.clientId, password: config.clientSecret },
      headers: { Accept: 'application/json' },
      timeout: 30000,
    });
  }

  async findUser({ externalUserId }: { externalUserId: string }): Promise<ManagedUser | null> {
    const { data } = await this.request({
      method: 'findUser',
      run: () => this.client.get<{ data: ManagedUser[] }>('/users', { params: { external_user_id: externalUserId } }),
    });
    return data.data.find((user) => user.external_user_id === externalUserId) ?? null;
  }

  async createUser({ externalUserId, email }: { externalUserId: string; email: string }): Promise<string> {
    const { data } = await this.request({
      method: 'createUser',
      // No banks until a portal link sets the limit the plan allows.
      run: () =>
        this.client.post<ManagedUser>('/users', { external_user_id: externalUserId, email, connection_limit: 0 }),
    });
    return data.user_id;
  }

  async setBankLimit({ managedUserId, limit }: { managedUserId: string; limit: number }): Promise<void> {
    await this.request({
      method: 'setBankLimit',
      run: () => this.client.patch(this.userPath({ managedUserId }), { connection_limit: limit }),
    });
  }

  /** Cascades to the user's bank connections and the data Synci holds for them. */
  async deleteUser({ managedUserId }: { managedUserId: string }): Promise<void> {
    await this.request({ method: 'deleteUser', run: () => this.client.delete(this.userPath({ managedUserId })) });
  }

  async createToken({ managedUserId }: { managedUserId: string }): Promise<string> {
    const { data } = await this.request({
      method: 'createToken',
      run: () => this.client.post<{ access_token: string }>(`${this.userPath({ managedUserId })}/tokens`, {}),
    });
    return data.access_token;
  }

  /** Single-use link, valid for 10 minutes. */
  async createPortalUrl({
    managedUserId,
    returnUrl,
    locale,
  }: {
    managedUserId: string;
    returnUrl: string;
    locale: string;
  }): Promise<string> {
    const { data } = await this.request({
      method: 'createPortalUrl',
      run: () =>
        this.client.post<{ data: { url: string } }>(`${this.userPath({ managedUserId })}/portal-sessions`, {
          return_url: returnUrl,
          locale,
        }),
    });
    return data.data.url;
  }

  private userPath({ managedUserId }: { managedUserId: string }): string {
    return `/users/${encodeURIComponent(managedUserId)}`;
  }

  /** Never rethrows the AxiosError: its config carries the client secret. */
  private async request<R>({ method, run }: { method: string; run: () => Promise<R> }): Promise<R> {
    try {
      return await run();
    } catch (error) {
      if (!axios.isAxiosError(error)) throw error;
      const status = error.response?.status;
      const upstream = error.response?.data as { error?: unknown; message?: unknown } | undefined;
      const code = typeof upstream?.error === 'string' ? upstream.error : null;
      if (status === 404 || status === 409) throw new SynciManagedApiError({ status, code });

      const context = {
        method,
        path: error.config?.url,
        status: status ?? null,
        code: code ?? error.code ?? null,
        ...(typeof upstream?.message === 'string' && { upstreamMessage: upstream.message.slice(0, 200) }),
      };
      if (status && status < 500 && status !== 429) {
        // Our app is misconfigured, suspended or out of its Synci plan, so managed sync is down for everyone.
        logger.error({ message: '[Synci Managed] Request rejected', error: new Error(`HTTP ${status}`) }, context);
      } else {
        logger.warn('[Synci Managed] Request failed', context);
      }
      throw unavailable();
    }
  }
}

export const requireSynciManagedClient = (): SynciManagedApiClient => {
  const config = getSynciManagedConfig();
  if (!config) throw unavailable();
  return new SynciManagedApiClient({ config });
};
