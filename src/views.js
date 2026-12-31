export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const e = escapeHtml;

export const SCOPES = {
  profile: 'See your username',
  email: 'See your email address',
};

const hidden = (fields) => Object.entries(fields)
  .map(([k, v]) => `<input type="hidden" name="${e(k)}" value="${e(v)}">`).join('');

const widget = (siteKey) => siteKey
  ? `<div class="cf-turnstile" data-sitekey="${e(siteKey)}" data-theme="light" data-size="flexible"></div>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>` : '';

const alert = (message) => message ? `<p class="alert" role="alert">${e(message)}</p>` : '';

// Keep these true: check the Multiport sites before changing a number.
const FACTS = [
  'Multiport Games has 200 free games you can play right in your browser.',
  'Multiport Fonts has more than 3,000 fonts to download.',
  'Multiport is built and maintained by one independent developer.',
];

const facts = `<aside class="facts">
<h2>Did you know?</h2>
<ul>${FACTS.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>
</aside>`;

function layout(title, body, { wide = false, aside = false } = {}) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)} · Multiport</title>
<link rel="icon" href="/favicon.ico">
<link rel="icon" type="image/svg+xml" href="/icon.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/styles.css">
</head>
<body>
<main class="${wide ? 'wide' : ''}">
<section class="card">
<a class="brand" href="/"><img src="/icon.svg" alt="" width="32" height="32">Multiport</a>
${body}</section>
${aside ? facts : ''}
</main>
<footer><a href="https://multiportllc.com">© Multiport</a><a href="https://multiportllc.com/privacy.html">Privacy</a><a href="https://multiportllc.com/terms.html">Terms</a><a href="/developers">Developers</a><a href="/account">Your account</a></footer>
</body>
</html>`;
}

export const emailPage = ({ csrf, next, error }) => layout('Sign in', `
<h1>Sign in</h1>
<p class="sub">New user? <a href="/signup?next=${encodeURIComponent(next)}">Create an account</a></p>
${alert(error)}
<form method="post" action="/signin">
  ${hidden({ csrf, next, step: 'email' })}
  <label for="email">Email or username</label>
  <input id="email" name="email" autocomplete="username" autocapitalize="none" maxlength="254" required autofocus>
  <div class="actions"><button>Continue</button></div>
</form>`, { aside: true });

export const passwordPage = ({ csrf, next, email, error, siteKey }) => layout('Enter your password', `
<h1>Enter your password</h1>
<p class="chip">${e(email)} <a href="/signin?next=${encodeURIComponent(next)}">Edit</a></p>
${alert(error)}
<form method="post" action="/signin">
  ${hidden({ csrf, next, email, step: 'password' })}
  <input value="${e(email)}" autocomplete="username" hidden readonly>
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
  ${widget(siteKey)}
  <div class="actions"><button>Continue</button></div>
</form>`, { aside: true });

export const signupPage = ({ csrf, next, error, email = '', username = '', siteKey }) => layout('Create an account', `
<h1>Create an account</h1>
<p class="sub">Already have an account? <a href="/signin?next=${encodeURIComponent(next)}">Sign in</a></p>
${alert(error)}
<form method="post" action="/signup">
  ${hidden({ csrf, next })}
  <label for="username">Username</label>
  <input id="username" name="username" value="${e(username)}" autocomplete="username" autocapitalize="none" minlength="3" maxlength="20" required autofocus>
  <label for="email">Email address</label>
  <input id="email" name="email" type="email" value="${e(email)}" autocomplete="email" maxlength="254" required>
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" required>
  <p class="hint">At least 10 characters.</p>
  ${widget(siteKey)}
  <div class="actions"><button>Continue</button></div>
</form>`, { aside: true });

export const sentPage = ({ next, to }) => layout('Check your email', `
<h1>Check your email</h1>
<p>We sent a link to <strong>${e(to)}</strong>. Open it to continue. You will be signed in on the browser where you open it.</p>
<p class="hint">The link works for 15 minutes. Check your spam folder if you don’t see it.</p>
<p class="sub"><a href="/signin?next=${encodeURIComponent(next)}">Start again</a></p>`, { aside: true });

export const confirmPage = ({ csrf, token, kind, error }) => layout(kind === 'signup' ? 'Finish your account' : 'Sign in', `
<h1>${kind === 'signup' ? 'Finish your account' : 'Finish signing in'}</h1>
${alert(error)}
<form method="post" action="/verify">
  ${hidden({ csrf, token })}
  ${kind === 'signup' ? `<label for="password">Enter the password you chose</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>` : '<p class="sub">Press the button to sign in on this browser.</p>'}
  <div class="actions"><button>${kind === 'signup' ? 'Create account' : 'Sign in'}</button></div>
</form>`, { aside: true });

export const signupElsewherePage = () => layout('Create an account', `
<h1>Create an account</h1>
<p>New accounts are created on Multiport Games for now. You can use the same account here.</p>
<p><a href="https://games.multiportllc.com/signup.html">Create your account</a> · <a href="/signin">Sign in</a></p>`, { aside: true });

export const consentPage = ({ csrf, client, user, scopes, params }) => layout('Allow access', `
<h1>${e(client.name)} wants access to your Multiport account</h1>
<p class="chip">${e(user.email)}</p>
<p>This will allow <strong>${e(client.name)}</strong> to:</p>
<ul class="scopes">${scopes.map((s) => `<li>${e(SCOPES[s])}</li>`).join('')}</ul>
<p class="hint">You will be sent to <strong>${e(new URL(params.redirect_uri).host)}</strong>.
Allow only if you trust this app. You can remove access at any time.</p>
<form method="post" action="/oauth/authorize">
  ${hidden({ ...params, csrf })}
  <div class="actions">
    <button class="secondary" name="decision" value="deny">Cancel</button>
    <button name="decision" value="allow">Allow</button>
  </div>
