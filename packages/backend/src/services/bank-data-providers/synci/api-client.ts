import { t } from '@i18n/index';
import { BadGateway, BadRequestError, ForbiddenError, NotFoundError, ServiceUnavailableError } from '@js/errors';
import { logger } from '@js/utils/logger';
import axios, { AxiosInstance } from 'axios';

import type { SynciApiAccount, SynciApiConnection, SynciApiTransaction, SynciPage } from './types';

const PAGE_SIZE = 100;

const NETWORK_ERROR_CODES = new Set([
  'ECONNABORTED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ERR_NETWORK',
  'ECONNREFUSED',
]);

/** Synci Data API (https://api.synci.io/api/v1). */
export class SynciApiClient {
  private readonly baseURL = 'https://api.synci.io/api/v1';
  private client: AxiosInstance;

  constructor(token: string) {
    this.client = axios.create({
      baseURL: this.baseURL,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      timeout: 30000,
    });
  }

  /** False only for a rejected token; outages propagate so callers can tell them apart. */
  async testConnection(): Promise<boolean> {
    try {
      await this.request({ method: 'testConnection', run: () => this.client.get('/user') });
      return true;
    } catch (error) {
      if (error instanceof ForbiddenError) return false;
      throw error;
    }
  }

  getAccounts(): Promise<SynciApiAccount[]> {
    return this.getAllPages({ method: 'getAccounts', path: '/finance/accounts' });
  }

  getConnections(): Promise<SynciApiConnection[]> {
    return this.getAllPages({ method: 'getConnections', path: '/finance/connections' });
  }

  async getAccount({ accountId }: { accountId: string }): Promise<SynciApiAccount> {
    try {
      const response = await this.request({
        method: 'getAccount',
        run: () => this.client.get<{ data: SynciApiAccount }>(`/finance/accounts/${encodeURIComponent(accountId)}`),
      });
      return response.data.data;
    } catch (error) {
      if (error instanceof NotFoundError) {
        throw new NotFoundError({ message: t({ key: 'bankDataProviders.synci.accountNotFound' }) });
      }
      throw error;
    }
  }

  /** `bookedAfter` is an inclusive `YYYY-MM-DD` lower bound on `booking_date`. */
  getTransactions({
    accountId,
    bookedAfter,
  }: {
    accountId: string;
    bookedAfter?: string;
  }): Promise<SynciApiTransaction[]> {
    return this.getAllPages<SynciApiTransaction>({
      method: 'getTransactions',
      path: '/finance/transactions',
      params: {
        'filter[financial_account_id]': accountId,
        ...(bookedAfter && { 'filter[booking_date_after]': bookedAfter }),
        // `id` breaks booking-date ties so page boundaries never skip or repeat rows.
        sort: '-booking_date,-id',
      },
    });
  }

  private async getAllPages<T>({
    method,
    path,
    params = {},
  }: {
    method: string;
    path: string;
    params?: Record<string, string>;
  }): Promise<T[]> {
    const all: T[] = [];
    let page = 1;
    let lastPage = 1;
    do {
      const response = await this.request({
        method,
        run: () =>
          this.client.get<SynciPage<T>>(path, {
            params: { ...params, 'page[size]': PAGE_SIZE, 'page[number]': page },
          }),
      });
      const { data, meta } = response.data;
      all.push(...data);
      if (!meta && data.length === PAGE_SIZE) {
        logger.warn(
          `[SynciApiClient] ${method}: a full page came back without paging meta, later pages are not fetched`,
        );
      }
      lastPage = meta?.last_page ?? page;
      page += 1;
    } while (page <= lastPage);
    return all;
  }

  private async request<R>({ method, run }: { method: string; run: () => Promise<R> }): Promise<R> {
    try {
      return await run();
    } catch (error) {
      this.handleApiError({ error, method });
    }
  }

  /**
   * Never surfaces the upstream body or the raw AxiosError: its config carries the bearer token,
   * and a rethrown error reaches the sync error log.
   */
  private handleApiError({ error, method }: { error: unknown; method: string }): never {
    if (!axios.isAxiosError(error)) throw error;

    const status = error.response?.status;
    if (status) {
      const upstream = (error.response?.data as { message?: unknown } | undefined)?.message;
      logger.warn(`[SynciApiClient] ${method} failed with HTTP ${status}`, {
        httpMethod: error.config?.method?.toUpperCase(),
        path: error.config?.url?.split('?')[0],
        ...(typeof upstream === 'string' && { upstreamMessage: upstream.slice(0, 200) }),
      });
    } else {
      logger.info(`[SynciApiClient] ${method} failed: no response, code=${error.code ?? 'none'}`);
    }

    const apiError = () =>
      t({
        key: 'bankDataProviders.apiError',
        variables: { provider: 'Synci', message: status ? `HTTP ${status}` : (error.code ?? 'network error') },
      });

    if (status === 401 || status === 403) {
      throw new ForbiddenError({ message: t({ key: 'bankDataProviders.synci.invalidToken' }) });
    }
    if (status === 429) {
      throw new ServiceUnavailableError({ message: t({ key: 'bankDataProviders.synci.rateLimited' }) });
    }
    if (!status) {
      if (error.code && NETWORK_ERROR_CODES.has(error.code)) {
        throw new ServiceUnavailableError({ message: apiError() });
      }
      throw new BadGateway({ message: apiError() });
    }
    if (status >= 500) {
      throw new ServiceUnavailableError({ message: apiError() });
    }
    if (status === 404) {
      throw new NotFoundError({ message: apiError() });
    }
    throw new BadRequestError({ message: apiError() });
  }
}
