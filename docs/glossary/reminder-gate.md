[scheduled-email]: <scheduled-email.md>

# Reminder gate

One stored object that records whether a new *scheduled email*[~][scheduled-email]
may have been queued (dirty) or, if not, when the next one is due (clean), so a
poller can skip the database until then.