</form>
<form method="post" action="/signout">
  ${hidden({ csrf, next: `/oauth/authorize?${new URLSearchParams(params)}` })}
  <button class="link">Use another account</button>
</form>`);

export const accountPage = ({ csrf, user, apps }) => layout('Your account', `
<h1>Hi, ${e(user.username)}</h1>
<p class="chip">${e(user.email)}</p>
<h2>Apps with access</h2>
${apps.length ? apps.map((a) => `
<form class="row" method="post" action="/account/revoke">
  ${hidden({ csrf, client_id: a.id })}
  <div><strong>${e(a.name)}</strong><span class="hint">${a.scope.split(' ').map((s) => e(SCOPES[s])).join(', ')}</span></div>
  <button class="secondary">Remove access</button>
</form>`).join('') : '<p class="hint">No apps yet.</p>'}
<p><a href="/account/password">Change password</a></p>
<form method="post" action="/signout">
  ${hidden({ csrf, next: '/signin' })}
  <div class="actions"><button class="secondary">Sign out</button></div>
</form>`, { wide: true });

export const passwordChangePage = ({ csrf, error }) => layout('Change password', `
<h1>Change your password</h1>
<p class="sub">This signs you out everywhere else.</p>
${alert(error)}
<form method="post" action="/account/password">
  ${hidden({ csrf })}
  <label for="current">Current password</label>
  <input id="current" name="current" type="password" autocomplete="current-password" required autofocus>
  <label for="password">New password</label>
  <input id="password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" required>
  <p class="hint">At least 10 characters. The new password works here, but not on the older Multiport Games sign-in.</p>
  <div class="actions"><button>Change password</button></div>
</form>`);

export const developersPage = ({ csrf, origin, user, url = '', link, site, clients = [], created, error }) => layout('Developers', `
<h1>Add “Sign in with Multiport”</h1>
<p class="sub">Enter the page people should come back to. No account or setup needed.</p>
${alert(error)}
<form method="get" action="/developers">
  <label for="url">Your page’s address</label>
  <input id="url" name="url" type="url" value="${e(url)}" placeholder="https://example.com/welcome" maxlength="500" required>
  <div class="actions"><button>Get my link</button></div>
</form>
${link ? `<h2>1. Put this on your site</h2>
<pre id="snippet">${e(`<a href="${link}">Sign in with Multiport</a>`)}</pre>
<p class="hint">Or just the link:</p>
<pre id="link">${e(link)}</pre>
<h2>2. See who signed in</h2>
<p>People come back to your page with <code>?multiport_code=…</code> added. Trade it, once, for their username:</p>
<pre>${e(`const code = new URLSearchParams(location.search).get('multiport_code');
if (code) {
  const res = await fetch('${origin}/connect/verify?site=${encodeURIComponent(site)}&code=' + encodeURIComponent(code));
  if (res.ok) console.log((await res.json()).username);
}`)}</pre>
<p class="hint">If the sign-in protects anything private, make this request from your server, not the browser.</p>` : ''}
<details${created || clients.length || error && user ? ' open' : ''}>
<summary>Advanced: full OAuth 2.0</summary>
${!user ? '<p><a href="/signin?next=%2Fdevelopers">Sign in</a> to register an OAuth app.</p>' : `
${created ? `<div class="notice">
  <strong>${e(created.name)} is registered.</strong>
  <p>Client ID<br><code id="client-id">${e(created.id)}</code></p>
  ${created.secret ? `<p>Client secret (shown only once)<br><code id="client-secret">${e(created.secret)}</code></p>` : '<p>Public client: use PKCE. There is no secret.</p>'}
</div>` : ''}
${clients.map((c) => `
<form class="row" method="post" action="/developers/delete">
  ${hidden({ csrf, client_id: c.id })}
  <div><strong>${e(c.name)}</strong><code>${e(c.id)}</code><span class="hint">${e(c.redirect_uris)}</span></div>
  <button class="secondary">Delete</button>
</form>`).join('')}
<h2>Register an app</h2>
<form method="post" action="/developers">
  ${hidden({ csrf })}
  <label for="name">App name</label>
  <input id="name" name="name" maxlength="60" required>
  <label for="redirect_uris">Redirect URIs, one per line</label>
  <textarea id="redirect_uris" name="redirect_uris" rows="3" placeholder="https://example.com/callback" required></textarea>
  <label class="check"><input type="checkbox" name="public" value="1"> Browser or mobile app (no client secret)</label>
  <div class="actions"><button>Register app</button></div>
</form>`}
</details>`, { wide: true });

export const connectPage = ({ csrf, user, url, host, newsletter }) => layout('Sign in', `
<h1>Sign in to ${e(host)}</h1>
<p class="chip">${e(user.username)}</p>
<p><strong>${e(host)}</strong> will see your Multiport username. Continue only if you trust this site.</p>
<form method="post" action="/connect">
  ${hidden({ csrf, url })}
  ${newsletter ? '<label class="check"><input type="checkbox" name="newsletter" value="1"> Subscribe to the newsletter</label>' : ''}
  <div class="actions">
    <button class="secondary" name="decision" value="deny">Cancel</button>
    <button name="decision" value="allow">Continue</button>
  </div>
</form>
<form method="post" action="/signout">
  ${hidden({ csrf, next: `/connect?${new URLSearchParams({ url })}` })}
  <button class="link">Use another account</button>
</form>`);

export const errorPage = (title, message) => layout(title, `<h1>${e(title)}</h1><p>${e(message)}</p>`);
