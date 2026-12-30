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

```bash
npx wrangler d1 create multiport-login   # put the printed id in wrangler.jsonc
npx wrangler d1 execute multiport-login --remote --file=schema.sql
npx wrangler deploy
```

## Connect an app

Register it at `/developers`, then:

1. Send the user to
   `/oauth/authorize?response_type=code&client_id=ID&redirect_uri=URI&scope=profile%20email&state=RANDOM&code_challenge=CHALLENGE&code_challenge_method=S256`
2. POST to `/oauth/token` with `grant_type=authorization_code`, `code`, `redirect_uri`,
   `client_id`, `code_verifier` (and `client_secret` for server apps).
3. GET `/oauth/userinfo` with `Authorization: Bearer ACCESS_TOKEN`.

Your app must check that the returned `state` matches the one it sent.

## Not included yet

Add these before real users rely on it:

- Email verification (`email_verified` is always `false`, so don't link accounts by email)
- Password reset and two-factor sign in
- OpenID Connect `id_token` (this is OAuth 2.0 with a userinfo endpoint)
- Cleanup of expired sessions, codes and tokens
- Stronger abuse protection: sign-in limits are per IP and email address
