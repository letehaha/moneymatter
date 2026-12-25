import type { OppositeLegDetails, RecordId } from '@bt/shared/types';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import Categories from '@models/categories.model';
import Payees from '@models/payees.model';
import type * as Transactions from '@models/transactions.model';
import { getUserDefaultCategory } from '@models/users.model';

import { buildManualCategorizationMeta } from './manual-categorization-meta';

type OppositeLegFields = Pick<
  Transactions.UpdateTransactionByIdParams,
  | 'note'
  | 'externalUrl'
  | 'externalReference'
  | 'location'
  | 'paymentType'
  | 'excludeFromStats'
  | 'categoryId'
  | 'categorizationMeta'
  | 'payeeId'
  | 'payeeLocked'
>;

/**
 * Column values for the other side's own details, without `tagIds`, which live in their own table.
 * The category and the payee belong to the owner of the account that side sits on.
 */
export const resolveOppositeLegFields = async ({
  details,
  ownerUserId,
  otherOwnerUserId,
  currentCategoryId = null,
  currentPayeeId = null,
}: {
  details: OppositeLegDetails;
  /** Owner of the account this side sits on. */
  ownerUserId: number;
  /** Owner of the account the edited side sits on. */
  otherOwnerUserId: number;
  currentCategoryId?: RecordId | null;
  currentPayeeId?: RecordId | null;
}): Promise<OppositeLegFields> => {
  const { note, externalUrl, externalReference, location, paymentType, excludeFromStats, categoryId, payeeId } =
    details;
  // The flag drives its owner's reports, so a transfer can't set it for someone else.
  if (excludeFromStats !== undefined && ownerUserId !== otherOwnerUserId) {
    throw new ValidationError({ message: t({ key: 'transactions.oppositeLegExclusionNotAllowed' }) });
  }

  const fields: OppositeLegFields = {
    note,
    externalUrl,
    externalReference,
    location,
    paymentType,
    excludeFromStats,
    categoryId,
  };

  if (categoryId) {
    await findOrThrowNotFound({
      query: Categories.findOne({ where: { id: categoryId, userId: ownerUserId }, attributes: ['id'] }),
      message: t({ key: 'categories.notFound' }),
    });
  }
  if (categoryId !== undefined && categoryId !== currentCategoryId) {
    fields.categorizationMeta = buildManualCategorizationMeta({
      categoryId,
      defaultCategoryId: await getUserDefaultCategory({ id: ownerUserId }),
    });
  }

  if (payeeId) {
    await findOrThrowNotFound({
      query: Payees.findOne({ where: { id: payeeId, userId: ownerUserId }, attributes: ['id'] }),
      message: t({ key: 'payees.notFound' }),
    });
  }
  // Clients resend the stored payee, and only a change is a manual choice that locks it.
  if (payeeId !== undefined && payeeId !== currentPayeeId) {
    fields.payeeId = payeeId;
    fields.payeeLocked = true;
  }

  return fields;
};
