---
prerequisites: []
---

[availability]: <../../../availability.md>
[event-type]: <../../../glossary/event-type.md>
[host]: <../../../glossary/host.md>
[host-date]: <../../../glossary/host-date.md>
[slot]: <../../../glossary/slot.md>
[weekly-hours]: <../../../glossary/weekly-hours.md>

# Publish Weekly Hours

Publish a booking page for one *host*[~][host] that runs entirely on
Cloudflare's free tier: a Worker serving pages and JSON, backed by a D1
database. Store the host's IANA timezone, *weekly hours*[~][weekly-hours],
and *event types*[~][event-type]. `/<slug>` shows an active event type's
name, duration, and description beside a month calendar; choosing a day
lists its free *slots*[~][slot]. Inactive event types are not offered.

## Generate slots

Serve the day and month *availability endpoints*[~][availability]. Calendar
days are *host dates*[~][host-date], so the host's weekday decides which hours
apply. Show slot times in the attendee's browser timezone, with a selector to
change it, and lay the calendar and slot list out for touch on a narrow
screen.

## Try it

Pin the clock to `2026-03-01T00:00Z`. Seed a host in `America/New_York` with
Sunday hours `09:00`–`12:00` and an active 60-minute event type with the slug
`intro`.

1. Request `/api/availability?event=intro&date=2026-03-08`. Clocks spring
   forward that morning, so the window is `13:00Z`–`16:00Z`. Expect five
   slots starting every 30 minutes from `13:00Z` to `15:00Z`, each an hour long.
2. Request `/api/availability/month?event=intro&month=2026-03`. Expect every
   Sunday of the month: `2026-03-01`, `08`, `15`, `22`, and `29`.
3. Deactivate `intro`. Both requests now answer 404 and `/intro` shows no
   calendar.
4. Move the host to `Pacific/Kiritimati` (UTC+14) with Monday hours
   `09:00`–`10:00` and a 30-minute event type. With the clock at
   `2026-12-01T00:00Z`, host date `2026-12-14` offers `2026-12-13T19:00Z` and
   `19:30Z`, on the previous UTC date.
