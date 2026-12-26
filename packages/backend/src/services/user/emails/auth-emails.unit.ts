import { buildPasswordResetHtml } from './send-password-reset-email';
import { buildTwoFactorCodeHtml, sendTwoFactorCodeEmail } from './send-two-factor-code-email';
import { buildVerificationEmailHtml } from './verification-email';

const mockSendEmail = jest.fn();

jest.mock('@services/email/send-email', () => ({ sendEmail: () => mockSendEmail() }));

describe('auth emails', () => {
  it('reset email has the button and the fallback link', () => {
    const url = 'https://moneymatter.app/reset-password?token=abc&x=1';
    const html = buildPasswordResetHtml({ url });
    expect(html).toContain('Button not working? Paste this link into your browser:');
    expect(html).toContain('https://moneymatter.app/reset-password?token=abc&amp;x=1');
  });

  it('verification email has the confirm button and the fallback link', () => {
    const html = buildVerificationEmailHtml({ url: 'https://moneymatter.app/verify?token=t' });
    expect(html).toContain('Confirm email');
    expect(html).toContain('Button not working?');
  });

  it('two-factor email shows the code in the tinted box and how long it lasts', () => {
    const html = buildTwoFactorCodeHtml({ code: '482913' });
    expect(html).toMatch(/class="tint t1"[^>]*>482913</);
    expect(html).toContain('The code expires in 3 minutes.');
  });

  it('reports a two-factor email as failed only when the provider errors or throws', async () => {
    const send = () => sendTwoFactorCodeEmail({ email: 'user@example.com', code: '482913', userId: 'u1' });

    mockSendEmail.mockResolvedValueOnce({ data: { id: 'e1' }, error: null });
    expect(await send()).toBe(true);
    mockSendEmail.mockResolvedValueOnce(null);
    expect(await send()).toBe(true);
    mockSendEmail.mockResolvedValueOnce({ data: null, error: { name: 'rate_limit_exceeded', message: 'Slow down' } });
    expect(await send()).toBe(false);
    mockSendEmail.mockRejectedValueOnce(new Error('network'));
    expect(await send()).toBe(false);
  });
});
