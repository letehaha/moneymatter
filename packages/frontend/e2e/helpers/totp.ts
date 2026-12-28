import { createHmac } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIOD_MS = 30_000;

const decodeBase32 = ({ value }: { value: string }): Buffer => {
  const bits = [...value.replace(/=+$/, '').toUpperCase()]
    .map((char) => BASE32_ALPHABET.indexOf(char).toString(2).padStart(5, '0'))
    .join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
};

/** RFC 6238 code (SHA-1, 6 digits, 30 seconds) for the base32 key an authenticator app is given. */
export const generateTotp = ({ secret }: { secret: string }): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / PERIOD_MS)));
  const hmac = createHmac('sha1', decodeBase32({ value: secret }))
    .update(counter)
    .digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  return ((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
};
