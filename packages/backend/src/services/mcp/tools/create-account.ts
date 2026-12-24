import { ACCOUNT_CATEGORIES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import {
  createAccountBodyFields,
  createAccountBodySchema,
  purchaseFieldsToMoney,
} from '@controllers/accounts/account-body.schema';
import { createAccount } from '@services/accounts.service';

import { defineTool } from '../define-tool';
import { presentAccount } from './account-output';

export const createAccountTool = defineTool({
  name: 'create_account',
  toolset: 'core',
  access: 'write',
  description: `Create a manual account. currencyCode is an ISO currency code or one of the user's custom currencies. accountCategory defaults to "general"; defaultPaymentType (optional) is the payment type new transactions on the account start with; "${ACCOUNT_CATEGORIES.loan}" and "${ACCOUNT_CATEGORIES.vehicle}" are refused here (they have their own flows). initialBalance and creditLimit are decimals in the account currency. For "${ACCOUNT_CATEGORIES.asset}" (real estate, valuables) initialBalance is the current value and valueAsOf (yyyy-MM-dd, default today) the date it holds for. externalUrl is an optional http(s) URL for the institution portal. purchasePrice, otherPurchaseCosts (decimals, account currency) and purchaseDate (yyyy-MM-dd) record how an asset account was bought, asset accounts only. With both price and date set and the date before the first value, the asset holds the purchase price from the purchase date. Give a logo as either logoDomain or logoInitials (+ logoColor), not both.`,
  input: createAccountBodyFields,
  validate: ({ args }) => createAccountBodySchema.parse(args),
  run: async ({
    userId,
    args: {
      accountCategory,
      defaultPaymentType,
      currencyCode,
      name,
      type,
      initialBalance,
      valueAsOf,
      creditLimit,
      externalUrl,
      purchasePrice,
      otherPurchaseCosts,
      purchaseDate,
      ...logo
    },
  }) => {
    const account = await createAccount({
      userId,
      accountCategory,
      defaultPaymentType,
      currencyCode,
      name,
      type,
      initialBalance: Money.fromDecimal(initialBalance),
      valueAsOf,
      creditLimit: Money.fromDecimal(creditLimit),
      externalUrl,
      ...purchaseFieldsToMoney({ purchasePrice, otherPurchaseCosts, purchaseDate }),
      ...logo,
    });

    return presentAccount({ account });
  },
});
