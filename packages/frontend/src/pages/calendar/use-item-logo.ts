import { toEntityLogoDisplayProps, toLogoSelection } from '@/components/common/logo-selection';
import { useLoansById } from '@/composable/data-queries/loans';
import { usePayeeLogos } from '@/composable/use-payee-logos';
import { createSharedComposable } from '@vueuse/core';
import { computed } from 'vue';

import type { CalendarItem } from './calendar-items';
import { useActiveSubscriptions } from './use-calendar-data';

export const useItemLogo = createSharedComposable(() => {
  const { getPayeeLogo } = usePayeeLogos();
  const loansById = useLoansById();
  const { list } = useActiveSubscriptions();
  const subscriptionsById = computed(() => new Map(list.value.map((subscription) => [subscription.id, subscription])));

  const getItemLogo = ({ item }: { item: CalendarItem }) => {
    if (item.kind === 'loan') return null;
    if (item.kind !== 'recurring') return getPayeeLogo({ payeeId: item.transaction.payeeId });
    const subscription = subscriptionsById.value.get(item.subscriptionId);
    if (!subscription) return null;
    return toLogoSelection(subscription)
      ? { name: subscription.name, ...toEntityLogoDisplayProps(subscription) }
      : getPayeeLogo({ payeeId: subscription.payeeId });
  };

  const getItemLoan = ({ item }: { item: CalendarItem }) =>
    item.kind === 'loan' ? loansById.value[item.loanId] : undefined;

  return { getItemLogo, getItemLoan };
});
