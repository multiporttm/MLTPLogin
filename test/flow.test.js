// End-to-end test: starts the Worker locally (real runtime, local D1) and drives the whole flow.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { createServer } from 'node:http';

const PORT = 8799;
const BASE = `http://localhost:${PORT}`;
const STATE = '.wrangler/test-state';
const wrangler = 'node_modules/.bin/wrangler';

rmSync(STATE, { recursive: true, force: true });
execFileSync(wrangler, ['d1', 'execute', 'multiport-games-db', '--local', '--persist-to', STATE, '--file=schema.sql'], { stdio: 'ignore' });
// An account as the games site stores it: unsalted SHA-256, signs in by username.
const legacyHash = createHash('sha256').update('oldpass').digest('hex');
execFileSync(wrangler, ['d1', 'execute', 'multiport-games-db', '--local', '--persist-to', STATE,
  `--command=INSERT INTO users (username, email, password_hash, created_at) VALUES ('Player1', 'player@example.com', '${legacyHash}', 1)`], { stdio: 'ignore' });

// Stand-in for the email service.
let mail;
const mailServer = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => { mail = JSON.parse(body); res.end('{}'); });
}).listen(PORT + 1, '127.0.0.1');

// Stand-in for the human check: only the token "human" passes.
const humanServer = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => res.end(JSON.stringify({ success: new URLSearchParams(body).get('response') === 'human' })));
}).listen(PORT + 2, '127.0.0.1');

const server = spawn(wrangler, ['dev', '--port', String(PORT), '--persist-to', STATE, '--local-upstream', `localhost:${PORT}`,
  '--var', 'TURNSTILE_SECRET:test', '--var', `TURNSTILE_URL:http://127.0.0.1:${PORT + 2}`,
  '--var', 'RESEND_API_KEY:test', '--var', `RESEND_URL:http://127.0.0.1:${PORT + 1}`], { stdio: 'ignore', detached: true });

const jar = {};
async function call(path, { form, headers = {}, cookies = true } = {}) {
  // Every form passes the human check unless a test says otherwise.
  if (form && !path.startsWith('/oauth/')) form = { 'cf-turnstile-response': 'human', ...form };
  const res = await fetch(BASE + path, {
    method: form ? 'POST' : 'GET',
    body: form && new URLSearchParams(form),
    redirect: 'manual',
    headers: { ...(cookies && { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }), ...headers },
  });
  if (cookies) {
    for (const c of res.headers.getSetCookie()) {
      const [k, v] = c.split(';')[0].split('=');
      jar[k] = v;
    }
  }
  const text = await res.text();
  return { status: res.status, text, location: res.headers.get('location'), json: () => JSON.parse(text) };
}
const api = (path, form, headers) => call(path, { form, headers, cookies: false });
/** Opens the emailed link, then presses its button. */
async function follow(csrf, extra) {
  const link = new URL(mail.text.match(/https?:\S+\/verify\?token=\S+/)[0]);
  assert.equal(link.origin, BASE);
  assert.match(mail.html, /<a href="[^"]*\/verify\?token=/);
  for (let i = 0; i < 2; i++) assert.equal((await call(link.pathname + link.search)).status, 200, 'opening does not use it up');
  const form = { csrf, token: link.searchParams.get('token'), ...extra };
  const done = await call('/verify', { form });
  if (done.status === 303) assert.equal((await call('/verify', { form })).status, 400, 'link is single use');
  return done;
}
/** Password step, then the emailed link. */
async function signIn(form) {
  const res = await call('/signin', { form: { step: 'password', ...form } });
  assert.equal(res.status, 200, 'password accepted');
  assert.equal(res.location, null, 'no session before the link');
  return follow(form.csrf);
}

