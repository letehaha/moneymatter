import { buildShareLeftHtml, buildShareRevokedHtml } from './share-membership-emails';

describe('share membership emails', () => {
  it('escape owner, recipient and resource names', () => {
    const revoked = buildShareRevokedHtml({
      ownerDisplayName: '<script>o</script>',
      resourceTypeLabel: 'account',
      resourceName: '<script>r</script>',
      sharedWithMeUrl: 'https://moneymatter.app/shared',
    });
    const left = buildShareLeftHtml({
      recipientDisplayName: '<script>u</script>',
      resourceTypeLabel: 'account',
      resourceName: '<script>r</script>',
      manageUrl: 'https://moneymatter.app/sharing',
    });
    expect(revoked).not.toContain('<script>');
    expect(revoked).toContain('&lt;script&gt;o&lt;/script&gt;');
    expect(left).not.toContain('<script>');
    expect(left).toContain('&lt;script&gt;u&lt;/script&gt;');
  });
});
