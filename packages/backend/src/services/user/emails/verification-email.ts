import { appName, button, buildEmailShell, heading, linkFallback, paragraph, smallPrint } from '@services/email';

export const verificationEmailSubject = `Confirm your ${appName} email`;

export const buildVerificationEmailHtml = ({ url }: { url: string }): string =>
  buildEmailShell({
    innerHtml:
      heading({ text: 'Confirm your email' }) +
      paragraph({ text: `Confirm this address to finish setting up your ${appName} account.` }) +
      button({ label: 'Confirm email', href: url }) +
      smallPrint({ text: "Didn't create an account? Ignore this email and nothing happens." }) +
      linkFallback({ url }),
    reason: `You get this email because this address was used to sign up for ${appName}.`,
  });
