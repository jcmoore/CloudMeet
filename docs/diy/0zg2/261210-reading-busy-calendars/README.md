---
prerequisites:
  - 0zg1/261210-booking-a-slot
  - 0zg1/261210-signing-in-the-host
---

[busy-time]: <../../../glossary/busy-time.md>
[diy/0zg1/261210-booking-a-slot]: <../../0zg1/261210-booking-a-slot/README.md>
[diy/0zg1/261210-signing-in-the-host]: <../../0zg1/261210-signing-in-the-host/README.md>
[freebusy]: <https://developers.google.com/calendar/api/v3/reference/freebusy/query>
[host]: <../../../glossary/host.md>
[host-date]: <../../../glossary/host-date.md>

# Read Busy Calendars

Treat the *host's*[~][host] Google Calendar as *busy time*[~][busy-time], in
addition to the bookings from
*Book a Slot*[~][diy/0zg1/261210-booking-a-slot]. Use the refresh token from
*Sign In the Host*[~][diy/0zg1/261210-signing-in-the-host] to obtain access
tokens. Availability and booking validation must read the same busy time.

## Choose calendars

List the host's calendars in the dashboard and let them choose which ones
block time; with no choice, use all of them. Some calendars mark every event
free, such as subscribed team calendars. Let the host flag those so that each
of their non-cancelled events counts as busy.

## Read busy ranges

Query from one day before the requested *host date*[~][host-date] to two days
after, since host days do not align with UTC days. Use
*FreeBusy*[~][freebusy] for ordinary calendars. For flagged calendars, list
expanded single events and follow every page. An all-day event covers whole
days in the host's timezone. Merge overlapping ranges.

A calendar that fails to load is logged and skipped. A provider outage must
never take the booking page down.

## Try it

1. Add a 30-minute Google event at the start of a future day with hours.
   That day's slots that conflict with it disappear, and booking one of them
   answers 409.
2. Deselect that event's calendar in the dashboard. The slots return.
3. Mark an event free in a selected calendar. It blocks nothing until that
   calendar is flagged.
4. Revoke the app's Google access. The booking page still lists slots, using
   bookings alone.
