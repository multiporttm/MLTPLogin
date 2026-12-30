import { html, redirect, json, cookieJar } from './http.js';
import { now, randomToken, sha256, safeEqual, hashPassword, verifyPassword } from './security.js';
import * as views from './views.js';
import * as oauth from './oauth.js';
import css from './styles.js';

const SESSION_TTL = 14 * 86400;
const AUTH_PARAMS = ['response_type', 'client_id', 'redirect_uri', 'scope', 'state', 'code_challenge', 'code_challenge_method'];

export default {
  async fetch(request, env) {
    try {
      return await route(request, env.DB);
    } catch (err) {
      console.error(err);
      return html(views.errorPage('Something went wrong', 'Please try again.'), 500);
    }
  },
};

/** Only allow redirects back to this site after sign-in. */
function localPath(next, origin) {
  try {
    const url = new URL(next || '/account', origin);
    if (url.origin === origin) return url.pathname + url.search;
  } catch { /* fall through */ }
  return '/account';
}

/** Counts an attempt and reports whether the caller is over the limit. */
async function rateLimited(db, key, limit, windowSeconds) {
  const row = await db.prepare(
    `INSERT INTO attempts (key, count, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN reset_at < ?3 THEN 1 ELSE count + 1 END,
       reset_at = CASE WHEN reset_at < ?3 THEN ?2 ELSE reset_at END
     RETURNING count`).bind(key, now() + windowSeconds, now()).first();
  return row.count > limit;
}

function validRedirectUri(value) {
  try {
    const url = new URL(value);
    const loopback = ['localhost', '127.0.0.1'].includes(url.hostname);
    return !url.hash && !url.username && (url.protocol === 'https:' || (url.protocol === 'http:' && loopback));
  } catch {
    return false;
  }
}

