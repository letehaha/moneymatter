import { trimAmountNoise } from '@/js/helpers';
import { MAX_CURRENCY_DECIMALS, type TransactionModel, type TransactionSplitModel } from '@bt/shared/types';

type LegTag = NonNullable<TransactionSplitModel['tags']>[number];

const uniqueTags = (tags: LegTag[]): LegTag[] => [...new Map(tags.map((tag) => [tag.id, tag])).values()];

/** The transaction's own tags and every split's tags, each once. */
export const getTransactionTags = ({
  transaction,
}: {
  transaction: Pick<TransactionModel, 'tags' | 'splits'>;
}): LegTag[] =>
  uniqueTags([...(transaction.tags ?? []), ...(transaction.splits ?? []).flatMap((split) => split.tags ?? [])]);

export interface TransactionLeg {
  /** `primary` or the split id. */
  key: string;
  categoryId: string;
  amount: number;
  refAmount: number;
  tags: LegTag[];
}

const sumOf = (values: number[]) =>
  trimAmountNoise({ value: values.reduce((sum, value) => sum + value, 0), decimals: MAX_CURRENCY_DECIMALS });

/**
 * The parts a category or tag filter matches one by one: the main category keeps `amount − Σ splits`
 * (only when positive), each split its own amount. A split part carries the transaction's tags and its own.
 */
export const getTransactionLegs = ({
  transaction,
}: {
  transaction: Pick<TransactionModel, 'amount' | 'refAmount' | 'categoryId' | 'tags' | 'splits'>;
}): TransactionLeg[] => {
  const txTags = transaction.tags ?? [];
  const splits = transaction.splits ?? [];
  const splitLegs = splits.map((split) => ({
    key: split.id,
    categoryId: split.categoryId,
    amount: split.amount,
    refAmount: split.refAmount,
    tags: uniqueTags([...txTags, ...(split.tags ?? [])]),
  }));
  const primaryAmount = sumOf([transaction.amount, ...splits.map((split) => -split.amount)]);
  if (primaryAmount <= 0) return splitLegs;

  return [
    {
      key: 'primary',
      categoryId: transaction.categoryId,
      amount: primaryAmount,
      refAmount: sumOf([transaction.refAmount, ...splits.map((split) => -split.refAmount)]),
      tags: txTags,
    },
    ...splitLegs,
  ];
};
