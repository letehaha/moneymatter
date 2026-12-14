import { buildPasswordResetHtml } from './send-password-reset-email';
import { buildVerificationEmailHtml } from './verification-email';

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
});
