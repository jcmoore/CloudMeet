/**
 * Cancel booking page
 */

import { error, redirect, fail } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { cancelCalendarEvent, getValidAccessToken } from '$lib/server/google-calendar';
import {
	sendCancellationEmail,
	sendAdminCancellationNotification,
	getEmailTemplates,
	isEmailEnabled,
	isEmailConfigured,
	resolveEmailConfig
} from '$lib/server/email';
import { getTokenEncryptionKey } from '$lib/server/crypto';
import { checkRateLimit } from '$lib/server/rate-limit';
import { isValidTimezone, MAX_LENGTHS, validateLength } from '$lib/server/validation';
import { getDb } from '$lib/server/db';
import { parseUserSettings } from '$lib/server/busy';

export const load: PageServerLoad = async ({ params, platform }) => {
	const db = getDb(platform?.env);
	if (!db) {
		throw error(500, 'Database not available');
	}

	const bookingId = params.id;

	// Get public booking details only (omit internal calendar IDs / private emails)
	const booking = await db.queryOne<{
		id: string;
		start_time: string;
		end_time: string;
		attendee_name: string;
		status: string;
		event_name: string;
		event_slug: string;
		host_name: string;
	}>(
		`SELECT b.id, b.start_time, b.end_time, b.attendee_name,
		b.status, e.name as event_name, e.slug as event_slug, u.name as host_name
		FROM bookings b
		JOIN event_types e ON b.event_type_id = e.id
		JOIN users u ON b.user_id = u.id
		WHERE b.id = ?`,
		[bookingId]
	);

	if (!booking) {
		throw error(404, 'Booking not found');
	}

	if (booking.status === 'canceled') {
		return {
			booking,
			alreadyCanceled: true
		};
	}

	return {
		booking,
		alreadyCanceled: false
	};
};