try {
  for (let i = 0; ; i++) {
    try { await fetch(`${BASE}/styles.css`); break; } catch (err) {
      if (i > 100) throw err;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  await call('/signup');
  const csrf = jar.csrf;
  const account = { csrf, username: 'test_user', email: 'test@example.com', password: 'correct horse battery' };

  assert.equal((await call('/signup', { form: { ...account, csrf: 'wrong' } })).status, 403, 'bad CSRF token');
  assert.equal((await call('/signup', { form: account, headers: { origin: 'https://evil.example' } })).status, 403, 'foreign origin');
  let res = await call('/signup', { form: { ...account, username: '<b>' } });
  assert.equal(res.status, 400, 'bad username');
  for (const [path, form] of [['/signup', account], ['/signin', { csrf, step: 'password', email: 'player1', password: 'oldpass' }]]) {
    res = await call(path, { form: { ...form, 'cf-turnstile-response': 'bot' } });
    assert.equal(res.status, 400, `${path} needs the human check`);
    assert.match(res.text, /class="cf-turnstile"/);
  }
  res = await call('/signup', { form: { ...account, next: '//evil.example' } });
  assert.equal((await follow(csrf, { password: 'not the password' })).status, 400, 'sign-up link needs the password');
  assert.doesNotMatch(mail.html, /change your password/);
  res = await follow(csrf, { password: account.password });
  assert.equal(res.location, '/account', 'account created, open redirect blocked');
  assert.match((await call('/account')).text, /test_user/);
  assert.equal((await call('/signup', { form: { ...account, username: 'PLAYER1', email: 'new@example.com' } })).status, 409);

  const register = async (extra) => (await call('/developers', {
    form: { csrf, name: 'Demo', redirect_uris: 'https://app.example/cb', ...extra },
  })).text;
  const pick = (page, id) => page.match(new RegExp(`id="${id}">([^<]+)<`))?.[1];
  const page = await register({});
  const id = pick(page, 'client-id');
  const secret = pick(page, 'client-secret');
  assert.ok(id && secret);
  assert.match(await register({ redirect_uris: 'http://evil.example/cb' }), /must use https/);

  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const params = { response_type: 'code', client_id: id, redirect_uri: 'https://app.example/cb',
    scope: 'profile email', state: 'xyz', code_challenge: challenge, code_challenge_method: 'S256' };
  const authorize = `/oauth/authorize?${new URLSearchParams(params)}`;

  assert.equal((await call(`/oauth/authorize?${new URLSearchParams({ ...params, redirect_uri: 'https://evil.example/cb' })}`)).status, 400);
  assert.match((await call(authorize)).text, /wants access/);
  res = await call('/oauth/authorize', { form: { ...params, csrf, decision: 'deny' } });
  assert.equal(new URL(res.location).searchParams.get('error'), 'access_denied');

  res = await call('/oauth/authorize', { form: { ...params, csrf, decision: 'allow' } });
  const target = new URL(res.location);
  assert.equal(target.searchParams.get('state'), 'xyz');
  const code = target.searchParams.get('code');

  const exchange = { grant_type: 'authorization_code', code, redirect_uri: params.redirect_uri,
    client_id: id, client_secret: secret, code_verifier: verifier };
  assert.equal((await api('/oauth/token', { ...exchange, client_secret: 'nope' })).status, 401);
  const tokens = (await api('/oauth/token', exchange)).json();
  assert.ok(tokens.access_token && tokens.refresh_token);
  assert.equal((await api('/oauth/token', exchange)).json().error, 'invalid_grant', 'code is single use');

  const bearer = { authorization: `Bearer ${tokens.access_token}` };
  const info = (await api('/oauth/userinfo', undefined, bearer)).json();
  assert.equal(info.email, 'test@example.com');
  assert.equal(info.email_verified, false);

  const refresh = { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: id, client_secret: secret };
  const renewed = (await api('/oauth/token', refresh)).json();
  assert.ok(renewed.access_token);
  assert.equal((await api('/oauth/token', refresh)).status, 400, 'refresh token rotates');

  res = await call(authorize);
  assert.equal(res.status, 303, 'consent is remembered');

  await call('/account/revoke', { form: { csrf, client_id: id } });
  assert.equal((await api('/oauth/userinfo', undefined, bearer)).status, 401, 'revoked');

  // Public client: PKCE is mandatory.
  const publicId = pick(await register({ public: '1' }), 'client-id');
  res = await call(`/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: publicId, redirect_uri: params.redirect_uri })}`);
  assert.equal(new URL(res.location).searchParams.get('error'), 'invalid_request');

  await call('/signout', { form: { csrf, next: '/signin' } });
  const signin = { csrf, email: account.email, step: 'password' };
  assert.equal((await call('/signin', { form: { ...signin, password: 'wrong password' } })).status, 401);
  res = await signIn({ ...signin, password: account.password, next: authorize });
  assert.equal(res.location, authorize, 'returns to the OAuth request after sign-in');
  await call('/signout', { form: { csrf, next: '/signin' } });
  for (const who of ['player1', 'PLAYER@example.com']) {
    res = await signIn({ csrf, email: who, password: 'oldpass' });
    assert.equal(mail.to[0], 'player@example.com');
    assert.equal(res.location, '/account', `games account signs in as ${who}`);
  }

  // The sign-in email warns and links to the password page; the sign-up one does not.
  assert.match(mail.html, /\/account\/password/);
  const change = { csrf, current: 'oldpass', password: 'a brand new password' };
  assert.equal((await call('/account/password', { form: { ...change, current: 'nope' } })).status, 400);
  assert.equal((await call('/account/password', { form: change })).location, '/account');
  await call('/signout', { form: { csrf, next: '/signin' } });
  assert.equal((await call('/signin', { form: { csrf, step: 'password', email: 'player1', password: 'oldpass' } })).status, 401, 'old password is gone');
  assert.equal((await signIn({ csrf, email: 'player1', password: change.password })).location, '/account');
  await call('/signout', { form: { csrf, next: '/signin' } });

  for (let i = 0; i < 10; i++) res = await call('/signin', { form: { ...signin, password: 'wrong password' } });
  assert.equal(res.status, 429, 'rate limited');

  // "Sign in with Multiport" link: public developers page, consent, one-time code.
  const back = 'https://site.example/welcome?x=1';
  const dev = await api(`/developers?${new URLSearchParams({ url: back })}`);
  assert.equal(dev.status, 200);
  assert.match(dev.text, /connect\?url=https%3A%2F%2Fsite\.example/);
  assert.equal((await api('/developers?url=javascript%3Aalert(1)')).status, 400);
  const connect = `/connect?${new URLSearchParams({ url: back })}`;
  assert.match((await api(connect)).location, /^\/signin\?next=/);
  await signIn({ csrf, email: 'player1', password: 'a brand new password' });
  assert.match((await call(connect)).text, /site\.example/);
  res = await call('/connect', { form: { csrf, url: back, decision: 'allow' } });
  const linkCode = new URL(res.location).searchParams.get('multiport_code');
  const check = (s) => api(`/connect/verify?${new URLSearchParams({ site: s, code: linkCode })}`);
  assert.equal((await check('https://other.example')).status, 400, 'code is tied to its site');
  assert.equal((await check('https://site.example')).json().username, 'Player1');
  assert.equal((await check('https://site.example')).status, 400, 'code is single use');

  // Newsletter tick box: only for the games site, off unless ticked.
  assert.doesNotMatch((await call(connect)).text, /name="newsletter"/);
  const games = 'https://games.multiportllc.com/';
  assert.match((await call(`/connect?${new URLSearchParams({ url: games })}`)).text, /name="newsletter"/);
  for (const ticked of [false, true]) {
    res = await call('/connect', { form: { csrf, url: games, decision: 'allow', ...(ticked && { newsletter: '1' }) } });
    const query = new URL(res.location).searchParams;
    assert.equal(query.get('multiport_newsletter'), ticked ? '1' : null);
    const info = (await api(`/connect/verify?${new URLSearchParams({ site: 'https://games.multiportllc.com', code: query.get('multiport_code') })}`)).json();
    assert.equal(info.newsletter, ticked ? true : undefined);
  }

  console.log('All flow checks passed');
} finally {
  process.kill(-server.pid);
  mailServer.close();
  humanServer.close();
}
