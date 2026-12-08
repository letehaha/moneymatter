import { checkScheduledReminders } from '@services/tag-reminders/check-reminders';

import { createScheduledSync } from './lib/create-scheduled-sync';

/**
 * Hourly check of all scheduled tag reminders; each reminder is evaluated against its own
 * frequency preset (daily/weekly/monthly/quarterly/yearly) on its owner's local day.
 */
export const tagRemindersCron = createScheduledSync({
  name: 'tag reminders check',
  cronExpression: '0 * * * *',
  timeZone: 'UTC',
  scheduleDescription: 'runs hourly',
  run: checkScheduledReminders,
});
