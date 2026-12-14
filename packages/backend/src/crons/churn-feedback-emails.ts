import { isSelfHost } from '@config/is-self-host';
import { sendChurnFeedbackEmails } from '@services/churn-feedback/send-churn-feedback-emails.service';
import { withLock } from '@services/common/lock';

import { createScheduledSync } from './lib/create-scheduled-sync';

/** Dry-run (log candidates, send nothing) unless CHURN_FEEDBACK_EMAILS_SEND is "true". */
export const churnFeedbackEmailsCron = createScheduledSync({
  name: 'churn feedback emails',
  cronExpression: '0 9 * * *',
  timeZone: 'UTC',
  scheduleDescription: 'runs daily at 09:00 UTC',
  errorCode: 'CHURN_FEEDBACK_EMAILS_CRON',
  run: withLock(
    'lock:cron:churn-feedback-emails',
    async () => {
      if (isSelfHost()) return { skipped: true };
      return sendChurnFeedbackEmails({ dryRun: process.env.CHURN_FEEDBACK_EMAILS_SEND !== 'true' });
    },
    { ttl: 30 * 60 },
  ),
});
