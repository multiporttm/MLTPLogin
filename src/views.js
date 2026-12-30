export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const e = escapeHtml;

export const SCOPES = {
  profile: 'See your name',
  email: 'See your email address',
};

const hidden = (fields) => Object.entries(fields)
  .map(([k, v]) => `<input type="hidden" name="${e(k)}" value="${e(v)}">`).join('');

const alert = (message) => message ? `<p class="alert" role="alert">${e(message)}</p>` : '';

function layout(title, body, { wide = false } = {}) {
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
<a class="brand" href="/"><img src="/icon.svg" alt="" width="44" height="44">Multiport</a>
${body}</section>
</main>
<footer><a href="https://multiportllc.com">© Multiport</a><a href="https://multiportllc.com/privacy.html">Privacy</a><a href="https://multiportllc.com/terms.html">Terms</a><a href="/developers">Developers</a><a href="/account">Your account</a></footer>
</body>
</html>`;
}

export const emailPage = ({ csrf, next, error, email = '' }) => layout('Sign in', `
<h1>Sign in</h1>
<p class="sub">New user? <a href="/signup?next=${encodeURIComponent(next)}">Create an account</a></p>
${alert(error)}
<form method="post" action="/signin">
  ${hidden({ csrf, next, step: 'email' })}
  <label for="email">Email address</label>
  <input id="email" name="email" type="email" value="${e(email)}" autocomplete="username" required autofocus>
  <div class="actions"><button>Continue</button></div>
</form>`);

export const passwordPage = ({ csrf, next, email, error }) => layout('Enter your password', `
<h1>Enter your password</h1>
<p class="chip">${e(email)} <a href="/signin?next=${encodeURIComponent(next)}">Edit</a></p>
${alert(error)}
<form method="post" action="/signin">
  ${hidden({ csrf, next, email, step: 'password' })}
  <input type="email" value="${e(email)}" autocomplete="username" hidden readonly>
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
  <div class="actions"><button>Continue</button></div>
</form>`);

export const signupPage = ({ csrf, next, error, email = '', name = '' }) => layout('Create an account', `
<h1>Create an account</h1>
<p class="sub">Already have an account? <a href="/signin?next=${encodeURIComponent(next)}">Sign in</a></p>
${alert(error)}
<form method="post" action="/signup">
  ${hidden({ csrf, next })}
  <label for="name">Full name</label>
  <input id="name" name="name" value="${e(name)}" autocomplete="name" maxlength="100" required autofocus>
  <label for="email">Email address</label>
  <input id="email" name="email" type="email" value="${e(email)}" autocomplete="username" maxlength="254" required>
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" required>
  <p class="hint">At least 10 characters.</p>
  <div class="actions"><button>Create account</button></div>
</form>`);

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
<h1>Hi, ${e(user.name)}</h1>
<p class="chip">${e(user.email)}</p>
<h2>Apps with access</h2>
${apps.length ? apps.map((a) => `
<form class="row" method="post" action="/account/revoke">
  ${hidden({ csrf, client_id: a.id })}
  <div><strong>${e(a.name)}</strong><span class="hint">${a.scope.split(' ').map((s) => e(SCOPES[s])).join(', ')}</span></div>
  <button class="secondary">Remove access</button>
</form>`).join('') : '<p class="hint">No apps yet.</p>'}
<form method="post" action="/signout">
  ${hidden({ csrf, next: '/signin' })}
  <div class="actions"><button class="secondary">Sign out</button></div>
</form>`, { wide: true });

export const developersPage = ({ csrf, clients, created, error }) => layout('Developers', `
<h1>Your apps</h1>
<p class="sub">Register an app to add “Sign in with Multiport” to it.</p>
${alert(error)}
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
<h2>Register a new app</h2>
<form method="post" action="/developers">
  ${hidden({ csrf })}
  <label for="name">App name</label>
  <input id="name" name="name" maxlength="60" required>
  <label for="redirect_uris">Redirect URIs, one per line</label>
  <textarea id="redirect_uris" name="redirect_uris" rows="3" placeholder="https://example.com/callback" required></textarea>
  <label class="check"><input type="checkbox" name="public" value="1"> Browser or mobile app (no client secret)</label>
  <div class="actions"><button>Register app</button></div>
</form>`, { wide: true });

export const errorPage = (title, message) => layout(title, `<h1>${e(title)}</h1><p>${e(message)}</p>`);
