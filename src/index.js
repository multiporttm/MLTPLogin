import { html, redirect, json, cookieJar } from './http.js';
import { now, randomToken, sha256, safeEqual, hashPassword, verifyPassword } from './security.js';
import * as views from './views.js';
import * as oauth from './oauth.js';
import { sendLink } from './email.js';
import { isHuman } from './human.js';

const SESSION_TTL = 14 * 86400;
const AUTH_PARAMS = ['response_type', 'client_id', 'redirect_uri', 'scope', 'state', 'code_challenge', 'code_challenge_method'];

// Sign-in links back to this site get a newsletter tick box. The site itself sends the emails.
const NEWSLETTER_ORIGIN = 'https://games.multiportllc.com';

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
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
    `INSERT INTO login_attempts (key, count, reset_at) VALUES (?1, 1, ?2)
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

async function route(request, env) {
  const db = env.DB;
  const siteKey = env.TURNSTILE_SECRET ? env.TURNSTILE_SITE_KEY : undefined;
  const url = new URL(request.url);
  const { pathname, origin } = url;
  const method = request.method;

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: {
      'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST' } });
  }
  if (pathname === '/.well-known/oauth-authorization-server') return oauth.metadata(origin);
  if (pathname === '/oauth/token' && method === 'POST') return oauth.token(request, db);
  if (pathname === '/oauth/revoke' && method === 'POST') return oauth.revoke(request, db);
  if (pathname === '/oauth/userinfo') return oauth.userinfo(request, db);
  // Trades the code from a "Sign in with Multiport" link for the username, once.
  if (pathname === '/connect/verify') {
    const row = await db.prepare('DELETE FROM login_codes WHERE hash = ? AND client_id = ? RETURNING user_id, scope, expires_at')
      .bind(await sha256(url.searchParams.get('code') || ''), `link:${url.searchParams.get('site')}`).first();
    const who = row && row.expires_at >= now()
      && await db.prepare('SELECT id, username FROM users WHERE id = ?').bind(row.user_id).first();
    return who
      ? json({ sub: String(who.id), username: who.username, ...(row.scope === 'newsletter' && { newsletter: true }) })
      : json({ error: 'invalid_code' }, 400);
  }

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
    `SELECT u.id, u.username, u.email FROM login_sessions s JOIN users u ON u.id = s.user_id
     WHERE s.hash = ? AND s.expires_at > ?`).bind(await sha256(sessionToken), now()).first() : null;

  const startSession = async (userId, next) => {
    const value = randomToken();
    await db.prepare('INSERT INTO login_sessions (hash, user_id, expires_at) VALUES (?, ?, ?)')
      .bind(await sha256(value), userId, now() + SESSION_TTL).run();
    return redirect(next, [jar.set('session', value, SESSION_TTL)]);
  };
  const emailLink = async (to, { kind, user_id = null, email = null, username = null, password_hash = null, next }) => {
    const token = randomToken();
    await db.prepare('INSERT INTO login_links (hash, kind, user_id, email, username, password_hash, next, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(await sha256(token), kind, user_id, email, username, password_hash, next, now() + 900).run();
    return sendLink(env, to, kind, `${origin}/verify?token=${token}`);
  };
  const signInFirst = () => redirect(`/signin?next=${encodeURIComponent(pathname + url.search)}`, cookies);
  const ip = request.headers.get('cf-connecting-ip') || 'local';

  if (pathname === '/' && method === 'GET') return redirect(user ? '/account' : '/signin', cookies);

  if (pathname === '/signin') {
    const next = localPath((form || url.searchParams).get('next'), origin);
    if (method === 'GET') return page(views.emailPage({ csrf, next }));
    // "email" holds whatever was typed: an email address or a games username.
    const email = (form.get('email') || '').trim().slice(0, 254);
    if (!email) return page(views.emailPage({ csrf, next, error: 'Enter your email or username.' }), 400);
    // The password step is shown for anything typed, so it does not reveal who has an account.
    if (form.get('step') !== 'password') return page(views.passwordPage({ siteKey, csrf, next, email }));
    if (await rateLimited(db, `signin:${ip}:${email.toLowerCase()}`, 10, 900) || await rateLimited(db, `signin:${ip}`, 50, 900)) {
      return page(views.passwordPage({ siteKey, csrf, next, email, error: 'Too many attempts. Try again in 15 minutes.' }), 429);
    }
    if (!(await isHuman(env, form.get('cf-turnstile-response'), ip))) {
      return page(views.passwordPage({ siteKey, csrf, next, email, error: 'Please complete the “verify you are human” check.' }), 400);
    }
    const found = await db.prepare(
      `SELECT id, email, password_hash FROM users WHERE email = ?1 COLLATE NOCASE OR username = ?1 COLLATE NOCASE
       ORDER BY (email = ?1 COLLATE NOCASE) DESC LIMIT 1`).bind(email).first();
    if (!(await verifyPassword(form.get('password') || '', found?.password_hash)) || !found) {
      return page(views.passwordPage({ siteKey, csrf, next, email, error: 'Incorrect email, username or password.' }), 401);
    }
    // Without the email service (local development) the password alone signs in.
    if (!env.RESEND_API_KEY) return startSession(found.id, next);
    if (await rateLimited(db, `code:${found.id}`, 5, 900)) {
      return page(views.passwordPage({ siteKey, csrf, next, email, error: 'Too many codes requested. Try again in 15 minutes.' }), 429);
    }
    if (!(await emailLink(found.email, { kind: 'signin', user_id: found.id, next }))) {
      return page(views.passwordPage({ siteKey, csrf, next, email, error: 'The email could not be sent. Try again later.' }), 502);
    }
    // The address is not shown: whoever typed the password may only know the username.
    return page(views.sentPage({ next, to: 'your account’s email address' }));
  }

  if (pathname === '/signup') {
    const next = localPath((form || url.searchParams).get('next'), origin);
    if (!env.RESEND_API_KEY) return page(views.signupElsewherePage());
    if (method === 'GET') return page(views.signupPage({ siteKey, csrf, next }));
    const username = (form.get('username') || '').trim();
    const email = (form.get('email') || '').trim().toLowerCase();
    const password = form.get('password') || '';
    const again = (error, status = 400) => page(views.signupPage({ siteKey, csrf, next, username, email, error }), status);
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return again('Use 3 to 20 letters, numbers or underscores.');
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return again('Enter a valid email address.');
    if (password.length < 10 || password.length > 200) return again('Use a password of 10 to 200 characters.');
    if (await rateLimited(db, `signup:${ip}`, 10, 3600) || await rateLimited(db, `signup:${email}`, 3, 3600)) {
      return again('Too many attempts. Try again later.', 429);
    }
    if (!(await isHuman(env, form.get('cf-turnstile-response'), ip))) return again('Please complete the “verify you are human” check.');
    const taken = await db.prepare('SELECT 1 FROM users WHERE email = ?1 COLLATE NOCASE OR username = ?2 COLLATE NOCASE')
      .bind(email, username).first();
    if (taken) return again('That username or email is already registered.', 409);
    const sent = await emailLink(email, { kind: 'signup', email, username, password_hash: await hashPassword(password), next });
    if (!sent) return again('The email could not be sent. Try again later.', 502);
    return page(views.sentPage({ next, to: email }));
  }

  // Opening the link changes nothing (mail scanners open links); the button does.
  if (pathname === '/verify') {
    const token = (form || url.searchParams).get('token') || '';
    const hash = await sha256(token);
    const row = await db.prepare('SELECT * FROM login_links WHERE hash = ? AND expires_at > ?').bind(hash, now()).first();
    const gone = () => page(views.errorPage('This link has expired', 'Go to the sign-in page and start again.'), 400);
    if (!row) return gone();
    if (method === 'GET') return page(views.confirmPage({ csrf, token, kind: row.kind }));
    // A sign-up link only finishes for someone who also knows the password chosen for it.
    if (row.kind === 'signup') {
      const again = (error, status) => page(views.confirmPage({ csrf, token, kind: row.kind, error }), status);
      if (await rateLimited(db, `verify:${hash}`, 10, 900)) return again('Too many attempts. Start again later.', 429);
      if (!(await verifyPassword(form.get('password') || '', row.password_hash))) return again('That is not the password you chose.', 400);
    }
    // Deleting first means a link cannot be used twice.
    if (!(await db.prepare('DELETE FROM login_links WHERE hash = ? RETURNING hash').bind(hash).first())) return gone();
    if (row.kind === 'signin') return startSession(row.user_id, row.next);
    const inserted = await db.prepare(
      'INSERT INTO users (username, email, password_hash, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id')
      .bind(row.username, row.email, row.password_hash, Date.now()).first();
    if (!inserted) return page(views.errorPage('Account not created', 'That username or email is already registered.'), 409);
    return startSession(inserted.id, row.next);
  }

  if (pathname === '/signout' && method === 'POST') {
    if (sessionToken) await db.prepare('DELETE FROM login_sessions WHERE hash = ?').bind(await sha256(sessionToken)).run();
    const next = localPath(form.get('next'), origin);
    const target = next.startsWith('/signin') ? next : `/signin?next=${encodeURIComponent(next)}`;
    return redirect(target, [jar.set('session', '', 0)]);
  }

  if (pathname === '/connect') {
    let target;
    const wanted = (form || url.searchParams).get('url') || '';
    if (wanted.length <= 500 && validRedirectUri(wanted)) target = new URL(wanted);
    if (!target) return page(views.errorPage('This link doesn’t work', 'The return address must be an https page.'), 400);
    target.searchParams.delete('multiport_code');
    target.searchParams.delete('multiport_newsletter');
    const newsletter = target.origin === NEWSLETTER_ORIGIN;
    if (!user) return signInFirst();
    if (method === 'GET') return page(views.connectPage({ csrf, user, url: wanted, host: target.host, newsletter }));
    if (form.get('decision') === 'allow') {
      const code = randomToken();
      const subscribe = newsletter && form.get('newsletter') === '1';
      await db.prepare('INSERT INTO login_codes (hash, client_id, user_id, redirect_uri, scope, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(await sha256(code), `link:${target.origin}`, user.id, target.toString(), subscribe ? 'newsletter' : 'profile', now() + 600).run();
      target.searchParams.set('multiport_code', code);
      if (subscribe) target.searchParams.set('multiport_newsletter', '1');
    }
    return redirect(target.toString(), cookies);
  }

  if (pathname === '/oauth/authorize') {
    const source = form || url.searchParams;
    const params = Object.fromEntries(AUTH_PARAMS.filter((k) => source.get(k)).map((k) => [k, source.get(k)]));
    const client = await db.prepare('SELECT * FROM login_clients WHERE id = ?').bind(params.client_id || '').first();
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

    const grant = await db.prepare('SELECT scope FROM login_grants WHERE user_id = ? AND client_id = ?')
      .bind(user.id, client.id).first();
    const granted = grant ? grant.scope.split(' ') : [];
    // Public clients cannot prove who they are, so they are asked about every time.
    const remembered = client.secret_hash && url.searchParams.get('prompt') !== 'consent'
      && scopes.every((s) => granted.includes(s));

    if (method === 'GET' && !remembered) return page(views.consentPage({ csrf, client, user, scopes, params }));
    if (method === 'POST' && form.get('decision') !== 'allow') return back({ error: 'access_denied' });

    const code = randomToken();
    await db.batch([
      db.prepare(`INSERT INTO login_grants (user_id, client_id, scope) VALUES (?, ?, ?)
                  ON CONFLICT(user_id, client_id) DO UPDATE SET scope = excluded.scope`)
        .bind(user.id, client.id, [...new Set([...granted, ...scopes])].join(' ')),
      db.prepare('INSERT INTO login_codes (hash, client_id, user_id, redirect_uri, scope, challenge, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(await sha256(code), client.id, user.id, params.redirect_uri, scopes.join(' '), params.code_challenge || null, now() + 600),
    ]);
    return back({ code });
  }

  if (pathname === '/account' && method === 'GET') {
    if (!user) return signInFirst();
    const { results } = await db.prepare(
      'SELECT c.id, c.name, g.scope FROM login_grants g JOIN login_clients c ON c.id = g.client_id WHERE g.user_id = ?')
      .bind(user.id).all();
    return page(views.accountPage({ csrf, user, apps: results }));
  }

  if (pathname === '/account/password') {
    if (!user) return signInFirst();
    if (method === 'GET') return page(views.passwordChangePage({ csrf }));
    const again = (error, status = 400) => page(views.passwordChangePage({ csrf, error }), status);
    const password = form.get('password') || '';
    if (password.length < 10 || password.length > 200) return again('Use a password of 10 to 200 characters.');
    if (await rateLimited(db, `change:${user.id}`, 10, 900)) return again('Too many attempts. Try again in 15 minutes.', 429);
    const { password_hash: stored } = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first();
    if (!(await verifyPassword(form.get('current') || '', stored))) return again('Your current password is not right.');
    // Whoever knew the old password loses every way in: sessions, pending links and app tokens.
    await db.batch([
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(password), user.id),
      db.prepare('DELETE FROM login_sessions WHERE user_id = ? AND hash != ?').bind(user.id, await sha256(sessionToken)),
      db.prepare('DELETE FROM login_links WHERE user_id = ?').bind(user.id),
      db.prepare('DELETE FROM login_codes WHERE user_id = ?').bind(user.id),
      db.prepare('DELETE FROM login_tokens WHERE user_id = ?').bind(user.id),
    ]);
    return redirect('/account', cookies);
  }

  if (pathname === '/account/revoke' && method === 'POST') {
    if (!user) return signInFirst();
    await db.batch(['login_grants', 'login_codes', 'login_tokens'].map((table) =>
      db.prepare(`DELETE FROM ${table} WHERE user_id = ? AND client_id = ?`).bind(user.id, form.get('client_id') || '')));
    return redirect('/account', cookies);
  }

  if (pathname === '/developers') {
    if (!user && method === 'POST') return signInFirst();
    let created;
    let error;
    if (method === 'POST') {
      const name = (form.get('name') || '').trim();
      const uris = (form.get('redirect_uris') || '').split(/\s+/).filter(Boolean);
      const { count } = await db.prepare('SELECT COUNT(*) AS count FROM login_clients WHERE owner_id = ?').bind(user.id).first();
      if (!name || name.length > 60) error = 'Enter an app name of up to 60 characters.';
      else if (!uris.length || uris.length > 10 || !uris.every(validRedirectUri)) {
        error = 'Redirect URIs must use https (http is allowed for localhost) and have no #fragment.';
      } else if (count >= 20) error = 'You can register up to 20 apps.';
      else {
        const id = randomToken(16);
        const secret = form.get('public') ? null : randomToken();
        await db.prepare('INSERT INTO login_clients (id, owner_id, name, secret_hash, redirect_uris) VALUES (?, ?, ?, ?, ?)')
          .bind(id, user.id, name, secret && await sha256(secret), uris.join('\n')).run();
        created = { id, secret, name };
      }
    }
    const results = user
      ? (await db.prepare('SELECT * FROM login_clients WHERE owner_id = ?').bind(user.id).all()).results : [];
    const wanted = (url.searchParams.get('url') || '').trim();
    let link;
    let site;
    if (wanted) {
      if (wanted.length <= 500 && validRedirectUri(wanted)) {
        link = `${origin}/connect?${new URLSearchParams({ url: wanted })}`;
        site = new URL(wanted).origin;
      } else error = 'Use a full https address (http is allowed for localhost) with no #fragment.';
    }
    return page(views.developersPage({ csrf, origin, user, url: wanted, link, site, clients: results, created, error }), error ? 400 : 200);
  }

  if (pathname === '/developers/delete' && method === 'POST') {
    if (!user) return signInFirst();
    const id = form.get('client_id') || '';
    const owned = await db.prepare('DELETE FROM login_clients WHERE id = ? AND owner_id = ? RETURNING id').bind(id, user.id).first();
    if (owned) {
      await db.batch(['login_grants', 'login_codes', 'login_tokens'].map((table) =>
        db.prepare(`DELETE FROM ${table} WHERE client_id = ?`).bind(id)));
    }
    return redirect('/developers', cookies);
  }

  return page(views.errorPage('Page not found', 'There is nothing at this address.'), 404);
}
