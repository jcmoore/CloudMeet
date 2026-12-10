---
prerequisites:
  - 0zg2/261210-reading-busy-calendars
---

[availability]: <../../../availability.md>
[booking-window]: <../../../glossary/booking-window.md>
[buffer]: <../../../glossary/buffer.md>
[busy-time]: <../../../glossary/busy-time.md>
[diy/0zg2/261210-reading-busy-calendars]: <../../0zg2/261210-reading-busy-calendars/README.md>
[event-type]: <../../../glossary/event-type.md>
[minimum-notice]: <../../../glossary/minimum-notice.md>
[weekly-hours]: <../../../glossary/weekly-hours.md>

# Tailor Event Types

Give each *event type*[~][event-type] optional booking rules in a **Booking
Rules** section of its dashboard page. An empty field follows the default.
Apply the rules to the day and month *availability*[~][availability]
responses and to booking validation alike.

| Rule | Range | Empty means |
|------|-------|-------------|
| *Buffer*[~][buffer] | 0–240 minutes | 0 |
| *Minimum notice*[~][minimum-notice] | 0–129600 minutes (90 days) | none |
| *Booking window*[~][booking-window] | 0–365 days | 60 days |
| Custom hours | per-weekday `HH:MM` windows, start before end | the global *weekly hours*[~][weekly-hours] |
| Google calendars | 1–100 calendars | the global selection from *Read Busy Calendars*[~][diy/0zg2/261210-reading-busy-calendars] |

Widen each *busy-time*[~][busy-time] range by the buffer on both sides. The
booking window replaces the fixed 60-day horizon, including the range of
dates that availability requests accept. Custom hours replace the global
schedule for that event type entirely. Read an unusable stored calendar
selection as empty.

## Try it

Give `intro` (60 minutes, hours `09:00`–`12:00`) a calendar event from
`10:00` to `10:30` host time on a future day.

1. Without a buffer, expect `09:00`, `10:30`, and `11:00`.
2. Set the buffer to 15 minutes. Busy time becomes `09:45`–`10:45`, leaving
   only `11:00`; booking `10:30` answers 409.
3. Set minimum notice to 1440 minutes. Tomorrow's slots before this time of
   day disappear.
4. Give `intro` custom Monday hours only. Its Sundays become unavailable while
   other event types keep the global schedule.
