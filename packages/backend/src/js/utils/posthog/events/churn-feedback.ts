import { trackEvent } from '../index';

export function trackChurnFeedbackEmailSent({
  userId,
  type,
  locale,
  activeDays,
  daysSinceTrigger,
}: {
  userId: number;
  type: string;
  locale: string;
  activeDays: number;
  daysSinceTrigger: number;
}): void {
  trackEvent({
    userId,
    event: 'churn_feedback_email_sent',
    properties: { type, locale, active_days: activeDays, days_since_trigger: daysSinceTrigger },
  });
}