async function route(request, db) {
  const url = new URL(request.url);
  const { pathname, origin } = url;
  const method = request.method;

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: {
      'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST' } });
  }
  if (pathname === '/styles.css') return new Response(css, { headers: { 'content-type': 'text/css' } });
  if (pathname === '/.well-known/oauth-authorization-server') return oauth.metadata(origin);
  if (pathname === '/oauth/token' && method === 'POST') return oauth.token(request, db);
  if (pathname === '/oauth/revoke' && method === 'POST') return oauth.revoke(request, db);
  if (pathname === '/oauth/userinfo') return oauth.userinfo(request, db);

  // Everything below is used from a browser, with cookies.
  const jar = cookieJar(request);
  const existingCsrf = jar.get('csrf');
  const csrf = existingCsrf || randomToken();
  const cookies = existingCsrf ? [] : [jar.set('csrf', csrf, SESSION_TTL)];
  const page = (body, status = 200) => html(body, status, cookies);

  let form = null;
  if (method === 'POST') {
    form = new URLSearchParams(await request.text());
    const sentOrigin = request.headers.get('origin');
    if ((sentOrigin && sentOrigin !== origin) || !safeEqual(form.get('csrf'), existingCsrf)) {
      return page(views.errorPage('Session expired', 'Go back, reload the page and try again.'), 403);
    }
  }

  const sessionToken = jar.get('session');
  const user = sessionToken ? await db.prepare(
    `SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.hash = ? AND s.expires_at > ?`).bind(await sha256(sessionToken), now()).first() : null;

  const startSession = async (userId, next) => {
    const value = randomToken();
    await db.prepare('INSERT INTO sessions (hash, user_id, expires_at) VALUES (?, ?, ?)')
      .bind(await sha256(value), userId, now() + SESSION_TTL).run();
    return redirect(next, [jar.set('session', value, SESSION_TTL)]);
  };
  const signInFirst = () => redirect(`/signin?next=${encodeURIComponent(pathname + url.search)}`, cookies);
  const ip = request.headers.get('cf-connecting-ip') || 'local';

  if (pathname === '/' && method === 'GET') return redirect(user ? '/account' : '/signin', cookies);

  if (pathname === '/signin') {
    const next = localPath((form || url.searchParams).get('next'), origin);
    if (method === 'GET') return page(views.emailPage({ csrf, next }));
    const email = (form.get('email') || '').trim().toLowerCase();
    if (!email) return page(views.emailPage({ csrf, next, error: 'Enter your email address.' }), 400);
    // The password step is shown for any address, so it does not reveal who has an account.
    if (form.get('step') !== 'password') return page(views.passwordPage({ csrf, next, email }));
    if (await rateLimited(db, `signin:${ip}:${email}`, 10, 900)) {
      return page(views.passwordPage({ csrf, next, email, error: 'Too many attempts. Try again in 15 minutes.' }), 429);
    }
    const found = await db.prepare('SELECT id, password FROM users WHERE email = ?').bind(email).first();
    if (!(await verifyPassword(form.get('password') || '', found?.password)) || !found) {
      return page(views.passwordPage({ csrf, next, email, error: 'Incorrect email or password.' }), 401);
    }
    return startSession(found.id, next);
  }

  if (pathname === '/signup') {
    const next = localPath((form || url.searchParams).get('next'), origin);
    if (method === 'GET') return page(views.signupPage({ csrf, next }));
    const name = (form.get('name') || '').trim();
    const email = (form.get('email') || '').trim().toLowerCase();
    const password = form.get('password') || '';
    const again = (error, status = 400) => page(views.signupPage({ csrf, next, name, email, error }), status);
    if (!name || name.length > 100) return again('Enter your name.');
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return again('Enter a valid email address.');
    if (password.length < 10 || password.length > 200) return again('Use a password of 10 to 200 characters.');
    if (await rateLimited(db, `signup:${ip}`, 10, 3600)) return again('Too many new accounts. Try again later.', 429);
    const id = crypto.randomUUID();
    const inserted = await db.prepare(
      'INSERT INTO users (id, email, name, password, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING')
      .bind(id, email, name, await hashPassword(password), now()).run();
    if (!inserted.meta.changes) return again('That email address cannot be used. Try signing in.');
    return startSession(id, next);
  }

  if (pathname === '/signout' && method === 'POST') {
    if (sessionToken) await db.prepare('DELETE FROM sessions WHERE hash = ?').bind(await sha256(sessionToken)).run();
    const next = localPath(form.get('next'), origin);
    const target = next.startsWith('/signin') ? next : `/signin?next=${encodeURIComponent(next)}`;
    return redirect(target, [jar.set('session', '', 0)]);
  }

  if (pathname === '/oauth/authorize') {
    const source = form || url.searchParams;
    const params = Object.fromEntries(AUTH_PARAMS.filter((k) => source.get(k)).map((k) => [k, source.get(k)]));
    const client = await db.prepare('SELECT * FROM clients WHERE id = ?').bind(params.client_id || '').first();
    // Never redirect to an address that is not registered for this client.
    if (!client || !client.redirect_uris.split('\n').includes(params.redirect_uri)) {
      return page(views.errorPage('This app can’t sign you in', 'Unknown client or redirect address.'), 400);
    }
    const back = (result) => {
      const target = new URL(params.redirect_uri);
      for (const [k, v] of Object.entries({ ...result, state: params.state, iss: origin })) {
        if (v) target.searchParams.set(k, v);
      }
      return redirect(target.toString(), cookies);
    };
    if (params.response_type !== 'code') return back({ error: 'unsupported_response_type' });
    const scopes = [...new Set((params.scope || 'profile email').split(' ').filter(Boolean))];
    if (scopes.some((s) => !Object.hasOwn(views.SCOPES, s))) return back({ error: 'invalid_scope' });
    if (params.code_challenge ? params.code_challenge_method !== 'S256' : !client.secret_hash) {
      return back({ error: 'invalid_request' });
    }
    if (!user) return signInFirst();

    const grant = await db.prepare('SELECT scope FROM grants WHERE user_id = ? AND client_id = ?')
      .bind(user.id, client.id).first();
    const granted = grant ? grant.scope.split(' ') : [];
    // Public clients cannot prove who they are, so they are asked about every time.
    const remembered = client.secret_hash && url.searchParams.get('prompt') !== 'consent'
      && scopes.every((s) => granted.includes(s));

    if (method === 'GET' && !remembered) return page(views.consentPage({ csrf, client, user, scopes, params }));
    if (method === 'POST' && form.get('decision') !== 'allow') return back({ error: 'access_denied' });

    const code = randomToken();
    await db.batch([
      db.prepare(`INSERT INTO grants (user_id, client_id, scope) VALUES (?, ?, ?)
                  ON CONFLICT(user_id, client_id) DO UPDATE SET scope = excluded.scope`)
        .bind(user.id, client.id, [...new Set([...granted, ...scopes])].join(' ')),
      db.prepare('INSERT INTO codes (hash, client_id, user_id, redirect_uri, scope, challenge, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(await sha256(code), client.id, user.id, params.redirect_uri, scopes.join(' '), params.code_challenge || null, now() + 600),
    ]);
    return back({ code });
  }

  if (pathname === '/account' && method === 'GET') {
    if (!user) return signInFirst();
    const { results } = await db.prepare(
      'SELECT c.id, c.name, g.scope FROM grants g JOIN clients c ON c.id = g.client_id WHERE g.user_id = ?')
      .bind(user.id).all();
    return page(views.accountPage({ csrf, user, apps: results }));
  }

  if (pathname === '/account/revoke' && method === 'POST') {
    if (!user) return signInFirst();
    await db.batch(['grants', 'codes', 'tokens'].map((table) =>
      db.prepare(`DELETE FROM ${table} WHERE user_id = ? AND client_id = ?`).bind(user.id, form.get('client_id') || '')));
    return redirect('/account', cookies);
  }

  if (pathname === '/developers') {
    if (!user) return signInFirst();
    let created;
    let error;
    if (method === 'POST') {
      const name = (form.get('name') || '').trim();
      const uris = (form.get('redirect_uris') || '').split(/\s+/).filter(Boolean);
      const { count } = await db.prepare('SELECT COUNT(*) AS count FROM clients WHERE owner_id = ?').bind(user.id).first();
      if (!name || name.length > 60) error = 'Enter an app name of up to 60 characters.';
      else if (!uris.length || uris.length > 10 || !uris.every(validRedirectUri)) {
        error = 'Redirect URIs must use https (http is allowed for localhost) and have no #fragment.';
      } else if (count >= 20) error = 'You can register up to 20 apps.';
      else {
        const id = randomToken(16);
        const secret = form.get('public') ? null : randomToken();
        await db.prepare('INSERT INTO clients (id, owner_id, name, secret_hash, redirect_uris) VALUES (?, ?, ?, ?, ?)')
          .bind(id, user.id, name, secret && await sha256(secret), uris.join('\n')).run();
        created = { id, secret, name };
      }
    }
    const { results } = await db.prepare('SELECT * FROM clients WHERE owner_id = ?').bind(user.id).all();
    return page(views.developersPage({ csrf, clients: results, created, error }), error ? 400 : 200);
  }

  if (pathname === '/developers/delete' && method === 'POST') {
    if (!user) return signInFirst();
    const id = form.get('client_id') || '';
    const owned = await db.prepare('DELETE FROM clients WHERE id = ? AND owner_id = ? RETURNING id').bind(id, user.id).first();
    if (owned) {
      await db.batch(['grants', 'codes', 'tokens'].map((table) =>
        db.prepare(`DELETE FROM ${table} WHERE client_id = ?`).bind(id)));
    }
    return redirect('/developers', cookies);
  }

  return page(views.errorPage('Page not found', 'There is nothing at this address.'), 404);
}
