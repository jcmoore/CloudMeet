---
prerequisites:
  - 0zg2/261210-reading-busy-calendars
---

[bookings]: <../../../bookings.md>
[diy/0zg2/261210-reading-busy-calendars]: <../../0zg2/261210-reading-busy-calendars/README.md>
[google-events-insert]: <https://developers.google.com/calendar/api/v3/reference/events/insert>
[host]: <../../../glossary/host.md>
[invite-calendar]: <../../../glossary/invite-calendar.md>

# Send Calendar Invites

Make Google the *invite calendar*[~][invite-calendar] for every booking. With
the calendar access from
*Read Busy Calendars*[~][diy/0zg2/261210-reading-busy-calendars], put each
confirmed meeting on the *host's*[~][host] primary calendar and invite the
attendee.

## Create the event

After the slot is validated, *insert an event*[~][google-events-insert]
titled `<event type name> with <attendee name>`, with the event description,
the attendee's name and email, and their notes in its description. Add the
attendee as a guest, request a Google Meet conference with a fresh request
ID, and pass `sendUpdates=all` so that Google emails the invitation. Save the
event ID and Meet link with the booking.

Extend the *bookings response*[~][bookings] with `meetingUrl` (or `null`)
and `meetingType: "google_meet"`, and show the link on the confirmation. If
the event cannot be created, log the error and still confirm the booking
without a link.

## Try it

1. Book a slot. The host's calendar shows the event with a Meet link, the
   attendee receives Google's invitation, and the response carries the same link.
2. Request that day's slots again. Nothing new conflicts, since the booking
   already blocked the time.
3. Revoke the app's Google access and book again. Expect 200 with
   `meetingUrl: null`.
