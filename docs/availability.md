[event-type]: <glossary/event-type.md>
[host]: <glossary/host.md>
[host-date]: <glossary/host-date.md>
[slot]: <glossary/slot.md>
[weekly-hours]: <glossary/weekly-hours.md>

# Availability

## Endpoints

`GET /api/availability?event=<slug>&date=<YYYY-MM-DD>` returns the
*slots*[~][slot] of one *host date*[~][host-date] in start order:

```json
{"slots":[{"start":"2026-03-08T13:00:00.000Z","end":"2026-03-08T14:00:00.000Z"}]}
```

`GET /api/availability/month?event=<slug>&month=<YYYY-MM>` returns the host
dates of that month, from today on, that have at least one slot:

```json
{"availableDates":["2026-03-01","2026-03-08"]}
```

Answer a missing parameter or a malformed date or month with 400, and an
unknown or inactive *event type*[~][event-type] with 404. Return an empty
result, without calendar lookups, for a date more than a day before now or
more than a day after the last bookable day.

## Slot generation

Take the *weekly hours*[~][weekly-hours] for the host date's weekday. Convert
each window's start and end from wall-clock time in the *host's*[~][host]
timezone to instants, using the offset in force at that instant. This must
hold on daylight-saving change days and for offsets beyond ±12 hours.

Starting at the window start, step by 30 minutes or the event duration,
whichever is shorter, and offer each start whose slot ends by the window end.
Drop starts that are in the past or more than 60 days ahead. Take the current
time as an input so that tests can pin it. Emit UTC ISO 8601 instants with
milliseconds. A month query may stop at each day's first slot.
