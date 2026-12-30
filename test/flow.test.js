// End-to-end test: starts the Worker locally (real runtime, local D1) and drives the whole flow.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';

const PORT = 8799;
const BASE = `http://localhost:${PORT}`;
const STATE = '.wrangler/test-state';
const wrangler = 'node_modules/.bin/wrangler';

rmSync(STATE, { recursive: true, force: true });
execFileSync(wrangler, ['d1', 'execute', 'multiport-login', '--local', '--persist-to', STATE, '--file=schema.sql'], { stdio: 'ignore' });
const server = spawn(wrangler, ['dev', '--port', String(PORT), '--persist-to', STATE], { stdio: 'ignore', detached: true });

const jar = {};
async function call(path, { form, headers = {}, cookies = true } = {}) {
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

try {
  for (let i = 0; ; i++) {
    try { await fetch(`${BASE}/styles.css`); break; } catch (err) {
      if (i > 100) throw err;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  await call('/signup');
  const csrf = jar.csrf;
  const account = { csrf, name: 'Test <User>', email: 'test@example.com', password: 'correct horse battery' };

  assert.equal((await call('/signup', { form: { ...account, csrf: 'wrong' } })).status, 403, 'bad CSRF token');
  assert.equal((await call('/signup', { form: account, headers: { origin: 'https://evil.example' } })).status, 403, 'foreign origin');
  let res = await call('/signup', { form: { ...account, next: '//evil.example' } });
  assert.equal(res.location, '/account', 'open redirect blocked');
  assert.match((await call('/account')).text, /Test &lt;User&gt;/, 'name is escaped');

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
  res = await call('/signin', { form: { ...signin, password: account.password, next: authorize } });
  assert.equal(res.location, authorize, 'returns to the OAuth request after sign-in');
  for (let i = 0; i < 10; i++) res = await call('/signin', { form: { ...signin, password: 'wrong password' } });
  assert.equal(res.status, 429, 'rate limited');

  console.log('All flow checks passed');
} finally {
  process.kill(-server.pid);
}
