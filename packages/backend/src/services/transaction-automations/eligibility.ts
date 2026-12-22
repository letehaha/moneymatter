import { ACCOUNT_TYPES, TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { Op, literal } from 'sequelize';

/**
 * Rows automations are eligible for:
 * - non-transfer;
 * - non-planned
 * - synced from a bank provider, stamped with `importDetails` by an importer;
 * - created with `applyAutomations` (API integrations), stamped under `externalData` so
 *   the history scan can find the row later;
 *
 * Manually-entered rows on system accounts by default are excluded so a rule never
 * overrides a field the user chose.
 */
export const isAutomationEligible = ({
  accountType,
  externalData,
  transferNature,
  isPlanned,
}: {
  accountType: ACCOUNT_TYPES;
  externalData: Record<string, unknown> | null | undefined;
  transferNature: TRANSACTION_TRANSFER_NATURE;
  isPlanned: boolean;
}): boolean =>
  (accountType !== ACCOUNT_TYPES.system ||
    Boolean(externalData && ('importDetails' in externalData || 'applyAutomations' in externalData))) &&
  transferNature === TRANSACTION_TRANSFER_NATURE.not_transfer &&
  !isPlanned;

/**
 * SQL twin of the account-type half of `isAutomationEligible` for the preview scan (the
 * transfer/planned halves are `findTransactions` policy): a bank row on a bank account, or an
 * imported or API row anywhere. On a bank account a `system` row is the user's own, unless it
 * carries `originalSource`: a bank row an unlink retyped that the relinked provider did not take back.
 * Split parents are dropped too: their category is derived from their split rows.
 */
export const buildEligibilityWhere = ({ bankAccountIds }: { bankAccountIds: string[] }) => ({
  [Op.and]: [
    {
      [Op.or]: [
        {
          accountId: { [Op.in]: bankAccountIds },
          [Op.or]: [
            { accountType: { [Op.ne]: ACCOUNT_TYPES.system } },
            literal(`"Transactions"."externalData"->'originalSource' IS NOT NULL`),
          ],
        },
        literal(`"Transactions"."externalData"->'importDetails' IS NOT NULL`),
        literal(`"Transactions"."externalData"->'applyAutomations' IS NOT NULL`),
      ],
    },
    literal(
      `NOT EXISTS (SELECT 1 FROM "TransactionSplits" WHERE "TransactionSplits"."transactionId" = "Transactions"."id")`,
    ),
  ],
});
