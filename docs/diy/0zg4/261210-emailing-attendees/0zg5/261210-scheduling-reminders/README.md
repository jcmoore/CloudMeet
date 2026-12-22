---
prerequisites:
  - 0zg4/261210-emailing-attendees
---

[booking]: <../../../../../glossary/booking.md>
[diy/0zg4/261210-emailing-attendees]: <../../README.md>
[r2-conditional]: <https://developers.cloudflare.com/r2/api/workers/workers-api-reference/#conditional-operations>
[reminder-gate]: <../../../../../glossary/reminder-gate.md>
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

## Let the database sleep

Skip the database on runs where nothing can be due. A scale-to-zero database
such as Neon suspends after five idle minutes, so a five-minute poll that
always queries keeps it awake for good. Keep a
*reminder gate*[~][reminder-gate] as one object in strongly consistent object
storage with atomic *conditional writes*[~][r2-conditional], such as
Cloudflare R2:

```jsonl
{"dirty":true,"nonce":"<uuid>","at":"<iso>"}
{"dirty":false,"nextDue":"<iso or null>","checkedAt":"<iso>"}
```

- Before queuing reminders, write the dirty form unconditionally and wait for
  it. The fresh nonce gives every mark a new ETag, since ETags hash the content.
- On each run, read the gate and its ETag. Return without querying while it
  is clean, `nextDue` is ahead, and `checkedAt` is less than 24 hours old.
- Otherwise process due reminders, then write the clean form only if the
  ETag still matches. `nextDue` is the earliest pending reminder on a
  confirmed booking, or `null`. A failed condition leaves the gate dirty for
  the next run.
- Query when the gate is missing, unreadable, or malformed. Create a missing
  gate dirty, and do not mark it clean on that run, because a writer may have
  marked it in between.
- Cancelling reminders leaves the gate alone; a stale `nextDue` costs one
  extra check.

A store that checks the ETag and writes in separate steps can overwrite a
concurrent dirty mark, so a reminder queued then would wait for the 24-hour
check.

## Try it

1. Deploy with nothing pending. The first run creates a dirty gate and the
   second stores `nextDue: null`; later runs leave the database idle.
2. Book a slot two hours ahead. Only the 1-hour reminder is queued, and the
   gate turns dirty.
3. Call the endpoint without the secret (401), then with it before and after
   the send time. The first call stores the send time as `nextDue`, calls
   before it skip the database, and the reminder is sent once.
4. Disable `reminder_1h` before a queued reminder is due. It is cancelled
   with the reason `Template disabled`.

## Current implementation limits

The schema also accepts a `reminder_30m` type, but nothing queues it yet.
