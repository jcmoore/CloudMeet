[availability]: <availability.md>
[bookings]: <bookings.md>
[diy/0zg0/261210-publishing-weekly-hours]: <diy/0zg0/261210-publishing-weekly-hours/README.md>
[diy/0zg1/261210-booking-a-slot]: <diy/0zg1/261210-booking-a-slot/README.md>
[diy/0zg1/261210-running-on-postgres]: <diy/0zg1/261210-running-on-postgres/README.md>
[diy/0zg1/261210-signing-in-the-host]: <diy/0zg1/261210-signing-in-the-host/README.md>
[diy/0zg2/261210-protecting-the-booking-page]: <diy/0zg2/261210-protecting-the-booking-page/README.md>
[diy/0zg2/261210-reading-busy-calendars]: <diy/0zg2/261210-reading-busy-calendars/README.md>
[diy/0zg2/261210-trusting-cloudflare-access]: <diy/0zg2/261210-trusting-cloudflare-access/README.md>
[diy/0zg3/261210-sending-calendar-invites]: <diy/0zg3/261210-sending-calendar-invites/README.md>
[diy/0zg3/261210-tailoring-event-types]: <diy/0zg3/261210-tailoring-event-types/README.md>
[diy/0zg4/261210-connecting-outlook]: <diy/0zg4/261210-connecting-outlook/README.md>
[diy/0zg4/261210-emailing-attendees]: <diy/0zg4/261210-emailing-attendees/README.md>
[diy/0zg4/261210-emailing-attendees/0zg5/261210-scheduling-reminders]: <diy/0zg4/261210-emailing-attendees/0zg5/261210-scheduling-reminders/README.md>
[diy/0zg6/261210-moving-bookings]: <diy/0zg6/261210-moving-bookings/README.md>
[diy/0zg6/261210-moving-bookings/0zg7/261210-proposing-new-times]: <diy/0zg6/261210-moving-bookings/0zg7/261210-proposing-new-times/README.md>
[host]: <glossary/host.md>
[slot]: <glossary/slot.md>

# CloudMeet

Build a meeting scheduler for one *host*[~][host] that runs on Cloudflare's
free tier. Attendees pick a *slot*[~][slot] from the host's weekly hours,
minus their calendar's busy time, and get a calendar invite with a meeting
link. The *availability*[~][availability] and *bookings*[~][bookings]
references describe the public API.

Each tutorial lists its prerequisites; branches at the same depth are
independent.

1. *Publish weekly hours*[~][diy/0zg0/261210-publishing-weekly-hours] as bookable slots in the host's timezone.
2. *Book a slot*[~][diy/0zg1/261210-booking-a-slot] with server-side validation.
   - *Protect the booking page*[~][diy/0zg2/261210-protecting-the-booking-page] with caching, rate limits, and Turnstile.
3. *Sign in the host*[~][diy/0zg1/261210-signing-in-the-host] with Google to manage event types and hours.
   - *Trust Cloudflare Access*[~][diy/0zg2/261210-trusting-cloudflare-access] as an alternative login.
4. *Run on Postgres*[~][diy/0zg1/261210-running-on-postgres] instead of D1 when `DATABASE_URL` is set.
5. *Read busy calendars*[~][diy/0zg2/261210-reading-busy-calendars] from Google, after steps 2 and 3.
   - *Tailor event types*[~][diy/0zg3/261210-tailoring-event-types] with buffers, notice, windows, hours, and calendars.
6. *Send calendar invites*[~][diy/0zg3/261210-sending-calendar-invites] with Google Meet links.
   - *Connect Outlook*[~][diy/0zg4/261210-connecting-outlook] for busy time and Teams invites.
7. *Email attendees*[~][diy/0zg4/261210-emailing-attendees] with confirmations and host notifications.
   - *Schedule reminders*[~][diy/0zg4/261210-emailing-attendees/0zg5/261210-scheduling-reminders] from a cron Worker that lets the database sleep.
8. *Move bookings*[~][diy/0zg6/261210-moving-bookings] by rescheduling or cancelling them.
   - *Propose new times*[~][diy/0zg6/261210-moving-bookings/0zg7/261210-proposing-new-times] from the host.
