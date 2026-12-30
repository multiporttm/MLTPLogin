// Machine-to-machine endpoints: token, revoke, userinfo, discovery.
import { json } from './http.js';
import { now, randomToken, sha256, safeEqual } from './security.js';

const ACCESS_TTL = 3600;
const REFRESH_TTL = 30 * 86400;

const fail = (error, status = 400, extra) => json({ error }, status, extra);

async function authenticateClient(request, form, db) {
  let id = form.get('client_id');
  let secret = form.get('client_secret');
  const basic = request.headers.get('authorization')?.match(/^Basic (.+)$/i);
  if (basic) {
    try {
      [id, secret] = atob(basic[1]).split(':').map(decodeURIComponent);
    } catch {
      return null;
    }
  }
  if (!id) return null;
  const client = await db.prepare('SELECT * FROM login_clients WHERE id = ?').bind(id).first();
  if (!client) return null;
  if (client.secret_hash && !(secret && safeEqual(await sha256(secret), client.secret_hash))) return null;
  return client;
}

async function issueTokens(db, { client_id, user_id, scope }) {
  const access = randomToken();
  const refresh = randomToken();
  const insert = db.prepare('INSERT INTO login_tokens (hash, kind, client_id, user_id, scope, expires_at) VALUES (?, ?, ?, ?, ?, ?)');
  await db.batch([
    insert.bind(await sha256(access), 'access', client_id, user_id, scope, now() + ACCESS_TTL),
    insert.bind(await sha256(refresh), 'refresh', client_id, user_id, scope, now() + REFRESH_TTL),
  ]);
  return json({ access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh, scope });
}

export async function token(request, db) {
  const form = new URLSearchParams(await request.text());
  const client = await authenticateClient(request, form, db);
  if (!client) return fail('invalid_client', 401);

  const grantType = form.get('grant_type');
  if (grantType === 'authorization_code') {
    // DELETE ... RETURNING makes each code usable exactly once.
    const code = await db.prepare('DELETE FROM login_codes WHERE hash = ? AND client_id = ? RETURNING *')
      .bind(await sha256(form.get('code') || ''), client.id).first();
    if (!code || code.expires_at < now() || code.redirect_uri !== form.get('redirect_uri')) return fail('invalid_grant');
    const verifier = form.get('code_verifier');
    if (code.challenge) {
      if (!verifier || !safeEqual(await sha256(verifier), code.challenge)) return fail('invalid_grant');
    } else if (verifier) {
      return fail('invalid_grant');
    }
    return issueTokens(db, code);
  }

  if (grantType === 'refresh_token') {
    // Refresh tokens rotate: the old one is consumed here.
    const old = await db.prepare("DELETE FROM login_tokens WHERE hash = ? AND client_id = ? AND kind = 'refresh' RETURNING *")
      .bind(await sha256(form.get('refresh_token') || ''), client.id).first();
    if (!old || old.expires_at < now()) return fail('invalid_grant');
    return issueTokens(db, old);
  }

  return fail('unsupported_grant_type');
}

export async function revoke(request, db) {
  const form = new URLSearchParams(await request.text());
  const client = await authenticateClient(request, form, db);
  if (!client) return fail('invalid_client', 401);
  await db.prepare('DELETE FROM login_tokens WHERE hash = ? AND client_id = ?')
    .bind(await sha256(form.get('token') || ''), client.id).run();
  return json({});
}

export async function userinfo(request, db) {
  const bearer = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  const row = bearer && await db.prepare(
    `SELECT t.scope, u.id, u.username, u.email FROM login_tokens t JOIN users u ON u.id = t.user_id
     WHERE t.hash = ? AND t.kind = 'access' AND t.expires_at > ?`).bind(await sha256(bearer), now()).first();
  if (!row) return fail('invalid_token', 401, { 'www-authenticate': 'Bearer error="invalid_token"' });
  const scopes = row.scope.split(' ');
  return json({
    sub: String(row.id),
    ...(scopes.includes('profile') && { name: row.username, preferred_username: row.username }),
    // Not every account in the shared table has a verified address, so clients must not link accounts by email.
    ...(scopes.includes('email') && { email: row.email, email_verified: false }),
  });
}

export const metadata = (origin) => json({
  issuer: origin,
  authorization_endpoint: `${origin}/oauth/authorize`,
  token_endpoint: `${origin}/oauth/token`,
  revocation_endpoint: `${origin}/oauth/revoke`,
  userinfo_endpoint: `${origin}/oauth/userinfo`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
  scopes_supported: ['profile', 'email'],
});
