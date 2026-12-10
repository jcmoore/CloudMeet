---
prerequisites:
  - 0zg1/261210-booking-a-slot
---

[bookings]: <../../../bookings.md>
[diy/0zg1/261210-booking-a-slot]: <../../0zg1/261210-booking-a-slot/README.md>
[host-date]: <../../../glossary/host-date.md>
[turnstile]: <https://developers.cloudflare.com/turnstile/get-started/server-side-validation/>

# Protect the Booking Page

Keep the public endpoints from *Book a Slot*[~][diy/0zg1/261210-booking-a-slot]
cheap and hard to abuse without adding an attendee login.

## Cache availability

Cache each availability response in Workers KV for five minutes, keyed by event
slug and date or month. After a booking, delete the entries for its
*host date*[~][host-date] and month. Serve cache hits before rate limiting.

## Limit request rates

Count requests per client in fixed windows, keyed by a short SHA-256 prefix of
the client IP; never store the raw address. Allow 60 availability requests a
minute and 10 booking attempts per 10 minutes, and answer excess requests with
429 and `Retry-After`. If KV fails, log it and let the request through.

## Verify Turnstile

When `TURNSTILE_SITE_KEY` is set, render a Turnstile widget with action
`booking` and send its token as `turnstileToken` with the
*booking request*[~][bookings]. When `TURNSTILE_SECRET_KEY` is set, fail
closed: answer 400 without a token, and 403 unless
*Siteverify*[~][turnstile] (given the client IP) reports success, action
`booking`, and a hostname from the comma-separated `TURNSTILE_HOSTNAMES`, or
else `APP_URL`'s host.

## Try it

1. Request the same day twice and confirm that the second response skips the
   database. Book a slot, request the day again, and confirm the booked slot
   is gone.
2. Send 11 booking attempts within 10 minutes; the 11th answers 429.
3. Set `TURNSTILE_SECRET_KEY` to Cloudflare's always-failing test secret
   `2x0000000000000000000000000000000AA`. Booking answers 403.
