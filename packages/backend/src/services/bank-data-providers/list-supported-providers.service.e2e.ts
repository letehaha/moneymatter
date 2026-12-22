import { BANK_PROVIDER_TYPE } from '@bt/shared/types';
import { t } from '@i18n/index';
import { afterEach, describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import { FRONTEND_BASE_URL } from '@root/config';
import * as helpers from '@tests/helpers';
import { VALID_MONOBANK_TOKEN } from '@tests/mocks/monobank/mock-api';

const listProviderTypes = async () => {
  const { providers } = await helpers.bankDataProviders.getSupportedBankProviders({ raw: true });
  return providers.map((p) => p.type);
};

const connectEnableBanking = () =>
  helpers.bankDataProviders.connectProvider({
    providerType: BANK_PROVIDER_TYPE.ENABLE_BANKING,
    credentials: helpers.enablebanking.mockCredentials(),
  });

const connectMonobank = () =>
  helpers.bankDataProviders.connectProvider({
    providerType: BANK_PROVIDER_TYPE.MONOBANK,
    credentials: { apiToken: VALID_MONOBANK_TOKEN },
  });

describe('Bank Data Providers controller', () => {
  describe('GET /api/bank-data-providers', () => {
    it('should return list of available providers for authenticated user', async () => {
      const { providers } = await helpers.makeRequest({
        method: 'get',
        url: '/bank-data-providers',
        raw: true,
      });

      expect(Array.isArray(providers)).toBe(true);
      expect(providers.length).toBeGreaterThan(0);

      // Verify provider structure
      const provider = providers[0];
      expect(provider).toHaveProperty('type');
      expect(provider).toHaveProperty('name');
      expect(provider).toHaveProperty('description');
      expect(provider).toHaveProperty('features');
    });

    it('should include MONOBANK provider in the list', async () => {
      const { providers } = await helpers.makeRequest({
        method: 'get',
        url: '/bank-data-providers',
        raw: true,
      });

      const monobankProvider = providers.find((p) => p.type === BANK_PROVIDER_TYPE.MONOBANK);

      expect(monobankProvider).toBeDefined();
      expect(monobankProvider.name).toBe('Monobank');
    });

    it('should expose the configured Enable Banking redirect URL so the UI can show what to register', async () => {
      const previous = process.env.ENABLE_BANKING_REDIRECT_URL;
      process.env.ENABLE_BANKING_REDIRECT_URL = 'https://budget.example.test/bank-callback';

      try {
        const { providers } = await helpers.withSelfHost(() =>
          helpers.bankDataProviders.getSupportedBankProviders({ raw: true }),
        );
        const provider = providers.find((p) => p.type === BANK_PROVIDER_TYPE.ENABLE_BANKING);

        expect(provider).toBeDefined();
        expect(provider!.redirectUrl).toBe('https://budget.example.test/bank-callback');
      } finally {
        if (previous === undefined) delete process.env.ENABLE_BANKING_REDIRECT_URL;
        else process.env.ENABLE_BANKING_REDIRECT_URL = previous;
      }
    });

    it('falls back to the frontend origin callback when no Enable Banking redirect URL is configured', async () => {
      const previous = process.env.ENABLE_BANKING_REDIRECT_URL;
      delete process.env.ENABLE_BANKING_REDIRECT_URL;

      try {
        const { providers } = await helpers.withSelfHost(() =>
          helpers.bankDataProviders.getSupportedBankProviders({ raw: true }),
        );
        const provider = providers.find((p) => p.type === BANK_PROVIDER_TYPE.ENABLE_BANKING);

        expect(provider!.redirectUrl).toBe(`${FRONTEND_BASE_URL}/bank-callback`);
      } finally {
        if (previous === undefined) delete process.env.ENABLE_BANKING_REDIRECT_URL;
        else process.env.ENABLE_BANKING_REDIRECT_URL = previous;
      }
    });
  });

  describe('Enable Banking availability', () => {
    it('hides Enable Banking from cloud users without an existing connection', async () => {
      const types = await listProviderTypes();

      expect(types).not.toContain(BANK_PROVIDER_TYPE.ENABLE_BANKING);
      expect(types).toContain(BANK_PROVIDER_TYPE.MONOBANK);
    });

    it('rejects a new Enable Banking connection on cloud', async () => {
      const response = await connectEnableBanking();

      expect(response.statusCode).toBe(ERROR_CODES.NotAllowed);
      expect(JSON.stringify(response.body)).toContain(t({ key: 'bankDataProviders.providerNotAvailable' }));
      expect(await helpers.bankDataProviders.listUserConnections({ raw: true })).toEqual({ connections: [] });
    });

    it('still lets cloud users connect other providers', async () => {
      const response = await connectMonobank();

      expect(response.statusCode).toBe(200);
    });

    it('lists Enable Banking on self-hosted instances', async () => {
      const types = await helpers.withSelfHost(listProviderTypes);

      expect(types).toContain(BANK_PROVIDER_TYPE.ENABLE_BANKING);
    });

    it('keeps Enable Banking for cloud users who already have a connection', async () => {
      const existing = await helpers.withSelfHost(connectEnableBanking);
      expect(existing.statusCode).toBe(200);

      expect(await listProviderTypes()).toContain(BANK_PROVIDER_TYPE.ENABLE_BANKING);
      expect((await connectEnableBanking()).statusCode).toBe(200);
    });
    it('opens Enable Banking to cloud users listed in ENABLE_BANKING_ALLOWED_USER_IDS', async () => {
      const { id: userId } = await helpers.getUserInfo({ raw: true });

      try {
        process.env.ENABLE_BANKING_ALLOWED_USER_IDS = '999999';
        expect(await listProviderTypes()).not.toContain(BANK_PROVIDER_TYPE.ENABLE_BANKING);

        process.env.ENABLE_BANKING_ALLOWED_USER_IDS = `999999, ${userId}`;
        expect(await listProviderTypes()).toContain(BANK_PROVIDER_TYPE.ENABLE_BANKING);
        expect((await connectEnableBanking()).statusCode).toBe(200);
      } finally {
        delete process.env.ENABLE_BANKING_ALLOWED_USER_IDS;
      }
    });
  });

  describe('DISABLE_BANK_LINKING', () => {
    afterEach(() => {
      delete process.env.DISABLE_BANK_LINKING;
    });

    it('lists no providers and refuses new connections, keeping existing ones', async () => {
      expect((await connectMonobank()).statusCode).toBe(200);
      process.env.DISABLE_BANK_LINKING = 'true';

      expect(await helpers.withSelfHost(listProviderTypes)).toEqual([]);

      const response = await connectMonobank();
      expect(response.statusCode).toBe(ERROR_CODES.NotAllowed);
      expect(JSON.stringify(response.body)).toContain(t({ key: 'bankDataProviders.providerNotAvailable' }));

      const { connections } = await helpers.bankDataProviders.listUserConnections({ raw: true });
      expect(connections).toHaveLength(1);
    });

    it('ignores any value other than "true"', async () => {
      process.env.DISABLE_BANK_LINKING = 'false';

      expect(await listProviderTypes()).toContain(BANK_PROVIDER_TYPE.MONOBANK);
    });
  });
});
