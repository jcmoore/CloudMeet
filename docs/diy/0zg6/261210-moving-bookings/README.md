---
prerequisites:
  - 0zg4/261210-emailing-attendees/0zg5/261210-scheduling-reminders
---

[booking]: <../../../glossary/booking.md>
[bookings]: <../../../bookings.md>
[diy/0zg4/261210-emailing-attendees/0zg5/261210-scheduling-reminders]: <../../0zg4/261210-emailing-attendees/0zg5/261210-scheduling-reminders/README.md>
[host]: <../../../glossary/host.md>
[host-date]: <../../../glossary/host-date.md>
[invite-calendar]: <../../../glossary/invite-calendar.md>
[scheduled-email]: <../../../glossary/scheduled-email.md>

# Move Bookings

Let attendees reschedule or cancel their own *bookings*[~][booking] and let
the *host*[~][host] cancel any of them. Add links to `/reschedule/<bookingId>`
and `/cancel/<bookingId>` to the confirmation; the booking ID is the
attendee's only credential, so never list bookings publicly.

## Reschedule

The reschedule page shows the current time and the booking calendar.
`POST /api/bookings/reschedule` takes `bookingId`, `newStartTime`, and the
attendee's `timezone`, for a future booking that is not cancelled. Validate
it like a *new booking*[~][bookings] and rate-limit it the same way, except
that the booking and its own calendar event do not block the new time.

Replace the event on the *invite calendar*[~][invite-calendar] with one at
the new time and keep the attendee's details. Cancel the booking's pending
*scheduled emails*[~][scheduled-email] before moving it, then queue new
reminders as in
*Schedule Reminders*[~][diy/0zg4/261210-emailing-attendees/0zg5/261210-scheduling-reminders].
Clear cached availability for both *host dates*[~][host-date]. Send a
`reschedule` email, not a cancellation, and notify the host.

## Cancel

The attendee cancels from their link with an optional reason. The host
cancels from the dashboard bookings list with an optional message, through a
signed-in endpoint that checks ownership. Either way, delete the calendar
event (a calendar failure does not block cancellation), and record the
`canceled` status, time, actor (`host` or `attendee`), and reason. Cancel
pending scheduled emails and send a `cancellation` email when enabled.
Cancelling twice answers 400.

## Try it

1. Move a booking from `10:00` to `11:00`. The old slot returns, the calendar
   shows only the new event, and the reminders follow the new time.
2. Move it to an adjacent slot that overlaps its own old time. It succeeds.
3. Cancel as the attendee with a reason. The event is deleted, no reminder
   is sent, and the host's list shows who cancelled.

## Current implementation limits

The attendee's cancel page deletes only Google events, so an Outlook invite
survives that path.
