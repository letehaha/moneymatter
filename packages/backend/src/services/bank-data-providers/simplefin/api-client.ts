import { assertSafeOutboundUrl } from '@common/utils/url-guard';
import { t } from '@i18n/index';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  TooManyRequests,
  ValidationError,
} from '@js/errors';
import { logger } from '@js/utils/logger';
import axios, { AxiosInstance } from 'axios';

import { SimplefinAccountSet, SimplefinGetAccountsParams } from './types';

// The bridge answers a full /accounts call only after polling every institution, which can exceed 30s.
// Bounds the whole getAccounts call, not-ready retries included.
const ACCOUNTS_REQUEST_TIMEOUT_MS = 300_000;
const CLAIM_REQUEST_TIMEOUT_MS = 30_000;

/** Protocol version we request — v2 gives structured `errlist` + `connections`. */
const SIMPLEFIN_PROTOCOL_VERSION = 2;

/** Convert a JS Date to the UNIX epoch SECONDS that SimpleFIN expects. */
const toEpochSeconds = (date: Date): number => Math.floor(date.getTime() / 1000);

const MAX_NOT_READY_RETRIES = 6;

/**
 * The bridge answers 307 when a slow /accounts call is not ready yet. Only a same-origin 307 counts,
 * as the Access URL is user-supplied (SSRF); the original URL is re-requested so its query survives.
 */
const isNotReadyRedirect = ({ error, baseURL }: { error: unknown; baseURL: string }): boolean => {
  if (!axios.isAxiosError(error) || error.response?.status !== 307) return false;

  const location = error.response.headers.location;
  return typeof location === 'string' && URL.parse(location, baseURL)?.origin === new URL(baseURL).origin;
};

/**
 * SimpleFIN Bridge API client.
 *
 * Handles HTTP communication with a SimpleFIN server. The Access URL carries
 * HTTP Basic credentials inline (`https://<user>:<pass>@host/path`); we strip
 * them into an axios `auth` config so they never appear in a logged URL.
 *
 * Protocol reference: https://www.simplefin.org/protocol.html
 */
export class SimplefinApiClient {
  private client: AxiosInstance;
  private baseURL: string;

  constructor(accessUrl: string) {
    let parsed: URL;
    try {
      parsed = new URL(accessUrl);
    } catch {
      throw new ValidationError({ message: t({ key: 'bankDataProviders.simplefin.invalidAccessUrl' }) });
    }

    const username = decodeURIComponent(parsed.username);
    const password = decodeURIComponent(parsed.password);

    // Rebuild the base URL without the embedded credentials.
    parsed.username = '';
    parsed.password = '';
    this.baseURL = parsed.toString().replace(/\/+$/, '');

    this.client = axios.create({
      baseURL: this.baseURL,
      auth: { username, password },
      timeout: ACCOUNTS_REQUEST_TIMEOUT_MS,
      maxRedirects: 0,
    });
  }

