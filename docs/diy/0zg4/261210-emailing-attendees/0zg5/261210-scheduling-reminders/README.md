---
prerequisites:
  - 0zg4/261210-emailing-attendees
---

[booking]: <../../../../../glossary/booking.md>
[diy/0zg4/261210-emailing-attendees]: <../../README.md>
[scheduled-email]: <../../../../../glossary/scheduled-email.md>

# Schedule Reminders

Remind attendees 24 hours and 1 hour before each meeting, using the delivery
and templates from *Email Attendees*[~][diy/0zg4/261210-emailing-attendees].
Add `reminder_24h` and `reminder_1h` to the **Emails** page.

## Queue

When a *booking*[~][booking] is confirmed, queue a pending
*scheduled email*[~][scheduled-email] for each enabled reminder type whose
send time is still in the future.

## Send

Deploy a separate cron Worker that calls `GET /api/cron/send-reminders` every
five minutes with `Authorization: Bearer <CRON_SECRET>`. The endpoint fails
closed: 503 when `CRON_SECRET` is unset and 401 on a mismatch, compared in
constant time. Never read the secret from the query string.

Process due pending emails for confirmed bookings. Cancel one whose meeting
has started or whose type is now disabled. Mark it sent after delivery, or
failed with the error message when delivery fails or is not configured.
Return the counts.

## Try it

1. Book a slot two hours ahead. Only the 1-hour reminder is queued.
2. Call the endpoint without the secret (401), then with it before and after
   the send time. The reminder is sent once.
3. Disable `reminder_1h` before a queued reminder is due. It is cancelled
   with the reason `Template disabled`.

## Current implementation limits

The schema also accepts a `reminder_30m` type, but nothing queues it yet.
