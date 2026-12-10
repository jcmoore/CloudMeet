/**
 * Busy times from the connected calendars and existing bookings
 */

import { getBusyTimes, getValidAccessToken } from './google-calendar';
import { getOutlookBusyTimes, getValidOutlookAccessToken } from './outlook-calendar';
import type { TimeSlot } from './slots';
import { parseGoogleCalendarIds } from './event-overrides';
import { getTokenEncryptionKey } from './crypto';
import type { Database } from './db';

export interface BusyEnv {
	GOOGLE_CLIENT_ID: string;
	GOOGLE_CLIENT_SECRET: string;
	MICROSOFT_CLIENT_ID?: string;
	MICROSOFT_CLIENT_SECRET?: string;
	KV?: KVNamespace;
	JWT_SECRET?: string;
	TOKEN_ENCRYPTION_KEY?: string;
}

export interface UserCalendarSettings {
	defaultAvailabilityCalendars?: string;
	selectedGoogleCalendars?: string[];
	googleAllEventsBusyCalendars?: string[];
}

export function parseUserSettings<T extends object = UserCalendarSettings & Record<string, unknown>>(
	raw: Record<string, unknown> | string | null | undefined
): T {
	if (!raw) return {} as T;
	if (typeof raw === 'object') return raw as T;
	try {
		return JSON.parse(raw) as T;
	} catch {
		return {} as T;
	}
}

/**
 * Busy times between from and to. A calendar that fails to load is skipped,
 * so a provider outage never blocks the booking page.
 */
export async function loadBusyTimes(
	env: BusyEnv,
	db: Database,
	userId: string,
	settings: UserCalendarSettings,
	eventAvailabilityCalendars: string | null,
	from: Date,
	to: Date,
	eventGoogleCalendarIds?: string | null,
	timezone: string = 'UTC'
): Promise<TimeSlot[]> {
	const calendars = eventAvailabilityCalendars || settings.defaultAvailabilityCalendars || 'both';
	const busy: TimeSlot[] = [];
	const tokenOpts = { encryptionKey: getTokenEncryptionKey(env), kv: env.KV };

	if (calendars === 'google' || calendars === 'both') {
		try {
			const accessToken = await getValidAccessToken(db, userId, env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, tokenOpts);
			// Use selected calendars if configured, otherwise query all
			// The event type's own selection wins over the global one
			const googleIds = parseGoogleCalendarIds(eventGoogleCalendarIds) ?? settings.selectedGoogleCalendars;
			busy.push(
				...(await getBusyTimes(accessToken, from, to, googleIds, {
					allEventsBusyCalendarIds: settings.googleAllEventsBusyCalendars,
					timezone
				}))
			);
		} catch (err) {
			console.error('Error fetching Google Calendar busy times:', err);
		}
	}

	if ((calendars === 'outlook' || calendars === 'both') && env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET) {
		try {
			const token = await getValidOutlookAccessToken(db, userId, env.MICROSOFT_CLIENT_ID, env.MICROSOFT_CLIENT_SECRET, tokenOpts);
			busy.push(...(await getOutlookBusyTimes(token, from, to)));
		} catch (err) {
			// The user may not have Outlook connected
			console.error('Error fetching Outlook Calendar busy times:', err);
		}
	}

	const bookings = await db.query<{ start_time: string; end_time: string }>(
		`SELECT start_time, end_time
		FROM bookings
		WHERE user_id = ? AND start_time >= ? AND start_time < ? AND status = 'confirmed'`,
		[userId, from.toISOString(), to.toISOString()]
	);

	return [...busy, ...bookings.map((b) => ({ start: b.start_time, end: b.end_time }))];
}
