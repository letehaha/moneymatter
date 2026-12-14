import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import RichText from './rich-text';

const render = ({ html }: { html: string }) => mount(RichText, { props: { html } }).html();

describe('RichText', () => {
  it('keeps allowed tags and text', () => {
    const html = render({ html: '<p>A <strong>bold</strong> word</p><ul><li>one</li></ul>' });
    expect(html).toContain('<p>A <strong>bold</strong> word</p>');
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>one</li>');
  });

  it('drops attributes, disallowed tags and script content but keeps other text', () => {
    const html = render({
      html: '<p onclick="x()" class="a">hi</p><img src=x onerror=alert(1)><script>bad()</script><a href="javascript:x">link</a>',
    });
    expect(html).toContain('<p>hi</p>');
    expect(html).not.toMatch(/onclick|onerror|<img|<script|<a|href|class=/);
    expect(html).toContain('link');
    expect(html).not.toContain('bad()');
  });
});
