import { createHmac, randomBytes } from 'crypto';
// RFC 6238 time-based one-time passwords (Google Authenticator, Authy, 1Password...)
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newSecret = () => {
  let bits = '', out = '';
  for (const x of randomBytes(20)) bits += x.toString(2).padStart(8, '0');
  for (let i = 0; i + 5 <= bits.length; i += 5) out += A[parseInt(bits.slice(i, i + 5), 2)];
  return out;
};
const decode = (s) => {
  let bits = ''; for (const c of s) bits += A.indexOf(c).toString(2).padStart(5, '0');
  const bytes = []; for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
};
const hotp = (key, counter) => {
  const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', key).update(b).digest(), o = h[19] & 15;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
};
export const verifyTotp = (secret, code) => { const key = decode(secret), c = Math.floor(Date.now() / 30000); return [-1, 0, 1].some((d) => hotp(key, c + d) === String(code).trim()); };
export const otpauth = (email, secret) => `otpauth://totp/Evencia:${encodeURIComponent(email)}?secret=${secret}&issuer=Evencia`;
