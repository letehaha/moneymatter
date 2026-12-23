import { API_ERROR_CODES, BANK_PROVIDER_TYPE, Decimal } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { t } from '@i18n/index';
import { NotFoundError } from '@js/errors';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { withTransaction } from '@root/services/common/with-transaction';
import { ProviderAccount, bankProviderRegistry } from '@services/bank-data-providers';

import { resolveBankLogoDomain } from '../utils/bank-institutions';

const logoDomainOf = ({ metadata }: ProviderAccount) =>
  typeof metadata?.institutionName === 'string' ? resolveBankLogoDomain({ bankName: metadata.institutionName }) : null;

export const listExternalAccounts = withTransaction(
  async ({
    connectionId,
    userId,
  }: {
    connectionId: string;
    userId: number;
  }): Promise<
    (Omit<ProviderAccount, 'balance' | 'creditLimit'> & {
      balance: Decimal;
      creditLimit: Decimal;
      bankLogoDomain: string | null;
    })[]
  > => {
    const connection = await BankDataProviderConnections.findOne({
      where: {
        id: connectionId,
        userId,
      },
    });

    if (!connection) {
      throw new NotFoundError({
        message: t({ key: 'errors.connectionNotFound' }),
        code: API_ERROR_CODES.notFound,
      });
    }

    const provider = bankProviderRegistry.get(connection.providerType as BANK_PROVIDER_TYPE);
    const accounts = await provider.fetchAccounts(connectionId);

    return accounts.map((acc) => ({
      externalId: acc.externalId,
      name: acc.name,
      type: acc.type,
      balance: (acc.balance ?? Money.zero()).toNumber(),
      creditLimit: (acc.creditLimit ?? Money.zero()).toNumber(),
      currency: acc.currency,
      metadata: acc.metadata,
      bankLogoDomain: logoDomainOf(acc),
    }));
  },
);
