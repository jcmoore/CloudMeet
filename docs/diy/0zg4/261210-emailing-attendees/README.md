---
prerequisites:
  - 0zg3/261210-sending-calendar-invites
---

[bookings]: <../../../bookings.md>
[diy/0zg3/261210-sending-calendar-invites]: <../../0zg3/261210-sending-calendar-invites/README.md>
[emailit]: <https://emailit.com/docs>
[host]: <../../../glossary/host.md>

# Email Attendees

After each booking, email the attendee a confirmation and the
*host*[~][host] a notification. Include the event, time, duration, notes, and
the meeting link from
*Send Calendar Invites*[~][diy/0zg3/261210-sending-calendar-invites].

## Deliver

Send through a Cloudflare Email Sending binding when one exists, or else the
*Emailit*[~][emailit] v2 API with `EMAILIT_API_KEY`, from `EMAIL_FROM`.
Without either, skip email. A failed email never fails the booking.

## Personalize

Add the attendee's IANA timezone to the *booking request*[~][bookings] as
`timezone`. Render the attendee's times in it, or in UTC when it is invalid,
and the host's in the host's timezone. Add a dashboard profile with display
name, photo, brand colour, contact email, and 12- or 24-hour time. Use the
brand colour in emails, and the contact email, or else the sign-in email,
as both the reply-to and the notification recipient. Escape every
attendee-supplied value in HTML.

Add an **Emails** dashboard page that enables or disables each email type and
sets its custom subject and an extra message. Types are enabled by default.
The confirmation is the first type; later milestones add more.

## Try it

1. Book from a browser in `Europe/Berlin` for a host in `America/New_York`.
   The attendee's email shows Berlin time with the Meet link; the host's shows
   New York time.
2. Set a contact email. Replies to the confirmation go there, and so does the
   host notification.
3. Disable the confirmation. Only the host notification is sent.
