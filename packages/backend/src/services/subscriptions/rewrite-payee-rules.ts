import type { SubscriptionMatchingRule } from '@bt/shared/types';
import Subscriptions from '@models/subscriptions.model';

/**
 * Points every subscription payee rule on `payeeIds` at `replacementId`. With a null
 * replacement the whole rule set is cleared: rules are ANDed, so dropping only the payee
 * rule would widen what the rest match. Rules are JSON with no foreign key, so a payee
 * merge or delete must call this before the payee row goes.
 */
export const rewriteSubscriptionPayeeRules = async ({
  userId,
  payeeIds,
  replacementId,
}: {
  userId: number;
  payeeIds: string[];
  replacementId: string | null;
}): Promise<void> => {
  const isTarget = (rule: SubscriptionMatchingRule) =>
    rule.field === 'payeeId' && payeeIds.includes(rule.value as string);

  const subscriptions = await Subscriptions.findAll({ where: { userId } });

  for (const subscription of subscriptions) {
    const rules = subscription.matchingRules.rules;
    if (!rules.some(isTarget)) continue;

    const nextRules = replacementId
      ? rules.map((rule) => (isTarget(rule) ? { ...rule, value: replacementId } : rule))
      : [];

    await subscription.update({ matchingRules: { rules: nextRules } });
  }
};