  /**
   * Exchange a one-time setup token for a long-lived Access URL.
   *
   * The token is a base64-encoded claim URL; POSTing to it returns the Access
   * URL as a plain-text body. The token is single-use — a second claim fails.
   */
  static async claimAccessUrl(setupToken: string): Promise<string> {
    let claimUrl: string;
    try {
      claimUrl = Buffer.from(setupToken, 'base64').toString('utf-8').trim();
    } catch {
      throw new ValidationError({ message: t({ key: 'bankDataProviders.simplefin.invalidSetupToken' }) });
    }

    if (!/^https?:\/\//i.test(claimUrl)) {
      throw new ValidationError({ message: t({ key: 'bankDataProviders.simplefin.invalidSetupToken' }) });
    }

    await assertSafeOutboundUrl({ url: claimUrl });

    try {
      // SimpleFIN requires an empty body with explicit zero Content-Length.
      const response = await axios.post(claimUrl, null, {
        headers: { 'Content-Length': 0 },
        timeout: CLAIM_REQUEST_TIMEOUT_MS,
        responseType: 'text',
        maxRedirects: 0,
      });
      const accessUrl = String(response.data).trim();

      if (!/^https?:\/\//i.test(accessUrl)) {
        throw new ValidationError({ message: t({ key: 'bankDataProviders.simplefin.claimFailed' }) });
      }

      return accessUrl;
    } catch (error) {
      if (error instanceof ValidationError) throw error;
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        logger.info(`[SimplefinApiClient] claimAccessUrl failed: status=${status}`);
        // 403 is the protocol's signal that the token is nonexistent or already
        // claimed — the genuine "bad token" case.
        if (status === 403) {
          throw new ForbiddenError({ message: t({ key: 'bankDataProviders.simplefin.invalidSetupToken' }) });
        }
        // 429: the bridge is rate-limiting the claim. The token is likely fine —
        // don't tell the user it's invalid (it's single-use, they'd waste it).
        if (status === 429) {
          throw new TooManyRequests({ message: t({ key: 'bankDataProviders.simplefin.rateLimited' }) });
        }
        // Other 4xx (e.g. malformed request) — a client problem, but not an
        // "invalid token". 5xx / network errors fall through and propagate.
        if (status && status >= 400 && status < 500) {
          throw new BadRequestError({
            message: t({
              key: 'bankDataProviders.apiError',
              variables: { provider: 'SimpleFIN', message: error.message },
            }),
          });
        }
      }
      throw error;
    }
  }

  /**
   * Returns false only for a gen.auth errlist entry, the one code meaning our Access URL is rejected.
   * con.auth is scoped to one institution and leaves the credentials valid.
   * Other failures propagate so 5xx and network errors stay distinguishable from bad credentials.
   */
  async testConnection(): Promise<boolean> {
    const accountSet = await this.getAccounts({ balancesOnly: true });
    return !(accountSet.errlist ?? []).some((entry) => entry.code === 'gen.auth');
  }

  /**
   * GET /accounts — account info and (optionally) transactions for a window.
   */
  async getAccounts(params: SimplefinGetAccountsParams = {}): Promise<SimplefinAccountSet> {
    // `version=2` is required by the bridge for the structured-error / connection
    // response shape; without it the server may fall back to the v1 schema.
    const query: Record<string, string | number> = { version: SIMPLEFIN_PROTOCOL_VERSION };

    if (params.startDate) query['start-date'] = toEpochSeconds(params.startDate);
    if (params.endDate) query['end-date'] = toEpochSeconds(params.endDate);
    if (params.accountId) query['account'] = params.accountId;
    if (params.balancesOnly) query['balances-only'] = 1;

    const deadline = Date.now() + ACCOUNTS_REQUEST_TIMEOUT_MS;

    for (let attempt = 1; ; attempt++) {
      // Checked on every attempt: a retry minutes later could resolve to a rebound address.
      await assertSafeOutboundUrl({ url: this.baseURL });

      try {
        const response = await this.client.get<SimplefinAccountSet>('/accounts', {
          params: query,
          timeout: Math.max(deadline - Date.now(), 1_000),
        });
        return response.data;
      } catch (error) {
        const canRetry = attempt <= MAX_NOT_READY_RETRIES && Date.now() < deadline;
        if (!canRetry || !isNotReadyRedirect({ error, baseURL: this.baseURL })) {
          this.handleApiError(error, 'getAccounts');
        }
        logger.info(`[SimplefinApiClient] getAccounts not ready (attempt ${attempt}), retrying`);
      }
    }
  }

  /**
   * Map raw axios errors to typed application errors. Does not log here so
   * callers handling errors gracefully don't generate duplicate Sentry events.
   */
  private handleApiError(error: unknown, method: string): never {
    if (axios.isAxiosError(error)) {
      const status = error.response?.status;

      logger.info(`[SimplefinApiClient] ${method} failed: status=${status} code=${error.code}`);

      // The Access URL host is user-supplied, so the client message stays fixed:
      // axios text would reveal which internal hosts resolve or refuse connections.
      // A 307 here is a bridge that stayed not ready, or one redirecting off its origin.
      if (!status || status === 307 || status >= 500) {
        throw new ServiceUnavailableError({ message: t({ key: 'bankDataProviders.simplefinUnreachable' }) });
      }

      if (status === 401 || status === 403) {
        throw new ForbiddenError({ message: t({ key: 'bankDataProviders.simplefin.invalidAccessUrl' }) });
      } else if (status === 429) {
        // Rate-limited (the bridge disables tokens for excessive requests).
        // Distinct from auth so the connection is NOT deactivated for a
        // transient throttle — see SimplefinProvider.isAuthError.
        throw new TooManyRequests({ message: t({ key: 'bankDataProviders.simplefin.rateLimited' }) });
      } else if (status === 404) {
        throw new NotFoundError({ message: t({ key: 'bankDataProviders.simplefin.accountNotFound' }) });
      } else {
        throw new BadRequestError({
          message: t({
            key: 'bankDataProviders.apiError',
            variables: { provider: 'SimpleFIN', message: error.message },
          }),
        });
      }
    }

    throw error;
  }
}
