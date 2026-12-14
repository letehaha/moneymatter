import { buildSubscriptionWelcomeHtml, subscriptionWelcomeSubject } from './subscription-welcome-email-html';

const seats = { initials: 'AK', used: 0, total: 5 };
const renewing = { kind: 'renewing', billingCycle: 'year', renewsAt: new Date('2027-12-13T00:00:00Z') } as const;

describe('subscription welcome email', () => {
  it('renders the Plus grid with the owner initials and seat count', () => {
    const html = buildSubscriptionWelcomeHtml({ tier: 'plus', closing: renewing, seats });
    expect(html).toContain('Plus is on');
    expect(html).toContain('>AK</span>');
    expect(html).toContain('0 of 5 seats used');
    expect(html).toContain('Open MoneyMatter');
    expect(html).toContain('spark-light.png');
    expect(html).not.toContain('Also in Plus');
  });

  it('renders each closing variant', () => {
    expect(buildSubscriptionWelcomeHtml({ tier: 'plus', closing: renewing, seats })).toContain(
      'Yearly · renews 13 Dec 2027 · Manage in',
    );
    expect(buildSubscriptionWelcomeHtml({ tier: 'plus', closing: { kind: 'lifetime' }, seats })).toContain(
      'Lifetime plan · no renewals · Manage in',
    );
    expect(
      buildSubscriptionWelcomeHtml({
        tier: 'plus',
        closing: { kind: 'ending', billingCycle: 'month', endsAt: new Date('2027-01-13T00:00:00Z') },
        seats,
      }),
    ).toContain('Monthly · ends 13 Jan 2027 · Manage in');
    const gift = { kind: 'gift', gifterName: 'Olena <Kovalenko>', endsAt: new Date('2027-12-13T00:00:00Z') } as const;
    const giftHtml = buildSubscriptionWelcomeHtml({ tier: 'plus', closing: gift, seats });
    expect(giftHtml).toContain('Gift from Olena &lt;Kovalenko&gt; · Plus until 13 Dec 2027');
    expect(giftHtml).toContain('Olena’s gift is active');
    expect(giftHtml).toContain('gift-light.png');
    expect(subscriptionWelcomeSubject({ tier: 'plus', closing: gift })).toBe(
      "Olena's gift is active. Here's what you can use now",
    );
  });

  it('renders the Essential features with the bank sync upsell', () => {
    const html = buildSubscriptionWelcomeHtml({
      tier: 'essential',
      closing: renewing,
      seats: { ...seats, total: 2 },
    });
    expect(html).toContain('Essential is on');
    expect(html).toContain('0 of 2 seats used. Share your finances with up to two people.');
    expect(html).toContain('Want bank sync?');
    expect(subscriptionWelcomeSubject({ tier: 'essential', closing: renewing })).toContain('Essential');
  });

  it('leads with the trigger feature when one is given', () => {
    const html = buildSubscriptionWelcomeHtml({ tier: 'plus', closing: renewing, seats, trigger: 'bankSync' });
    expect(html).toContain('You upgraded for bank sync');
    expect(html).toContain('Also in Plus');
    expect(html).not.toContain('Open MoneyMatter');
  });
});
