---
prerequisites:
  - 0zg1/261210-signing-in-the-host
---

[access-jwt]: <https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/>
[diy/0zg1/261210-signing-in-the-host]: <../../0zg1/261210-signing-in-the-host/README.md>
[host]: <../../../glossary/host.md>

# Trust Cloudflare Access

Let Cloudflare Access sign in the *host*[~][host] as an alternative to the
Google login from *Sign In the Host*[~][diy/0zg1/261210-signing-in-the-host].
The host protects only the dashboard and login paths with an Access
application. Booking pages and `/api/*` stay public.

## Verify the assertion

When both `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` are set,
*validate*[~][access-jwt] the `Cf-Access-Jwt-Assertion` header as an RS256
JWT signed by a key from `https://<team-domain>/cdn-cgi/access/certs`.
Refetch the keys once before rejecting an unknown key ID. Require issuer
`https://<team-domain>`, audience `CF_ACCESS_AUD`, an unexpired token, and an
email equal to `ADMIN_EMAIL`. Then start a session as for the Google login,
creating the host on first sign-in. Ignore the header when either setting is
missing.

Access proves identity only. The host still connects Google from the
dashboard to read calendars.

## Try it

1. With both settings, open `/dashboard` through Access and arrive signed in
   without a Google prompt.
2. Remove `CF_ACCESS_AUD`. The header is ignored and the Google login returns.
3. Alter one byte of the assertion's signature; it is rejected.
