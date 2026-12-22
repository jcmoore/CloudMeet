---
prerequisites:
  - 0zg3/261210-sending-calendar-invites
---

[busy-time]: <../../../glossary/busy-time.md>
[calendar-view]: <https://learn.microsoft.com/en-us/graph/api/user-list-calendarview>
[diy/0zg3/261210-sending-calendar-invites]: <../../0zg3/261210-sending-calendar-invites/README.md>
[event-type]: <../../../glossary/event-type.md>
[host]: <../../../glossary/host.md>
[invite-calendar]: <../../../glossary/invite-calendar.md>

# Connect Outlook

When `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET` are set, let the
*host*[~][host] connect and disconnect an Outlook calendar from the dashboard
beside Google. The host may use Google alone, Outlook alone, or both.

## Connect

Use the Microsoft identity platform's `common` endpoint with scopes
`offline_access Calendars.ReadWrite User.Read`, redirecting to
`${APP_URL}/auth/outlook/callback`. Protect `state` and encrypt the refresh
token as for Google.

## Read busy time

List *calendar view*[~][calendar-view] events over the queried range,
following `@odata.nextLink` for at most 20 pages and only to Microsoft Graph
over HTTPS. Every event is *busy time*[~][busy-time] except those shown as
`free` or `workingElsewhere`, so out-of-office and tentative time block slots.

A global setting and each *event type*[~][event-type] choose which calendars
block time: `google`, `outlook`, or `both` (the default). Skip a provider that
is not connected or fails, as for Google.

## Choose the invite calendar

A global default and each event type choose the
*invite calendar*[~][invite-calendar]: `google` (the default) or `outlook`.
Only that calendar creates the event. An Outlook event invites the attendee
and requests a Teams meeting; the response reports `meetingType: "teams"`
with its join URL. Fall back to Google, as in
*Send Calendar Invites*[~][diy/0zg3/261210-sending-calendar-invites], when
Outlook is chosen but not configured or not connected.

## Try it

1. Connect Outlook and set an out-of-office block on a day with hours. Its
   slots disappear with the default `both`, and return with `google`.
2. Make Outlook the invite calendar for `intro` and book it. Only Outlook
   gets an event, with a Teams link.
3. Disconnect Outlook and book again. Google sends the invite.
