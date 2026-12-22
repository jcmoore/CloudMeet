---
prerequisites:
  - 0zg6/261210-moving-bookings
---

[booking]: <../../../../../glossary/booking.md>
[diy/0zg6/261210-moving-bookings]: <../../README.md>
[host]: <../../../../../glossary/host.md>
[reschedule-proposal]: <../../../../../glossary/reschedule-proposal.md>

# Propose New Times

Let the *host*[~][host] ask an attendee to move a confirmed
*booking*[~][booking], building on
*Move Bookings*[~][diy/0zg6/261210-moving-bookings].

## Propose

From the dashboard, the host picks a new time and an optional message.
Create a pending *reschedule proposal*[~][reschedule-proposal] that expires in
seven days, set the booking's status to `rescheduled`, and email the attendee
a link to `/reschedule-response/<token>`.

## Respond

The response page shows only the event, both times, and the message, and
answers 404 once the token has expired. Claim the proposal atomically, by
updating it only while it is still pending and unexpired, before touching a
calendar, so a repeated click changes nothing.

- **Accept** moves the booking, its calendar event, and its reminders to the
  proposed time as in *Move Bookings*[~][diy/0zg6/261210-moving-bookings],
  and confirms it.
- **Decline** cancels the booking and its pending reminders as the attendee.
- **Suggest another time** opens the attendee's reschedule page. Completing
  it marks pending proposals `counter_proposed`.

Notify the host of each response.

## Try it

1. Propose `14:00` for a `10:00` booking and accept it. The calendar and
   reminders move, and the token page now reports that the proposal was
   answered.
2. Propose again, and accept from two tabs at once. Exactly one succeeds.
3. Decline a third proposal. The booking is cancelled by the attendee and
   no reminder is sent.

## Current implementation limits

Proposed times are not checked against availability. Accepting or declining
updates only Google events.
