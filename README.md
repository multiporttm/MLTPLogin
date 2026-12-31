# Multiport Login

"Sign in with Multiport": a small OAuth 2.0 authorization server with its own sign-in pages,
running on Cloudflare Workers and D1.

## What's in it

- Two-step sign in, account creation, sign out
- Consent screen, and an account page to remove an app's access
- Developer page to register apps (`/developers`)
- Authorization code flow with PKCE, rotating refresh tokens, revocation, userinfo, discovery

## Run locally

```bash
npm install
npm run dev      # http://localhost:8787
npm test         # end-to-end check of the whole flow
```

## Deploy

Served at https://oauth.multiportllc.com. It shares the `multiport-games-db` D1 database, so
Multiport Games accounts work here. It only adds `login_*` tables.

```bash
npx wrangler d1 execute multiport-games-db --remote --file=schema.sql
npx wrangler deploy
```

Signing up and signing in are confirmed by an emailed link. Set the Resend key once; until then the sign-up page
sends people to the games site.

```bash
npx wrangler secret put RESEND_API_KEY
```

## Moving Multiport Games over

- The games site's own login still reads the same rows, so existing password hashes are not rewritten.
- Accounts created here use a stronger hash and can't sign in through the old games login.
- The games site also offers Google sign-in and account deletion; this service has neither yet.
- Once the old login is gone, upgrade older password hashes on each successful sign-in.

## Add a sign-in link to a site

Open `/developers`, enter the page to come back to, and copy the link. No registration needed.

Links back to `games.multiportllc.com` also show a "Subscribe to the newsletter" tick box.
If ticked, the return address gets `&multiport_newsletter=1`, and `/connect/verify` answers with
`"newsletter": true`. Trust that answer, not the address. The games site sends the emails.

## Connect an app (full OAuth 2.0)

Register it at `/developers`, then:

1. Send the user to
   `/oauth/authorize?response_type=code&client_id=ID&redirect_uri=URI&scope=profile%20email&state=RANDOM&code_challenge=CHALLENGE&code_challenge_method=S256`
2. POST to `/oauth/token` with `grant_type=authorization_code`, `code`, `redirect_uri`,
   `client_id`, `code_verifier` (and `client_secret` for server apps).
3. GET `/oauth/userinfo` with `Authorization: Bearer ACCESS_TOKEN`.

Your app must check that the returned `state` matches the one it sent.

## Not included yet

- Password reset and two-factor sign in
- OpenID Connect `id_token` (this is OAuth 2.0 with a userinfo endpoint)
- Cleanup of expired sessions, codes and tokens
- `email_verified` is always `false`, because older accounts in the shared table may be unverified
