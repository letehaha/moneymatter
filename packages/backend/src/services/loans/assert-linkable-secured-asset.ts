import { getLoanCollateralKind } from '@bt/shared/types';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import Accounts from '@models/accounts.model';

/** The account must be the user's own asset or vehicle account; a missing or foreign one reads the same. */
export const assertLinkableSecuredAsset = async ({ userId, accountId }: { userId: number; accountId: string }) => {
  const account = await Accounts.findOne({ where: { id: accountId, userId }, attributes: ['accountCategory'] });

  if (!account || !getLoanCollateralKind({ category: account.accountCategory })) {
    throw new ValidationError({ message: t({ key: 'loans.securedByInvalidAccount' }) });
  }
};
