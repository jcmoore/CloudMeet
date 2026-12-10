[booking]: <glossary/booking.md>
[event-type]: <glossary/event-type.md>
[slot]: <glossary/slot.md>

# Bookings

`POST /api/bookings` creates a *booking*[~][booking]:

```json
{
  "eventSlug": "intro",
  "startTime": "2026-03-08T13:00:00.000Z",
  "attendeeName": "Ada Lovelace",
  "attendeeEmail": "ada@example.com",
  "notes": "Agenda: analytical engines"
}
```

All fields except `notes` are required. Bound the name, email, and notes
lengths and validate the email address. The end follows from the
*event type's*[~][event-type] duration; never accept one from the client.

| Status | When |
|--------|------|
| 200 | Booked: `{"success":true,"bookingId":"<id>"}` |
| 400 | A field is missing, too long, or malformed |
| 404 | The event type is unknown or inactive |
| 409 | `startTime` is not currently an offered *slot*[~][slot] start |

Store the booking's start and end as UTC instants with the event type,
attendee name, email, and notes.
