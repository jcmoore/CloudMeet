/**
 * Google Calendar API integration
 * Uses REST API directly (no googleapis library) for Cloudflare Workers compatibility
 */

import { decryptToken, encryptToken, isEncryptedToken } from './crypto';
import { createDateInTimezone } from './slots';
import type { Database } from './db';

export interface TokenCacheOptions {
	encryptionKey?: string;
	kv?: KVNamespace;
}

export interface CalendarEvent {
	id: string;
	summary: string;
	start: { dateTime: string; timeZone?: string };
	end: { dateTime: string; timeZone?: string };
	status: string;
	hangoutLink?: string;
	htmlLink?: string;
}

export interface BusySlot {
	start: string; // ISO 8601
	end: string; // ISO 8601
}

export interface FreeBusyResponse {
	calendars: {
		[calendarId: string]: {
			busy: Array<{
				start: string;
				end: string;
			}>;
		};
	};
}

export interface GoogleCalendarEventItem {
	status?: string;
	start?: { dateTime?: string; date?: string; timeZone?: string };
	end?: { dateTime?: string; date?: string; timeZone?: string };
}

export interface BusyTimesOptions {
	allEventsBusyCalendarIds?: string[];
	timezone?: string;
}

export interface CalendarListEntry {
	id: string;
	summary: string;
	primary?: boolean;
	accessRole: string;
}

/**
 * List all calendars the user has access to
 */
export async function listCalendars(accessToken: string): Promise<CalendarListEntry[]> {
	const calendars: CalendarListEntry[] = [];
	let pageToken: string | undefined;

	do {
		const url = new URL('https://www.googleapis.com/calendar/v3/users/me/calendarList');
		url.searchParams.set('minAccessRole', 'freeBusyReader');
		if (pageToken) {
			url.searchParams.set('pageToken', pageToken);
		}

		const response = await fetch(url.toString(), {
			headers: {
				Authorization: `Bearer ${accessToken}`
			}
		});

		if (!response.ok) {
			const error = await response.text();
			throw new Error(`Failed to list calendars: ${error}`);
		}

		const data = await response.json() as {
			items?: CalendarListEntry[];
			nextPageToken?: string;
		};

		if (data.items) {
			calendars.push(...data.items);
		}
		pageToken = data.nextPageToken;
	} while (pageToken);

	return calendars;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function nextCalendarDate(dateStr: string): string {
	const [y, m, d] = dateStr.split('-').map(Number);
	const next = new Date(Date.UTC(y, m - 1, d + 1));
	return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}

function createDateInTimezoneSafe(dateStr: string, timeStr: string, timezone: string): Date {
	try {
		return createDateInTimezone(dateStr, timeStr, timezone);
	} catch {
		return createDateInTimezone(dateStr, timeStr, 'UTC');
	}
}

/**
 * Convert a Google Calendar event (timed or all-day, including Free/transparent) to a BusySlot.
 */
export function googleEventToBusySlot(
	event: GoogleCalendarEventItem,
	timezone: string = 'UTC'
): BusySlot | null {
	if (event.status === 'cancelled') return null;

	if (event.start?.dateTime && event.end?.dateTime) {
		const start = new Date(event.start.dateTime);
		const end = new Date(event.end.dateTime);
		if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
			return null;
		}
		return { start: start.toISOString(), end: end.toISOString() };
	}

	if (event.start?.date && ISO_DATE_RE.test(event.start.date)) {
		const startDateStr = event.start.date;
		const endDateStr =
			event.end?.date && ISO_DATE_RE.test(event.end.date) && event.end.date > startDateStr
				? event.end.date
				: nextCalendarDate(startDateStr);
		const start = createDateInTimezoneSafe(startDateStr, '00:00', timezone);
		const end = createDateInTimezoneSafe(endDateStr, '00:00', timezone);
		if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
			return null;
		}
		return { start: start.toISOString(), end: end.toISOString() };
	}

	return null;
}

