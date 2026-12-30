// Cloudflare Turnstile. Without a secret (local development) the check is switched off.
export async function isHuman(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token || token.length > 2048) return false;
  // TURNSTILE_URL is only set by the tests.
  const res = await fetch(env.TURNSTILE_URL || 'https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }),
  });
  return res.ok && (await res.json()).success === true;
}
