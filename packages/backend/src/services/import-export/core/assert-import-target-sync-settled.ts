import { ACCOUNT_TYPES } from '@bt/shared/types';
import { t } from '@i18n/index';
import { lockAccountRow } from '@services/accounts/lock-account-row';
import { getSeamStart, isBeforeSeamStart, type SeamAccount } from '@services/accounts/seam';
import { withTransaction } from '@services/common/with-transaction';
import { ImportJobError } from '@services/import-export/core/queue/import-job-error';

/** A user-linked account whose first sync has not run the link absorb yet, so no S is stored. */
export const isAwaitingFirstLinkSync = ({ account }: { account: SeamAccount }): boolean =>
  account.type !== ACCOUNT_TYPES.system &&
  account.seamBalance == null &&
  !!account.externalData?.bankConnection?.balanceReconciliation?.pendingAbsorb;

/**
 * The link absorb measures the gap from the rows present when it runs, so a row imported
 * before the first sync would be folded into the opening balance.
 */
export function assertImportTargetSyncSettled({ account }: { account: SeamAccount & { name: string } }): void {
  if (!isAwaitingFirstLinkSync({ account })) return;

  throw new ImportJobError({
    message: t({ key: 'importExport.importTargetFirstSyncPending', variables: { accountName: account.name } }),
    failure: { code: 'target-first-sync-pending', params: { account: account.name } },
  });
}

/**
 * Runs once the batch row is committed. A link or unlink holding an account lock commits first and
 * every later read sees it; one that starts later is refused by its unfinished-import check.
 * Returns the seam start of each target that has one.
 */
export const lockImportTargets = withTransaction(
  async ({ userId, accountIds }: { userId: number; accountIds: string[] }): Promise<Map<string, Date>> => {
    const seamStartByAccountId = new Map<string, Date>();
    for (const accountId of [...new Set(accountIds)].toSorted((a, b) => a.localeCompare(b))) {
      const account = await lockAccountRow({ accountId, userId, noKey: true });
      if (!account) continue;
      assertImportTargetSyncSettled({ account });
      const seamStart = getSeamStart({ account });
      if (seamStart) seamStartByAccountId.set(accountId, seamStart);
    }
    return seamStartByAccountId;
  },
);

/** A row dated before a bank seam is history and never confirms a plan. */
export const mayConfirmPlan = ({
  seamStartByAccountId,
  accountId,
  time,
}: {
  seamStartByAccountId: Map<string, Date>;
  accountId: string;
  time: Date | string;
}): boolean => {
  const seamStart = seamStartByAccountId.get(accountId);
  return !seamStart || !isBeforeSeamStart({ seamStart, time });
};
