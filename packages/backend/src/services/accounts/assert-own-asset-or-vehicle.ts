import { getLoanCollateralKind } from '@bt/shared/types';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import Accounts from '@models/accounts.model';

export const isOwnAssetOrVehicle = async ({ userId, accountId }: { userId: number; accountId: string }) => {
  const account = await Accounts.findOne({ where: { id: accountId, userId }, attributes: ['accountCategory'] });

  return Boolean(account && getLoanCollateralKind({ category: account.accountCategory }));
};

/**
 * The account must be the user's own asset or vehicle account; a missing or foreign one reads the same.
 * A null or absent id passes.
 */
export const assertOwnAssetOrVehicle = async ({
  userId,
  accountId,
  errorKey,
}: {
  userId: number;
  accountId: string | null | undefined;
  errorKey: 'loans.securedByInvalidAccount' | 'transactions.linkedAssetInvalid';
}) => {
  if (!accountId) return;
  if (!(await isOwnAssetOrVehicle({ userId, accountId }))) {
    throw new ValidationError({ message: t({ key: errorKey }) });
  }
};

/** The asset link a pre-link snapshot gives back on unlink, while the asset is still the user's own. */
export const restoredAssetLink = async ({
  userId,
  snapshot,
}: {
  userId: number;
  snapshot: { linkedAssetId?: string | null; excludeFromAssetTotals?: boolean } | null | undefined;
}) =>
  snapshot?.linkedAssetId && (await isOwnAssetOrVehicle({ userId, accountId: snapshot.linkedAssetId }))
    ? { linkedAssetId: snapshot.linkedAssetId, excludeFromAssetTotals: Boolean(snapshot.excludeFromAssetTotals) }
    : {};