async function getCalendarEventBusySlots(
	accessToken: string,
	calendarId: string,
	startDate: Date,
	endDate: Date,
	timezone: string
): Promise<BusySlot[]> {
	const slots: BusySlot[] = [];
	let pageToken: string | undefined;

	for (let page = 0; page < 20; page++) {
		const url = new URL(
			`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`
		);
		url.searchParams.set('timeMin', startDate.toISOString());
		url.searchParams.set('timeMax', endDate.toISOString());
		url.searchParams.set('singleEvents', 'true');
		url.searchParams.set('orderBy', 'startTime');
		url.searchParams.set('maxResults', '2500');
		url.searchParams.set('fields', 'items(status,start,end),nextPageToken');
		if (pageToken) {
			url.searchParams.set('pageToken', pageToken);
		}

		const response = await fetch(url.toString(), {
			headers: {
				Authorization: `Bearer ${accessToken}`
			}
		});

		if (!response.ok) {
			const errorText = await response.text();
			throw new Error(
				`Failed to fetch events for calendar ${calendarId} (HTTP ${response.status}): ${errorText.slice(0, 300)}`
			);
		}

		const data = (await response.json()) as {
			items?: GoogleCalendarEventItem[];
			nextPageToken?: string;
		};

		for (const item of data.items ?? []) {
			const slot = googleEventToBusySlot(item, timezone);
			if (slot) slots.push(slot);
		}

		if (!data.nextPageToken) break;
		pageToken = data.nextPageToken;
	}

	return slots;
}

/**
 * Get user's busy times from Google Calendar
 * Queries all accessible calendars by default for complete availability
 */
export async function getBusyTimes(
	accessToken: string,
	startDate: Date,
	endDate: Date,
	calendarIds?: string[],
	options?: BusyTimesOptions
): Promise<BusySlot[]> {
	// If no calendar IDs provided, fetch all calendars
	let idsToQuery = calendarIds;
	if (!idsToQuery || idsToQuery.length === 0) {
		const calendars = await listCalendars(accessToken);
		idsToQuery = calendars.map(c => c.id);
	}

	const allEventsSet = new Set(options?.allEventsBusyCalendarIds ?? []);
	const timezone = options?.timezone || 'UTC';
	const allEventsIds = idsToQuery.filter((id) => allEventsSet.has(id));
	const freeBusyIds = idsToQuery.filter((id) => !allEventsSet.has(id));

	const fetchFreeBusy = async (): Promise<BusySlot[]> => {
		if (freeBusyIds.length === 0) return [];
		// FreeBusy API can query multiple calendars at once
		const response = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${accessToken}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				timeMin: startDate.toISOString(),
				timeMax: endDate.toISOString(),
				items: freeBusyIds.map(id => ({ id }))
			})
		});

		if (!response.ok) {
			const error = await response.text();
			throw new Error(`Failed to fetch busy times: ${error}`);
		}

		const data: FreeBusyResponse = await response.json();

		// Aggregate busy times from freeBusy calendars
		const slots: BusySlot[] = [];
		for (const calendarId of freeBusyIds) {
			const busy = data.calendars[calendarId]?.busy || [];
			slots.push(...busy);
		}
		return slots;
	};

	const fetchAllEvents = async (): Promise<BusySlot[]> => {
		if (allEventsIds.length === 0) return [];
		const perCalendar = await Promise.all(
			allEventsIds.map(async (calendarId) => {
				try {
					return await getCalendarEventBusySlots(accessToken, calendarId, startDate, endDate, timezone);
				} catch (err) {
					console.error(
						JSON.stringify({
							event: 'google_calendar_events_fetch_failed',
							calendarId,
							message: err instanceof Error ? err.message : String(err)
						})
					);
					return [];
				}
			})
		);
		return perCalendar.flat();
	};

	const [freeBusySlots, allEventsSlots] = await Promise.all([fetchFreeBusy(), fetchAllEvents()]);

	// Sort and merge overlapping busy slots
	return mergeBusySlots([...freeBusySlots, ...allEventsSlots]);
}

/**
 * Merge overlapping busy slots into non-overlapping ranges
 */
function mergeBusySlots(slots: BusySlot[]): BusySlot[] {
	if (slots.length === 0) return [];

	// Sort by start time
	const sorted = [...slots].sort((a, b) =>
		new Date(a.start).getTime() - new Date(b.start).getTime()
	);

	const merged: BusySlot[] = [sorted[0]];

	for (let i = 1; i < sorted.length; i++) {
		const current = sorted[i];
		const last = merged[merged.length - 1];

		// If current overlaps or is adjacent to last, merge them
		if (new Date(current.start) <= new Date(last.end)) {
			last.end = new Date(current.end) > new Date(last.end) ? current.end : last.end;
		} else {
			merged.push(current);
		}
	}

	return merged;
}

/**
 * Create a calendar event (for bookings)
 */
