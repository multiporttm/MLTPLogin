const enc = new TextEncoder();
// Cloudflare Workers caps PBKDF2 at 100,000 iterations.
const ITERATIONS = 100000;

export const now = () => Math.floor(Date.now() / 1000);

export function b64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const randomToken = (size = 32) => b64url(crypto.getRandomValues(new Uint8Array(size)));

export const sha256 = async (text) => b64url(await crypto.subtle.digest('SHA-256', enc.encode(text)));

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: ITERATIONS }, key, 256);
  return b64url(bits);
}

export async function hashPassword(password) {
  const salt = randomToken(16);
  return `${salt}.${await derive(password, salt)}`;
}

export async function verifyPassword(password, stored) {
  // Unknown accounts still cost one derivation, so timing does not reveal them.
  // Accounts made on the games site store an unsalted SHA-256 in hex. They are left as they are
  // while that site still signs people in against the same rows.
  if (/^[0-9a-f]{64}$/.test(stored || '')) {
    const digest = await crypto.subtle.digest('SHA-256', enc.encode(password));
    return safeEqual([...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''), stored);
  }
  const [salt, hash] = (stored || 'x.x').split('.');
  return safeEqual(await derive(password, salt), hash);
}
