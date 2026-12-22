---
prerequisites:
  - 0zg0/261210-publishing-weekly-hours
---

[diy/0zg0/261210-publishing-weekly-hours]: <../../0zg0/261210-publishing-weekly-hours/README.md>
[event-type]: <../../../glossary/event-type.md>
[google-oauth]: <https://developers.google.com/identity/protocols/oauth2/web-server>
[host]: <../../../glossary/host.md>
[weekly-hours]: <../../../glossary/weekly-hours.md>

# Sign In the Host

Replace the seeded data from
*Publish Weekly Hours*[~][diy/0zg0/261210-publishing-weekly-hours] with a
dashboard. The *host*[~][host] creates, edits, and deactivates
*event types*[~][event-type], and sets their *weekly hours*[~][weekly-hours]
and timezone. Only the Google account named by `ADMIN_EMAIL` may sign in,
compared case-insensitively; create the host on first sign-in.

## Sign in with Google

Use the *Google OAuth web-server flow*[~][google-oauth] with offline access,
requesting the user's identity and the Google Calendar scope that later
milestones need. Redirect to `${APP_URL}/auth/callback`. Bind a random
`state` both to a ten-minute record in Workers KV and to an HttpOnly cookie
in the initiating browser; the callback consumes both and rejects a mismatch.
Trim `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `JWT_SECRET`: a trailing
newline otherwise loops the login without an error. Log the provider's status
and error code on failure, never a secret.

Encrypt the refresh token at rest with AES-256-GCM under a key derived from
`TOKEN_ENCRYPTION_KEY`, falling back to `JWT_SECRET`. Prefix ciphertext with
`enc:v1:` and read older plaintext values unchanged.

Keep the session in an HttpOnly, SameSite=Lax cookie, Secure over HTTPS, that
expires after seven days. Sign its payload with HMAC-SHA256 under
`JWT_SECRET` and compare signatures in constant time. Reject state-changing
requests to signed-in endpoints whose `Origin` matches neither the request
nor `APP_URL`. Send `X-Frame-Options: DENY`, `nosniff`, a strict referrer
policy, and HSTS over HTTPS.

## Report health

`GET /api/health` reports whether the database and KV respond and whether
each required setting is present and free of surrounding whitespace, without
revealing values. Answer 200 when every check passes and 503 otherwise, with
`Cache-Control: no-store`.

## Try it

1. Sign in as `ADMIN_EMAIL`, create the `intro` event type with Sunday hours,
   and confirm that its booking page matches the seeded version.
2. Sign out and try another Google account. Expect a refusal and no new host.
3. Start a login in one browser and finish it in another. The callback
   answers 400 because the state cookie is missing.
4. Add a trailing newline to `JWT_SECRET`. The health endpoint answers 503
   and names that setting.