export async function createCalendarEvent(
	accessToken: string,
	event: {
		summary: string;
		description?: string;
		start: { dateTime: string; timeZone: string };
		end: { dateTime: string; timeZone: string };
		attendees?: Array<{ email: string }>;
		conferenceData?: {
			createRequest: {
				requestId: string;
				conferenceSolutionKey: { type: string };
			};
		};
	},
	calendarId: string = 'primary'
): Promise<CalendarEvent> {
	const response = await fetch(
		`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?conferenceDataVersion=1&sendUpdates=all`,
		{
			method: 'POST',
			headers: {
				Authorization: `Bearer ${accessToken}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify(event)
		}
	);

	if (!response.ok) {
		const error = await response.text();
		throw new Error(`Failed to create calendar event: ${error}`);
	}

	return response.json();
}

/**
 * Update a calendar event
 */
export async function updateCalendarEvent(
	accessToken: string,
	eventId: string,
	updates: Partial<{
		summary: string;
		description: string;
		start: { dateTime: string; timeZone: string };
		end: { dateTime: string; timeZone: string };
		status: string;
	}>,
	calendarId: string = 'primary'
): Promise<CalendarEvent> {
	const response = await fetch(
		`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`,
		{
			method: 'PATCH',
			headers: {
				Authorization: `Bearer ${accessToken}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify(updates)
		}
	);

	if (!response.ok) {
		const error = await response.text();
		throw new Error(`Failed to update calendar event: ${error}`);
	}

	return response.json();
}

/**
 * Cancel a calendar event (for cancellations)
 */
export async function cancelCalendarEvent(
	accessToken: string,
	eventId: string,
	calendarId: string = 'primary'
): Promise<void> {
	const response = await fetch(
		`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`,
		{
			method: 'DELETE',
			headers: {
				Authorization: `Bearer ${accessToken}`
			}
		}
	);

	if (!response.ok) {
		const error = await response.text();
		throw new Error(`Failed to cancel calendar event: ${error}`);
	}
}

/**
 * Get valid access token (checks encrypted KV cache, decrypts/migrates DB refresh token, persists rotations)
 */
export async function getValidAccessToken(
	db: Database,
	userId: string,
	clientId: string,
	clientSecret: string,
	opts?: TokenCacheOptions
): Promise<string> {
	const cacheKey = `access_token:google:${userId}`;
	if (opts?.kv && opts?.encryptionKey) {
		try {
			const cached = await opts.kv.get(cacheKey);
			if (cached) {
				return await decryptToken(cached, opts.encryptionKey);
			}
		} catch (err) {
			console.error('Failed to read cached Google access token:', err);
		}
	}

	// Get user's tokens from database
	const user = await db.queryOne<{ google_refresh_token: string | null }>(
		'SELECT google_refresh_token FROM users WHERE id = ?',
		[userId]
	);

	if (!user?.google_refresh_token) {
		throw new Error('User not connected to Google Calendar');
	}

	const refreshToken = opts?.encryptionKey
		? await decryptToken(user.google_refresh_token, opts.encryptionKey)
		: user.google_refresh_token;

	// Transparently upgrade legacy plaintext refresh token at rest
	if (opts?.encryptionKey && !isEncryptedToken(user.google_refresh_token)) {
		try {
			const encrypted = await encryptToken(refreshToken, opts.encryptionKey);
			await db.execute('UPDATE users SET google_refresh_token = ? WHERE id = ?', [
				encrypted,
				userId
			]);
		} catch (err) {
			console.error('Failed to migrate Google refresh token encryption:', err);
		}
	}

	const { refreshAccessToken } = await import('./auth.js');
	const tokens = await refreshAccessToken(refreshToken, clientId, clientSecret);

	if (tokens.refresh_token && tokens.refresh_token !== refreshToken) {
		const storedRotated = opts?.encryptionKey
			? await encryptToken(tokens.refresh_token, opts.encryptionKey)
			: tokens.refresh_token;
		await db.execute('UPDATE users SET google_refresh_token = ? WHERE id = ?', [
			storedRotated,
			userId
		]);
	}

	if (opts?.kv && opts?.encryptionKey) {
		try {
			const ttl = Math.max(60, Math.min(3300, (tokens.expires_in || 3600) - 120));
			const encryptedAccess = await encryptToken(tokens.access_token, opts.encryptionKey);
			await opts.kv.put(cacheKey, encryptedAccess, { expirationTtl: ttl });
		} catch (err) {
			console.error('Failed to cache Google access token:', err);
		}
	}

	return tokens.access_token;
}
