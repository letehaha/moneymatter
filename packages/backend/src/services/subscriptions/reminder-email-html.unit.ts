import { buildReminderEmail } from './reminder-email-html';

const input = {
  subscriptionName: 'Netflix',
  dueDate: '2026-12-20',
  amountDisplay: '15.49 USD',
  deepLink: 'https://moneymatter.app/planned/recurring-payments/1',
};

describe('subscription reminder email', () => {
  it('shows the due date and the amount', () => {
    const { subject, html } = buildReminderEmail(input);
    expect(subject).toBe('Payment reminder: Netflix due 20 Dec 2026');
    expect(html).toContain('Netflix is due on 20 Dec<');
    expect(html).toContain('20 Dec 2026');
    expect(html).toContain('15.49 USD');
  });

  it('omits the amount row without an amount and escapes the name', () => {
    const { html } = buildReminderEmail({ ...input, subscriptionName: '<script>x</script>', amountDisplay: null });
    expect(html).not.toContain('>Amount<');
    expect(html).not.toContain('<script>');
  });
});
