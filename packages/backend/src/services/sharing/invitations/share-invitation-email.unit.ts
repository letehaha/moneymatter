import { buildEmailHtml, invitationAccess } from './share-invitation-email';

describe('share invitation email', () => {
  it('lists the account, access and acceptance deadline', () => {
    const html = buildEmailHtml({
      ownerDisplayName: 'Olena <Kovalenko>',
      resourceTypeLabel: 'account',
      resourceName: 'Monobank Black',
      permissionLabel: 'Can edit',
      summaryLine: 'Only transactions you add yourself',
      acceptUrl: 'https://moneymatter.app/accounts?invitation_token=t',
      expiresAt: new Date('2026-12-20T10:00:00Z'),
      recipientIsRegistered: false,
    });
    expect(html).toContain('Olena shared an account with you');
    expect(html).toContain('Olena &lt;Kovalenko&gt; invited you');
    expect(html).toContain('Accept by');
    expect(html).toContain('20 Dec 2026');
    expect(html).toContain('Only transactions you add yourself');
    expect(html).toContain('Sign up with this email address');
  });

  it('resolves the access label and its subline', () => {
    expect(invitationAccess({ resourceType: 'account', permission: 'read', policy: null })).toEqual({
      permissionLabel: 'View only',
      summaryLine: null,
    });
    expect(
      invitationAccess({ resourceType: 'account', permission: 'write', policy: { transactionsWriteScope: 'own' } }),
    ).toEqual({ permissionLabel: 'Can edit', summaryLine: 'Only transactions you add yourself' });
    expect(invitationAccess({ resourceType: 'account', permission: 'write', policy: null })).toEqual({
      permissionLabel: 'Can edit',
      summaryLine: 'Any transaction on the account',
    });
    expect(invitationAccess({ resourceType: 'tracker', permission: 'write', policy: null })).toEqual({
      permissionLabel: 'Attach own transactions',
      summaryLine: null,
    });
  });

  it('drops the sign-up hint for registered recipients', () => {
    const html = buildEmailHtml({
      ownerDisplayName: 'Olena',
      resourceTypeLabel: 'account',
      resourceName: 'Cash',
      permissionLabel: 'View only',
      summaryLine: null,
      acceptUrl: 'https://moneymatter.app/accounts?invitation_token=t',
      expiresAt: new Date('2026-12-20T10:00:00Z'),
      recipientIsRegistered: true,
    });
    expect(html).not.toContain('Sign up with this email address');
  });
});
