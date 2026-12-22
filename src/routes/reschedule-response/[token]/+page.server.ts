/**
 * Reschedule proposal response page
 * Allows attendee to accept, decline, or counter-propose
 */

import { error, redirect, fail } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { createCalendarEvent, cancelCalendarEvent, getValidAccessToken } from '$lib/server/google-calendar';
import {
	sendAdminRescheduleNotification,
	sendAdminCancellationNotification,
	getEmailTemplates,
	isEmailEnabled,
	isEmailConfigured,
	resolveEmailConfig
} from '$lib/server/email';
import { cancelPendingReminders, queueReminders } from '$lib/server/reminders';
import { getTokenEncryptionKey } from '$lib/server/crypto';
import { getDb } from '$lib/server/db';
import { parseUserSettings } from '$lib/server/busy';
import { isValidTimezone } from '$lib/server/validation';

function formatHostDate(dateStr: string, timezone: string): string {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone: isValidTimezone(timezone) ? timezone : 'UTC',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(new Date(dateStr));
}

async function invalidateAvailabilityCache(kv: KVNamespace, eventSlug: string, dates: string[]): Promise<void> {
	for (const date of new Set(dates)) {
		await kv.delete(`availability:${eventSlug}:${date}`);
		await kv.delete(`availability:month:${eventSlug}:${date.slice(0, 7)}`);
	}
}

export const load: PageServerLoad = async ({ params, url, platform }) => {
	const db = getDb(platform?.env);
	if (!db) {
		throw error(500, 'Database not available');
	}

	const token = params.token;
	const action = url.searchParams.get('action');

	// Return only safe public proposal details and enforce expiration
	const proposal = await db.queryOne<{
		id: string;
		booking_id: string;
		proposed_start_time: string;
		proposed_end_time: string;
		message: string | null;
		status: string;
		proposed_by: string;
		original_start_time: string;
		original_end_time: string;
		event_name: string;
		event_slug: string;
		duration_minutes: number;
		host_name: string;
		brand_color: string | null;
	}>(
		`SELECT p.id, p.booking_id, p.proposed_start_time, p.proposed_end_time, p.message, p.status, p.proposed_by,
		b.start_time as original_start_time, b.end_time as original_end_time,
		e.name as event_name, e.slug as event_slug, e.duration_minutes,
		u.name as host_name, u.brand_color
		FROM reschedule_proposals p
		JOIN bookings b ON p.booking_id = b.id
		JOIN event_types e ON b.event_type_id = e.id
		JOIN users u ON b.user_id = u.id
		WHERE p.response_token = ? AND p.expires_at > ?`,
		[token, new Date().toISOString()]
	);

	if (!proposal) {
		throw error(404, 'Reschedule proposal not found or has expired');
	}

	if (proposal.status !== 'pending') {
		return {
			proposal,
			alreadyResponded: true,
			action
		};
	}

	return {
		proposal,
		alreadyResponded: false,
		action
	};
};

