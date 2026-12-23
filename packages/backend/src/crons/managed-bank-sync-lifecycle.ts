import { runManagedSyncLifecycle } from '@services/bank-data-providers/synci/managed-lifecycle.service';

import { createScheduledSync } from './lib/create-scheduled-sync';

export const managedBankSyncLifecycleCron = createScheduledSync({
  name: 'managed bank sync lifecycle',
  // Off the hour, when the bank sync itself runs.
  cronExpression: '30 * * * *',
  timeZone: 'UTC',
  scheduleDescription: 'runs hourly, stopping and removing managed bank connections without access',
  errorCode: 'MANAGED_BANK_SYNC_LIFECYCLE_CRON',
  run: () => runManagedSyncLifecycle(),
});
