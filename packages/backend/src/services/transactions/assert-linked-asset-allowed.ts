import { TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import { assertOwnAssetOrVehicle } from '@services/accounts/assert-own-asset-or-vehicle';

/**
 * Checks a request's `linkedAssetId` (`undefined` means not mentioned). Only a changed link is
 * checked, so a form that resends the stored one still saves. The caller must own both the
 * transaction's account and the asset.
 */
export const assertLinkedAssetAllowed = async ({
  userId,
  isAccountOwner,
  linkedAssetId,
  prevLinkedAssetId = null,
  transferNature,
}: {
  userId: number;
  isAccountOwner: boolean;
  linkedAssetId: string | null | undefined;
  prevLinkedAssetId?: string | null;
  transferNature: TRANSACTION_TRANSFER_NATURE;
}) => {
  if (linkedAssetId && transferNature !== TRANSACTION_TRANSFER_NATURE.not_transfer) {
    throw new ValidationError({ message: t({ key: 'transactions.linkedAssetTransferNotAllowed' }) });
  }
  if (linkedAssetId === undefined || linkedAssetId === prevLinkedAssetId) return;

  if (!isAccountOwner) throw new ValidationError({ message: t({ key: 'transactions.linkedAssetInvalid' }) });
  if (linkedAssetId) {
    await assertOwnAssetOrVehicle({ userId, accountId: linkedAssetId, errorKey: 'transactions.linkedAssetInvalid' });
  }
};