export const actions: Actions = {
	accept: async ({ params, platform }) => {
		const env = platform?.env;
		const db = getDb(env);
		if (!db || !env) {
			return fail(500, { error: 'Database not available' });
		}

		const token = params.token;
		const nowIso = new Date().toISOString();

		try {
			// Get proposal details
			const proposal = await db.queryOne<{
				id: string;
				booking_id: string;
				proposed_start_time: string;
				proposed_end_time: string;
				status: string;
				attendee_name: string;
				attendee_email: string;
				google_event_id: string | null;
				attendee_notes: string | null;
				original_start_time: string;
				original_end_time: string;
				event_type_id: string;
				event_name: string;
				event_slug: string;
				event_description: string | null;
				invite_calendar: string | null;
				duration_minutes: number;
				user_id: string;
				host_name: string;
				host_email: string;
				contact_email: string | null;
				host_timezone: string | null;
				brand_color: string | null;
				settings: Record<string, unknown> | string | null;
			}>(
				`SELECT p.id, p.booking_id, p.proposed_start_time, p.proposed_end_time, p.status,
				b.attendee_name, b.attendee_email, b.google_event_id, b.attendee_notes,
				b.start_time as original_start_time, b.end_time as original_end_time,
				e.id as event_type_id, e.name as event_name, e.slug as event_slug, e.description as event_description, e.invite_calendar, e.duration_minutes,
				u.id as user_id, u.name as host_name, u.email as host_email, u.contact_email, u.timezone as host_timezone, u.brand_color, u.settings
				FROM reschedule_proposals p
				JOIN bookings b ON p.booking_id = b.id
				JOIN event_types e ON b.event_type_id = e.id
				JOIN users u ON b.user_id = u.id
				WHERE p.response_token = ? AND p.expires_at > ?`,
				[token, nowIso]
			);

			if (!proposal || proposal.status !== 'pending') {
				return fail(400, { error: 'Proposal already responded to or expired' });
			}

			// Atomically claim the pending proposal before modifying calendars
			const claimed = await db.queryOne<{ id: string }>(
				`UPDATE reschedule_proposals
				SET status = 'accepted', responded_at = CURRENT_TIMESTAMP
				WHERE id = ? AND status = 'pending' AND expires_at > ?
				RETURNING id`,
				[proposal.id, nowIso]
			);
			if (!claimed) {
				return fail(400, { error: 'Proposal already responded to or expired' });
			}

			const tokenOpts = { encryptionKey: getTokenEncryptionKey(env), kv: env.KV };

			// Cancel old Google Calendar event if exists
			if (proposal.google_event_id) {
				try {
					const accessToken = await getValidAccessToken(
						db,
						proposal.user_id,
						env.GOOGLE_CLIENT_ID,
						env.GOOGLE_CLIENT_SECRET,
						tokenOpts
					);
					await cancelCalendarEvent(accessToken, proposal.google_event_id);
				} catch (err) {
					console.error('Failed to cancel old calendar event:', err);
				}
			}

			// Create new Google Calendar event
			let newMeetingUrl: string | null = null;
			let newGoogleEventId: string | null = null;

			try {
				const accessToken = await getValidAccessToken(
					db,
					proposal.user_id,
					env.GOOGLE_CLIENT_ID,
					env.GOOGLE_CLIENT_SECRET,
					tokenOpts
				);

				const calendarEvent = await createCalendarEvent(accessToken, {
					summary: `${proposal.event_name} with ${proposal.attendee_name}`,
					description: proposal.attendee_notes || '',
					start: {
						dateTime: new Date(proposal.proposed_start_time).toISOString(),
						timeZone: 'UTC'
					},
					end: {
						dateTime: new Date(proposal.proposed_end_time).toISOString(),
						timeZone: 'UTC'
					},
					attendees: [{ email: proposal.attendee_email }],
					conferenceData: {
						createRequest: {
							requestId: crypto.randomUUID(),
							conferenceSolutionKey: { type: 'hangoutsMeet' }
						}
					}
				});

				newGoogleEventId = calendarEvent.id;
				newMeetingUrl = calendarEvent.hangoutLink || null;
			} catch (err) {
				console.error('Failed to create new calendar event:', err);
			}

			// Cancel reminders for the old time before the booking moves
			await cancelPendingReminders(db, proposal.booking_id);

			// Update the original booking with new times
			await db.execute(
				`UPDATE bookings
				SET start_time = ?, end_time = ?, status = 'confirmed', google_event_id = ?, meeting_url = ?
				WHERE id = ?`,
				[
					proposal.proposed_start_time,
					proposal.proposed_end_time,
					newGoogleEventId,
					newMeetingUrl,
					proposal.booking_id
				]
			);

			// Queue reminders for the new time, as for a new booking
			if (isEmailConfigured(env)) {
				try {
					const templates = await getEmailTemplates(db, proposal.user_id);
					await queueReminders(
						db,
						env.REMINDER_GATE,
						proposal.booking_id,
						new Date(proposal.proposed_start_time),
						(type) => isEmailEnabled(templates, type)
					);
				} catch (reminderErr) {
					console.error('Failed to queue reminders for accepted reschedule:', reminderErr);
				}
			}

			const hostTimezone = isValidTimezone(proposal.host_timezone) ? proposal.host_timezone : 'UTC';
			await invalidateAvailabilityCache(env.KV, proposal.event_slug, [
				formatHostDate(proposal.original_start_time, hostTimezone),
				formatHostDate(proposal.proposed_start_time, hostTimezone)
			]);

			// Send admin notification about accepted reschedule
			if (isEmailConfigured(env)) {
				try {
					// Parse user settings for time format
					const settings = parseUserSettings<{ timeFormat?: string }>(proposal.settings);
					const timeFormat: '12h' | '24h' = settings.timeFormat === '24h' ? '24h' : '12h';
					const appUrl = (env.APP_URL || '').trim().replace(/\/+$/, '');
					const adminRecipient = proposal.contact_email || proposal.host_email;

					await sendAdminRescheduleNotification(
						{
							attendeeName: proposal.attendee_name,
							attendeeEmail: proposal.attendee_email,
							eventName: proposal.event_name,
							eventDescription: proposal.event_description || '',
							startTime: new Date(proposal.proposed_start_time),
							endTime: new Date(proposal.proposed_end_time),
							oldStartTime: new Date(proposal.original_start_time),
							oldEndTime: new Date(proposal.original_end_time),
							meetingUrl: newMeetingUrl,
							meetingType: proposal.invite_calendar === 'outlook' ? 'teams' : 'google_meet',
							bookingId: proposal.booking_id,
							hostName: proposal.host_name,
							hostEmail: proposal.host_email,
							appUrl,
							timeFormat,
							timezone: hostTimezone,
							brandColor: proposal.brand_color || '#3b82f6',
							attendeeNotes: proposal.attendee_notes
						},
						adminRecipient,
						resolveEmailConfig(env, proposal.host_email)
					);
				} catch (emailErr) {
					console.error('Failed to send admin reschedule notification:', emailErr);
				}
			}

			throw redirect(303, `/reschedule-response/${token}?success=accepted`);
		} catch (err: any) {
			if (err?.status === 303) throw err;
			console.error('Accept proposal error:', err);
			return fail(500, { error: 'Failed to accept proposal' });
		}
	},

	decline: async ({ params, platform }) => {
		const env = platform?.env;
		const db = getDb(env);
		if (!db || !env) {
			return fail(500, { error: 'Database not available' });
		}

		const token = params.token;
		const nowIso = new Date().toISOString();

		try {
			// Get proposal with full details for notification
			const proposal = await db.queryOne<{
				id: string;
				booking_id: string;
				status: string;
				proposed_start_time: string;
				proposed_end_time: string;
				google_event_id: string | null;
				attendee_name: string;
				attendee_email: string;
				attendee_notes: string | null;
				original_start_time: string;
				original_end_time: string;
				event_name: string;
				event_slug: string;
				event_description: string | null;
				invite_calendar: string | null;
				user_id: string;
				host_name: string;
				host_email: string;
				contact_email: string | null;
				host_timezone: string | null;
				brand_color: string | null;
				settings: Record<string, unknown> | string | null;
			}>(
				`SELECT p.id, p.booking_id, p.status, p.proposed_start_time, p.proposed_end_time,
				b.google_event_id, b.attendee_name, b.attendee_email, b.attendee_notes,
				b.start_time as original_start_time, b.end_time as original_end_time,
				e.name as event_name, e.slug as event_slug, e.description as event_description, e.invite_calendar,
				u.id as user_id, u.name as host_name, u.email as host_email, u.contact_email, u.timezone as host_timezone, u.brand_color, u.settings
				FROM reschedule_proposals p
				JOIN bookings b ON p.booking_id = b.id
				JOIN event_types e ON b.event_type_id = e.id
				JOIN users u ON b.user_id = u.id
				WHERE p.response_token = ? AND p.expires_at > ?`,
				[token, nowIso]
			);

			if (!proposal || proposal.status !== 'pending') {
				return fail(400, { error: 'Proposal already responded to or expired' });
			}

			// Atomically claim the pending proposal before cancelling calendar/booking
			const claimed = await db.queryOne<{ id: string }>(
				`UPDATE reschedule_proposals
				SET status = 'declined', responded_at = CURRENT_TIMESTAMP
				WHERE id = ? AND status = 'pending' AND expires_at > ?
				RETURNING id`,
				[proposal.id, nowIso]
			);
			if (!claimed) {
				return fail(400, { error: 'Proposal already responded to or expired' });
			}

			// Cancel Google Calendar event if exists
			if (proposal.google_event_id) {
				try {
					const accessToken = await getValidAccessToken(
						db,
						proposal.user_id,
						env.GOOGLE_CLIENT_ID,
						env.GOOGLE_CLIENT_SECRET,
						{ encryptionKey: getTokenEncryptionKey(env), kv: env.KV }
					);
					await cancelCalendarEvent(accessToken, proposal.google_event_id);
				} catch (err) {
					console.error('Failed to cancel calendar event:', err);
				}
			}

			// Update booking as cancelled, along with its pending reminders
			await db.execute(
				`UPDATE bookings SET status = 'canceled', canceled_at = CURRENT_TIMESTAMP, canceled_by = 'attendee' WHERE id = ?`,
				[proposal.booking_id]
			);
			await cancelPendingReminders(db, proposal.booking_id);

			const hostTimezone = isValidTimezone(proposal.host_timezone) ? proposal.host_timezone : 'UTC';
			await invalidateAvailabilityCache(env.KV, proposal.event_slug, [
				formatHostDate(proposal.original_start_time, hostTimezone)
			]);

			// Send admin notification about declined reschedule (meeting cancelled)
			if (isEmailConfigured(env)) {
				try {
					// Parse user settings for time format
					const settings = parseUserSettings<{ timeFormat?: string }>(proposal.settings);
					const timeFormat: '12h' | '24h' = settings.timeFormat === '24h' ? '24h' : '12h';
					const appUrl = (env.APP_URL || '').trim().replace(/\/+$/, '');
					const adminRecipient = proposal.contact_email || proposal.host_email;

					await sendAdminCancellationNotification(
						{
							attendeeName: proposal.attendee_name,
							attendeeEmail: proposal.attendee_email,
							eventName: proposal.event_name,
							eventDescription: proposal.event_description || '',
							startTime: new Date(proposal.original_start_time),
							endTime: new Date(proposal.original_end_time),
							meetingUrl: null,
							meetingType: proposal.invite_calendar === 'outlook' ? 'teams' : 'google_meet',
							bookingId: proposal.booking_id,
							hostName: proposal.host_name,
							hostEmail: proposal.host_email,
							appUrl,
							timeFormat,
							timezone: hostTimezone,
							brandColor: proposal.brand_color || '#3b82f6',
							attendeeNotes: proposal.attendee_notes,
							customMessage: 'Attendee declined the reschedule proposal and cancelled the meeting.'
						},
						adminRecipient,
						resolveEmailConfig(env, proposal.host_email)
					);
				} catch (emailErr) {
					console.error('Failed to send admin cancellation notification:', emailErr);
				}
			}

			throw redirect(303, `/reschedule-response/${token}?success=declined`);
		} catch (err: any) {
			if (err?.status === 303) throw err;
			console.error('Decline proposal error:', err);
			return fail(500, { error: 'Failed to decline proposal' });
		}
	}
};
