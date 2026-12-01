import { getLoanCollateralKind } from '@bt/shared/types';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import Accounts from '@models/accounts.model';

export const isOwnAssetOrVehicle = async ({ userId, accountId }: { userId: number; accountId: string }) => {
  const account = await Accounts.findOne({ where: { id: accountId, userId }, attributes: ['accountCategory'] });

  return Boolean(account && getLoanCollateralKind({ category: account.accountCategory }));
};

/** The account must be the user's own asset or vehicle account; a missing or foreign one reads the same. */
export const assertOwnAssetOrVehicle = async ({
  userId,
  accountId,
  errorKey,
}: {
  userId: number;
  accountId: string;
  errorKey: 'loans.securedByInvalidAccount' | 'transactions.linkedAssetInvalid';
}) => {
  if (!(await isOwnAssetOrVehicle({ userId, accountId }))) {
    throw new ValidationError({ message: t({ key: errorKey }) });
  }
};
