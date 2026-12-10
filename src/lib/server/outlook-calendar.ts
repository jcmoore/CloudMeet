/**
 * Microsoft Outlook Calendar API integration
 * Uses Microsoft Graph API directly for Cloudflare Workers compatibility
 */

import { decryptToken, encryptToken, isEncryptedToken } from './crypto';
import type { TokenCacheOptions } from './google-calendar';

export interface OutlookCalendarEvent {
	id: string;
	subject: string;
	start: { dateTime: string; timeZone: string };
	end: { dateTime: string; timeZone: string };
	webLink?: string;
	onlineMeeting?: {
		joinUrl: string;
	};
}

export interface BusySlot {
	start: string;
	end: string;
}

/**
 * Get Outlook OAuth authorization URL
 */
export function getOutlookAuthUrl(
	clientId: string,
	redirectUri: string,
	state: string
): string {
	const params = new URLSearchParams({
		client_id: clientId,
		response_type: 'code',
		redirect_uri: redirectUri,
		scope: 'offline_access Calendars.ReadWrite User.Read',
		state,
		response_mode: 'query'
	});

	return `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`;
}

/**
 * Exchange authorization code for tokens
 */
export async function exchangeOutlookCode(
	code: string,
	clientId: string,
	clientSecret: string,
	redirectUri: string
): Promise<{
	access_token: string;
	refresh_token: string;
	expires_in: number;
}> {
	const response = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/x-www-form-urlencoded'
		},
		body: new URLSearchParams({
			client_id: clientId,
			client_secret: clientSecret,
			code,
			redirect_uri: redirectUri,
			grant_type: 'authorization_code'
		}).toString()
	});

	if (!response.ok) {
		const error = await response.text();
		throw new Error(`Failed to exchange Outlook code: ${error}`);
	}

	return response.json();
}

/**
 * Refresh Outlook access token
 */
export async function refreshOutlookAccessToken(
	refreshToken: string,
	clientId: string,
	clientSecret: string
): Promise<{
	access_token: string;
	refresh_token?: string;
	expires_in: number;
}> {
	const response = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/x-www-form-urlencoded'
		},
		body: new URLSearchParams({
			client_id: clientId,
			client_secret: clientSecret,
			refresh_token: refreshToken,
			grant_type: 'refresh_token'
		}).toString()
	});

	if (!response.ok) {
		const error = await response.text();
		throw new Error(`Failed to refresh Outlook token: ${error}`);
	}

	return response.json();
}

/**
 * Get user's busy times from Outlook Calendar
 */
export async function getOutlookBusyTimes(
	accessToken: string,
	startDate: Date,
	endDate: Date
): Promise<BusySlot[]> {
	// Use the calendarView endpoint to get events in a time range
	const startISO = startDate.toISOString();
	const endISO = endDate.toISOString();

	type CalendarViewPage = {
		value: Array<{
			start: { dateTime: string; timeZone: string };
			end: { dateTime: string; timeZone: string };
			showAs: string;
		}>;
		'@odata.nextLink'?: string;
	};

	// Graph pages the results: follow validated @odata.nextLink until there is none (max 20 pages).
	const events: CalendarViewPage['value'] = [];
	let url: string | undefined =
		`https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${encodeURIComponent(startISO)}&endDateTime=${encodeURIComponent(endISO)}&$select=start,end,showAs&$top=1000`;
	let pages = 0;
	while (url && pages < 20) {
		const parsedUrl = new URL(url);
		if (parsedUrl.origin !== 'https://graph.microsoft.com') {
			throw new Error('Unexpected Outlook pagination host');
		}
		pages++;

		const response = await fetch(parsedUrl.toString(), {
			headers: {
				Authorization: `Bearer ${accessToken}`,
				'Content-Type': 'application/json'
			}
		});

		if (!response.ok) {
			const error = await response.text();
			throw new Error(`Failed to fetch Outlook busy times: ${error}`);
		}

		const data = (await response.json()) as CalendarViewPage;
		events.push(...data.value);
		url = data['@odata.nextLink'];
	}

	// Everything but free time blocks a slot: busy, tentative, out of office
	// (oof) and unknown. Working elsewhere still means available.
	return events
		.filter(event => event.showAs !== 'free' && event.showAs !== 'workingElsewhere')
		.map(event => ({
			// Microsoft returns times without Z suffix, they're in the specified timezone
			// Convert to ISO format
			start: new Date(event.start.dateTime + 'Z').toISOString(),
			end: new Date(event.end.dateTime + 'Z').toISOString()
		}));
}

/**
 * Create an Outlook calendar event with Teams meeting
 */