export const actions: Actions = {
	default: async ({ params, platform, request }) => {
		const env = platform?.env;
		const db = getDb(env);
		if (!db || !env) {
			return fail(500, { error: 'Database not available' });
		}

		const rateLimit = await checkRateLimit(env.KV, request, {
			bucket: 'cancel',
			limit: 10,
			windowSeconds: 600
		});
		if (!rateLimit.allowed) {
			return fail(429, { error: 'Too many requests. Please try again later.' });
		}

		const bookingId = params.id;

		// Get and validate cancellation reason length
		const formData = await request.formData();
		const reason = formData.get('reason')?.toString().trim() || null;
		const reasonError = validateLength(reason, 'Reason', MAX_LENGTHS.notes, false);
		if (reasonError) {
			return fail(400, { error: reasonError });
		}

		try {
			// Get booking and user details
			const booking = await db.queryOne<{
				id: string;
				user_id: string;
				google_event_id: string | null;
				status: string;
				start_time: string;
			}>(
				`SELECT b.id, b.user_id, b.google_event_id, b.status, b.start_time
				FROM bookings b
				WHERE b.id = ?`,
				[bookingId]
			);

			if (!booking) {
				return fail(404, { error: 'Booking not found' });
			}

			if (booking.status === 'canceled') {
				return fail(400, { error: 'Booking already canceled' });
			}

			if (new Date(booking.start_time) <= new Date()) {
				return fail(400, { error: 'Past bookings cannot be cancelled' });
			}

			// Cancel in Google Calendar if event exists
			if (booking.google_event_id) {
				try {
					const accessToken = await getValidAccessToken(
						db,
						booking.user_id,
						env.GOOGLE_CLIENT_ID,
						env.GOOGLE_CLIENT_SECRET,
						{ encryptionKey: getTokenEncryptionKey(env), kv: env.KV }
					);
					await cancelCalendarEvent(accessToken, booking.google_event_id);
				} catch (err) {
					console.error('Failed to cancel Google Calendar event:', err);
					// Continue with database cancellation even if Google Calendar fails
				}
			}

			// Update booking status and cancel scheduled reminders
			await db.execute(
				'UPDATE bookings SET status = ?, canceled_at = CURRENT_TIMESTAMP, canceled_by = ?, cancellation_reason = ? WHERE id = ?',
				['canceled', 'attendee', reason, bookingId]
			);

			// Cancel any scheduled reminder emails
			await db.execute(
				`UPDATE scheduled_emails SET status = 'cancelled' WHERE booking_id = ? AND status = 'pending'`,
				[bookingId]
			);

			// Send cancellation email if enabled
			if (isEmailConfigured(env)) {
				try {
					// Get full booking details for email
					const fullBooking = await db.queryOne<{
						id: string;
						start_time: string;
						end_time: string;
						attendee_name: string;
						attendee_email: string;
						event_name: string;
						event_slug: string;
						event_description: string | null;
						user_id: string;
						host_name: string;
						host_email: string;
						contact_email: string | null;
						host_timezone: string | null;
						settings: Record<string, unknown> | string | null;
						brand_color: string | null;
					}>(
						`SELECT b.id, b.start_time, b.end_time, b.attendee_name, b.attendee_email,
						e.name as event_name, e.slug as event_slug, e.description as event_description,
						u.id as user_id, u.name as host_name, u.email as host_email, u.contact_email, u.timezone as host_timezone, u.settings, u.brand_color
						FROM bookings b
						JOIN event_types e ON b.event_type_id = e.id
						JOIN users u ON b.user_id = u.id
						WHERE b.id = ?`,
						[bookingId]
					);

					if (fullBooking) {
						// Parse user settings for time format
						const settings = parseUserSettings<{ timeFormat?: string }>(fullBooking.settings);
						const timeFormat: '12h' | '24h' = settings.timeFormat === '24h' ? '24h' : '12h';
						const hostTimezone = isValidTimezone(fullBooking.host_timezone) ? fullBooking.host_timezone : 'UTC';
						const appUrl = (env.APP_URL || '').trim().replace(/\/+$/, '');

						const replyToEmail = fullBooking.contact_email || fullBooking.host_email;
						const templates = await getEmailTemplates(db, fullBooking.user_id);
						if (isEmailEnabled(templates, 'cancellation')) {
							const template = templates.get('cancellation');
							await sendCancellationEmail(
								{
									attendeeName: fullBooking.attendee_name,
									attendeeEmail: fullBooking.attendee_email,
									eventName: fullBooking.event_name,
									eventSlug: fullBooking.event_slug,
									eventDescription: fullBooking.event_description || '',
									startTime: new Date(fullBooking.start_time),
									endTime: new Date(fullBooking.end_time),
									meetingUrl: null,
									bookingId: fullBooking.id,
									hostName: fullBooking.host_name,
									hostEmail: fullBooking.host_email,
									hostContactEmail: fullBooking.contact_email || undefined,
									appUrl,
									customMessage: reason || template?.custom_message,
									timeFormat,
									timezone: hostTimezone,
									brandColor: fullBooking.brand_color || undefined
								},
								{
									...resolveEmailConfig(env, fullBooking.host_email, replyToEmail),
									replyTo: replyToEmail
								},
								template?.subject || undefined
							);
						}

						// Send admin notification when attendee cancels
						try {
							await sendAdminCancellationNotification(
								{
									attendeeName: fullBooking.attendee_name,
									attendeeEmail: fullBooking.attendee_email,
									eventName: fullBooking.event_name,
									eventSlug: fullBooking.event_slug,
									eventDescription: fullBooking.event_description || '',
									startTime: new Date(fullBooking.start_time),
									endTime: new Date(fullBooking.end_time),
									meetingUrl: null,
									bookingId: fullBooking.id,
									hostName: fullBooking.host_name,
									hostEmail: fullBooking.host_email,
									appUrl,
									customMessage: reason,
									timeFormat,
									timezone: hostTimezone,
									brandColor: fullBooking.brand_color || undefined
								},
								fullBooking.contact_email || fullBooking.host_email,
								resolveEmailConfig(env, fullBooking.host_email)
							);
						} catch (adminErr) {
							console.error('Failed to send admin cancellation notification:', adminErr);
						}
					}
				} catch (emailErr) {
					console.error('Failed to send cancellation email:', emailErr);
				}
			}

			throw redirect(303, `/cancel/${bookingId}?success=true`);
		} catch (err: any) {
			if (err?.status === 303) throw err; // Re-throw redirects
			console.error('Cancellation error:', err);
			return fail(500, { error: 'Failed to cancel booking' });
		}
	}
};
