import { appName, button, buildEmailShell, detailsTable, formatEmailDate, heading, paragraph } from '@services/email';

export function buildReminderEmail({
  subscriptionName,
  dueDate,
  amountDisplay,
  deepLink,
}: {
  subscriptionName: string;
  /** `yyyy-MM-dd` */
  dueDate: string;
  amountDisplay: string | null;
  deepLink: string;
}): { subject: string; html: string } {
  const due = new Date(`${dueDate}T00:00:00Z`);
  const dueFull = formatEmailDate({ date: due });
  const dueDayMonth = `${due.getUTCDate()} ${due.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })}`;

  return {
    subject: `Payment reminder: ${subscriptionName} due ${dueFull}`,
    html: buildEmailShell({
      innerHtml:
        heading({ text: `${subscriptionName} is due on ${dueDayMonth}` }) +
        paragraph({ text: `A heads-up for a subscription you track in ${appName}.` }) +
        detailsTable({
          rows: [
            { label: 'Subscription', value: subscriptionName },
            { label: 'Due date', value: dueFull },
            ...(amountDisplay ? [{ label: 'Amount', value: amountDisplay }] : []),
          ],
        }) +
        button({ label: `View in ${appName}`, href: deepLink }),
      reason: 'You get this email because you turned on email reminders for this subscription.',
    }),
  };
}
