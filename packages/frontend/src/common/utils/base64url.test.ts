import { describe, expect, it } from 'vitest';

import { urlBase64ToUint8Array } from './base64url';

describe('base64url', () => {
  it('decodes the - and _ alphabet', () => {
    // 0xfb 0xff 0xfe encodes to "+//+" in standard base64, so "-__-" in base64url.
    expect([...urlBase64ToUint8Array({ value: '-__-' })]).toEqual([0xfb, 0xff, 0xfe]);
  });

  it('adds the missing padding before decoding', () => {
    // "Zm9v" = "foo", "Zm8" (unpadded "Zm8=") = "fo", "Zg" (unpadded "Zg==") = "f"
    expect(new TextDecoder().decode(urlBase64ToUint8Array({ value: 'Zm9v' }))).toBe('foo');
    expect(new TextDecoder().decode(urlBase64ToUint8Array({ value: 'Zm8' }))).toBe('fo');
    expect(new TextDecoder().decode(urlBase64ToUint8Array({ value: 'Zg' }))).toBe('f');
  });

  it('decodes a 65-byte VAPID public key', () => {
    // The bytes 0..64 in unpadded base64url.
    const key = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4vMDEyMzQ1Njc4OTo7PD0-P0A';

    expect([...urlBase64ToUint8Array({ value: key })]).toEqual(Array.from({ length: 65 }, (_, index) => index));
  });
});
