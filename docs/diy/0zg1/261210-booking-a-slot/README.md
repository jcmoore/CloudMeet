---
prerequisites:
  - 0zg0/261210-publishing-weekly-hours
---

[booking]: <../../../glossary/booking.md>
[bookings]: <../../../bookings.md>
[busy-time]: <../../../glossary/busy-time.md>
[diy/0zg0/261210-publishing-weekly-hours]: <../../0zg0/261210-publishing-weekly-hours/README.md>
[host-date]: <../../../glossary/host-date.md>
[slot]: <../../../glossary/slot.md>

# Book a Slot

Let an attendee choose a *slot*[~][slot] from
*Publish Weekly Hours*[~][diy/0zg0/261210-publishing-weekly-hours] and
confirm a *booking*[~][booking] with their name, email, and optional notes.
Accept it through the *bookings endpoint*[~][bookings], then show the meeting
time in the attendee's timezone.

## Validate on the server

Never trust the page's view of availability. Find the
*host date*[~][host-date] of the requested start, regenerate that day's slots,
and accept the request only when one starts at exactly that instant. Confirmed
bookings are *busy time*[~][busy-time]: a slot that conflicts with one is no
longer offered. Answer 409 otherwise so the page can reload its slots.

## Try it

Continue with the New York host and `intro` at `2026-03-01T00:00Z`.

1. Book `2026-03-08T13:00:00.000Z` for `Ada Lovelace <ada@example.com>`.
   Expect 200 and a booking ID.
2. Request that day again. The `13:30Z` slot now conflicts, leaving `14:00Z`,
   `14:30Z`, and `15:00Z`.
3. Book `13:00Z` again, then `13:15Z`. Both answer 409: one is taken and
   the other was never a slot start.

## Current implementation limits

Validation and insertion are separate steps, so two simultaneous requests for
the same slot can both succeed.
