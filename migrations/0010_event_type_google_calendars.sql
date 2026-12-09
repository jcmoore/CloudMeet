-- Per-event-type Google calendars to check for availability
-- JSON array of calendar ids (NULL = use the calendars selected in the global settings)

ALTER TABLE event_types ADD COLUMN IF NOT EXISTS google_calendar_ids TEXT;
