import { buildGiftBuyerHtml, buildGiftRecipientHtml } from './gift-email-html';

const gift = {
  code: '7K2PQ9XD4HTAM3VB',
  tier: 'plus' as const,
  buyerName: 'Olena Kovalenko',
  recipientName: 'Anna Petrenko',
  recipientEmail: 'anna@example.com',
  message: '<script>alert(1)</script>',
  deliverAt: new Date('2026-12-20T00:00:00Z'),
};

describe('gift emails', () => {
  it('escapes the message and keeps the redeem link first', () => {
    const html = buildGiftRecipientHtml({ gift, expiresAt: new Date('2027-12-13T00:00:00Z') });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html.match(/gift=([A-Z0-9-]+)/)![1]).toBe('7K2P-Q9XD-4HTA-M3VB');
    expect(html).toContain('Redeem by 13 Dec 2027');
  });

  it('omits the quote block without a message', () => {
    expect(buildGiftRecipientHtml({ gift: { ...gift, message: null }, expiresAt: new Date() })).not.toContain('“');
  });

  it('tells the buyer when the code goes out', () => {
    const scheduled = buildGiftBuyerHtml({ gift: { ...gift, deliverAt: new Date(Date.now() + 86_400_000) } });
    expect(scheduled).toContain('On the day you picked');
    expect(scheduled).toContain('We email Anna the code that morning');
    expect(buildGiftBuyerHtml({ gift: { ...gift, deliverAt: new Date(0) } })).toContain('Sent just now');
  });

  it('escapes names and the email, and links the code once', () => {
    const hostile = {
      ...gift,
      buyerName: '<script>b</script>',
      recipientName: '<script>r</script>',
      recipientEmail: '<script>e</script>@x.test',
    };
    const recipientHtml = buildGiftRecipientHtml({ gift: hostile, expiresAt: new Date('2027-12-13T00:00:00Z') });
    expect(recipientHtml).not.toContain('<script>');
    expect(buildGiftBuyerHtml({ gift: hostile })).not.toContain('<script>');
    expect(recipientHtml.match(/gift=/g)).toHaveLength(1);
  });

  it('renders the Essential tier', () => {
    const html = buildGiftRecipientHtml({ gift: { ...gift, tier: 'essential' }, expiresAt: new Date() });
    expect(html).toContain('a year of Essential');
    expect(html).toContain('Essential adds imports');
  });
});
