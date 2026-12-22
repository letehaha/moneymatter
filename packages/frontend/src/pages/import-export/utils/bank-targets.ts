import { isBankAccount } from '@/common/utils/bank-row-permissions';
import { type AccountMappingConfig, type AccountModel, type AccountOption, AccountOptionValue } from '@bt/shared/types';

type LinkedAccountMapping = Record<
  string,
  { action: 'link-existing'; accountId: string | undefined } | { action: 'create-new' | 'skip' }
>;

export type BankTargets = { hasBankTarget: boolean; isEveryTargetBank: boolean };

const isBankTarget = (account: AccountModel | undefined) => !!account && isBankAccount({ account });

/** Skipped sources are not targets; a new or not yet picked account counts as a manual one. */
export const getBankTargets = ({
  accountMapping,
  accountsRecord,
}: {
  accountMapping: LinkedAccountMapping;
  accountsRecord: Record<string, AccountModel | undefined>;
}): BankTargets => {
  const targets = Object.values(accountMapping).flatMap((value) => {
    if (value.action === 'skip') return [];
    return [value.action === 'link-existing' && value.accountId ? accountsRecord[value.accountId] : undefined];
  });
  return {
    hasBankTarget: targets.some(isBankTarget),
    isEveryTargetBank: targets.length > 0 && targets.every(isBankTarget),
  };
};

export const getCsvBankTargets = ({
  account,
  accountMapping,
  accountsRecord,
}: {
  account: AccountOption | null;
  accountMapping: AccountMappingConfig;
  accountsRecord: Record<string, AccountModel | undefined>;
}): BankTargets =>
  getBankTargets({
    accountMapping:
      account?.option === AccountOptionValue.existingAccount
        ? { [account.accountId]: { action: 'link-existing', accountId: account.accountId } }
        : accountMapping,
    accountsRecord,
  });