export async function createOutlookCalendarEvent(
	accessToken: string,
	event: {
		summary: string;
		description?: string;
		startTime: string;
		endTime: string;
		attendeeEmail: string;
		hostEmail: string;
		createTeamsMeeting?: boolean;
	}
): Promise<OutlookCalendarEvent> {
	const body: Record<string, unknown> = {
		subject: event.summary,
		body: {
			contentType: 'text',
			content: event.description || ''
		},
		start: {
			dateTime: event.startTime.replace('Z', ''),
			timeZone: 'UTC'
		},
		end: {
			dateTime: event.endTime.replace('Z', ''),
			timeZone: 'UTC'
		},
		attendees: [
			{
				emailAddress: {
					address: event.attendeeEmail
				},
				type: 'required'
			}
		]
	};

	// Add online meeting if requested
	if (event.createTeamsMeeting !== false) {
		body.isOnlineMeeting = true;
		// Don't specify provider - Microsoft Graph will automatically choose:
		// - teamsForBusiness for Microsoft 365 Business/Enterprise accounts
		// - skypeForConsumer for personal Microsoft accounts
	}

	let response = await fetch('https://graph.microsoft.com/v1.0/me/events', {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${accessToken}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify(body)
	});

	if (!response.ok) {
		const error = await response.text();
		throw new Error(`Failed to create Outlook calendar event: ${error}`);
	}

	return response.json();
}

/**
 * Cancel/delete an Outlook calendar event
 */
export async function cancelOutlookCalendarEvent(
	accessToken: string,
	eventId: string
): Promise<void> {
	const response = await fetch(
		`https://graph.microsoft.com/v1.0/me/events/${encodeURIComponent(eventId)}`,
		{
			method: 'DELETE',
			headers: {
				Authorization: `Bearer ${accessToken}`
			}
		}
	);

	if (!response.ok && response.status !== 404) {
		const error = await response.text();
		throw new Error(`Failed to cancel Outlook calendar event: ${error}`);
	}
}

/**
 * Get valid Outlook access token (checks encrypted KV cache, decrypts/migrates DB refresh token, persists rotations)
 */
export async function getValidOutlookAccessToken(
	db: D1Database,
	userId: string,
	clientId: string,
	clientSecret: string,
	opts?: TokenCacheOptions
): Promise<string> {
	const cacheKey = `access_token:outlook:${userId}`;
	if (opts?.kv && opts?.encryptionKey) {
		try {
			const cached = await opts.kv.get(cacheKey);
			if (cached) {
				return await decryptToken(cached, opts.encryptionKey);
			}
		} catch (err) {
			console.error('Failed to read cached Outlook access token:', err);
		}
	}

	// Get user's Outlook refresh token from database
	const user = await db
		.prepare('SELECT outlook_refresh_token FROM users WHERE id = ?')
		.bind(userId)
		.first<{
			outlook_refresh_token: string | null;
		}>();

	if (!user?.outlook_refresh_token) {
		throw new Error('User not connected to Outlook Calendar');
	}

	const refreshToken = opts?.encryptionKey
		? await decryptToken(user.outlook_refresh_token, opts.encryptionKey)
		: user.outlook_refresh_token;

	if (opts?.encryptionKey && !isEncryptedToken(user.outlook_refresh_token)) {
		try {
			const encrypted = await encryptToken(refreshToken, opts.encryptionKey);
			await db
				.prepare('UPDATE users SET outlook_refresh_token = ? WHERE id = ?')
				.bind(encrypted, userId)
				.run();
		} catch (err) {
			console.error('Failed to migrate Outlook refresh token encryption:', err);
		}
	}

	// Refresh access token to get a fresh one
	const tokens = await refreshOutlookAccessToken(
		refreshToken,
		clientId,
		clientSecret
	);

	// Persist rotated refresh token (encrypted) if Microsoft issued a new one
	if (tokens.refresh_token && tokens.refresh_token !== refreshToken) {
		const storedRotated = opts?.encryptionKey
			? await encryptToken(tokens.refresh_token, opts.encryptionKey)
			: tokens.refresh_token;
		await db
			.prepare('UPDATE users SET outlook_refresh_token = ? WHERE id = ?')
			.bind(storedRotated, userId)
			.run();
	}

	if (opts?.kv && opts?.encryptionKey) {
		try {
			const ttl = Math.max(60, Math.min(3300, (tokens.expires_in || 3600) - 120));
			const encryptedAccess = await encryptToken(tokens.access_token, opts.encryptionKey);
			await opts.kv.put(cacheKey, encryptedAccess, { expirationTtl: ttl });
		} catch (err) {
			console.error('Failed to cache Outlook access token:', err);
		}
	}

	return tokens.access_token;
}

/**
 * Get Outlook user profile info
 */
export async function getOutlookUserProfile(
	accessToken: string
): Promise<{ email: string; name: string }> {
	const response = await fetch('https://graph.microsoft.com/v1.0/me', {
		headers: {
			Authorization: `Bearer ${accessToken}`
		}
	});

	if (!response.ok) {
		const error = await response.text();
		throw new Error(`Failed to get Outlook user profile: ${error}`);
	}

	const data = await response.json() as {
		mail?: string;
		userPrincipalName: string;
		displayName: string;
	};

	return {
		email: data.mail || data.userPrincipalName,
		name: data.displayName
	};
}
