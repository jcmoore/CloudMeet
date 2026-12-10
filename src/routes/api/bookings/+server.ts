/**
 * Bookings API endpoint
 * Creates new bookings and adds them to Google Calendar and/or Outlook Calendar
 */

import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createCalendarEvent, getValidAccessToken } from '$lib/server/google-calendar';
import { createOutlookCalendarEvent, getValidOutlookAccessToken } from '$lib/server/outlook-calendar';
import {
	sendBookingEmail,
	sendAdminNotificationEmail,
	getEmailTemplates,
	isEmailEnabled,
	isEmailConfigured,
	resolveEmailConfig,
	type EmailTemplateType
} from '$lib/server/email';
import { loadBusyTimes, parseUserSettings } from '$lib/server/busy';
import { getDb } from '$lib/server/db';
import { getTokenEncryptionKey } from '$lib/server/crypto';
import { checkRateLimit } from '$lib/server/rate-limit';
import { generateSlots, loadRulesByDay, resolveEventLimits } from '$lib/server/slots';
import {
	BOOKING_TURNSTILE_ACTION,
	resolveExpectedTurnstileHostnames,
	verifyTurnstileToken
} from '$lib/server/turnstile';
import { isValidEmail, isValidTimezone, validateLength, validateFields, MAX_LENGTHS } from '$lib/server/validation';

export const POST: RequestHandler = async ({ request, platform }) => {
	const env = platform?.env;
	if (!env) {
		throw error(500, 'Platform env not available');
	}

	const rateLimit = await checkRateLimit(env.KV, request, {
		bucket: 'bookings',
		limit: 10,
		windowSeconds: 600
	});
	if (!rateLimit.allowed) {
		return json(
			{ error: 'Too many requests. Please try again later.' },
			{ status: 429, headers: { 'Retry-After': String(rateLimit.retryAfter) } }
		);
	}

	try {
		const body = await request.json() as {
			eventSlug: string;
			startTime: string;
			attendeeName: string;
			attendeeEmail: string;
			notes?: string;
			turnstileToken?: string;
			timezone?: string;
		};
		const { eventSlug, startTime, attendeeName, attendeeEmail, notes, turnstileToken, timezone } = body;

		// Validate required fields
		if (!eventSlug || !startTime || !attendeeName || !attendeeEmail) {
			throw error(400, 'Missing required fields');
		}

		// Validate input lengths
		const lengthError = validateFields([
			validateLength(attendeeName, 'Name', MAX_LENGTHS.name, true),
			validateLength(attendeeEmail, 'Email', MAX_LENGTHS.email, true),
			validateLength(notes, 'Notes', MAX_LENGTHS.notes, false)
		]);
		if (lengthError) {
			throw error(400, lengthError);
		}

		// Validate email format
		if (!isValidEmail(attendeeEmail)) {
			throw error(400, 'Invalid email address');
		}

		// Verify Turnstile token (fail closed whenever TURNSTILE_SECRET_KEY is configured)
		if (env.TURNSTILE_SECRET_KEY) {
			if (!turnstileToken) {
				throw error(400, 'Turnstile verification required');
			}
			const verification = await verifyTurnstileToken({
				secret: env.TURNSTILE_SECRET_KEY,
				token: turnstileToken,
				remoteip: request.headers.get('CF-Connecting-IP') || undefined,
				expectedAction: BOOKING_TURNSTILE_ACTION,
				expectedHostnames: resolveExpectedTurnstileHostnames(env)
			});

			if (!verification.ok) {
				throw error(403, 'Turnstile verification failed');
			}
		}

		const db = getDb(env);
		if (!db) {
			throw error(500, 'Database not available');
		}

		// Get the first (and only) user for single-user setup
		const user = await db.queryOne<{
			id: string;
			email: string;
			name: string;
			slug: string;
			contact_email: string | null;
			settings: Record<string, unknown> | string | null;
			brand_color: string | null;
			outlook_refresh_token: string | null;
			timezone: string | null;
		}>('SELECT id, email, name, slug, contact_email, settings, brand_color, outlook_refresh_token, timezone FROM users LIMIT 1');

		if (!user) {
			throw error(404, 'User not found');
		}

		const eventType = await db.queryOne<{
			id: string;
			name: string;
			duration: number;
			description: string;
			invite_calendar: string | null;
			availability_calendars: string | null;
			google_calendar_ids: string | null;
			buffer_minutes: number | null;
			min_notice_minutes: number | null;
			max_advance_days: number | null;
		}>(
			`SELECT id, name, duration_minutes as duration, description, invite_calendar, availability_calendars, google_calendar_ids,
				buffer_minutes, min_notice_minutes, max_advance_days
			FROM event_types WHERE user_id = ? AND slug = ? AND is_active = TRUE`,
			[user.id, eventSlug]
		);

		if (!eventType) {
			throw error(404, 'Event type not found or inactive');
		}

		const userSettings = parseUserSettings<{
			defaultInviteCalendar?: string;
			defaultAvailabilityCalendars?: string;
			selectedGoogleCalendars?: string[];
			googleAllEventsBusyCalendars?: string[];
		}>(user.settings);

		// Get calendar settings: use event type override if set, otherwise use global settings
		// Fall back to Google if Outlook was selected but is no longer connected
		const outlookConnected = !!user.outlook_refresh_token;
		const outlookConfigured = !!(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET);
		let inviteCalendar = eventType.invite_calendar || userSettings.defaultInviteCalendar || 'google';
		if (inviteCalendar === 'outlook' && (!outlookConnected || !outlookConfigured)) {
			inviteCalendar = 'google'; // Fall back to Google
		}

		// The end time always follows from the event duration, never from the client
		const startDateTime = new Date(startTime);
		if (Number.isNaN(startDateTime.getTime())) {
			throw error(400, 'Invalid start time');
		}
		const endDateTime = new Date(startDateTime.getTime() + eventType.duration * 60 * 1000);
		const startIso = startDateTime.toISOString();
		const endIso = endDateTime.toISOString();

		// Verify the slot is still offered: inside the (event specific) hours, outside the
		// notice and booking window, not clashing with calendars, bookings or the buffer
		const hostTimezone = user.timezone || 'UTC';
		const hostDate = new Intl.DateTimeFormat('en-CA', {
			timeZone: hostTimezone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).format(startDateTime);
		const rulesByDay = await loadRulesByDay(db, user.id, eventType.id);
		const hostDayOfWeek = new Date(`${hostDate}T12:00:00Z`).getUTCDay();
		const busy = await loadBusyTimes(
			env,
			db,
			user.id,
			userSettings,
			eventType.availability_calendars,
			new Date(startDateTime.getTime() - 24 * 60 * 60 * 1000),
			new Date(startDateTime.getTime() + 48 * 60 * 60 * 1000),
			eventType.google_calendar_ids,
			hostTimezone
		);
		const offered = generateSlots({
			dateStr: hostDate,
			rules: rulesByDay.get(hostDayOfWeek) ?? [],
			durationMinutes: eventType.duration,
			timezone: hostTimezone,
			busy,
			limits: resolveEventLimits(eventType)
		});

		if (!offered.some((slot) => slot.start === startIso)) {
			throw error(409, 'This time slot is no longer available');
		}

		// Create calendar event in the selected calendar only (one calendar sends the invite)
		let googleEventId: string | null = null;
		let outlookEventId: string | null = null;
		let meetingUrl: string | null = null;
		const tokenOpts = { encryptionKey: getTokenEncryptionKey(env), kv: env.KV };

		if (inviteCalendar === 'google') {
			// Create Google Calendar event with Google Meet
			try {
				const accessToken = await getValidAccessToken(
					db,
					user.id,
					env.GOOGLE_CLIENT_ID,
					env.GOOGLE_CLIENT_SECRET,
					tokenOpts
				);

				const calendarEvent = await createCalendarEvent(accessToken, {
					summary: `${eventType.name} with ${attendeeName}`,
					description: `${eventType.description || ''}\n\nAttendee: ${attendeeName} (${attendeeEmail})${notes ? `\n\nNotes from attendee:\n${notes}` : ''}`,
					start: {
						dateTime: startDateTime.toISOString(),
						timeZone: 'UTC'
					},
					end: {
						dateTime: endDateTime.toISOString(),
						timeZone: 'UTC'
					},
					attendees: [
						{ email: attendeeEmail }
					],
					conferenceData: {
						createRequest: {
							requestId: crypto.randomUUID(),
							conferenceSolutionKey: { type: 'hangoutsMeet' }
						}
					}
				});

				googleEventId = calendarEvent.id;
				meetingUrl = calendarEvent.hangoutLink || null;
			} catch (err) {
				console.error('Error creating Google Calendar event:', err);
				// Continue without Google Calendar event if there's an error
			}
		} else if (inviteCalendar === 'outlook' && env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET) {
			// Create Outlook Calendar event with Teams meeting
			try {
				const outlookToken = await getValidOutlookAccessToken(
					db,
					user.id,
					env.MICROSOFT_CLIENT_ID,
					env.MICROSOFT_CLIENT_SECRET,
					tokenOpts
				);

				const outlookEvent = await createOutlookCalendarEvent(outlookToken, {
					summary: `${eventType.name} with ${attendeeName}`,
					description: `${eventType.description || ''}\n\nAttendee: ${attendeeName} (${attendeeEmail})${notes ? `\n\nNotes from attendee:\n${notes}` : ''}`,
					startTime: startDateTime.toISOString(),
					endTime: endDateTime.toISOString(),
					attendeeEmail,
					hostEmail: user.email,
					createTeamsMeeting: true
				});

				outlookEventId = outlookEvent.id;
				if (outlookEvent.onlineMeeting?.joinUrl) {
					meetingUrl = outlookEvent.onlineMeeting.joinUrl;
				}
			} catch (err) {
				console.error('Error creating Outlook Calendar event:', err);
				// Continue without Outlook Calendar event if there's an error
			}
		}

		// Create booking in database
		const insertedBooking = await db.queryOne<{ id: string }>(
			`INSERT INTO bookings (
				user_id, event_type_id, start_time, end_time,
				attendee_name, attendee_email, attendee_notes, status,
				google_event_id, outlook_event_id, meeting_url, created_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?, CURRENT_TIMESTAMP)
			RETURNING id`,
			[
				user.id,
				eventType.id,
				startIso,
				endIso,
				attendeeName,
				attendeeEmail,
				notes || null,
				googleEventId,
				outlookEventId,
				meetingUrl
			]
		);
		const bookingId = insertedBooking?.id || '';

		// Invalidate availability cache
		await env.KV.delete(`availability:${eventSlug}:${hostDate}`);
		await env.KV.delete(`availability:month:${eventSlug}:${hostDate.slice(0, 7)}`);

		// Send booking confirmation email (Cloudflare Email Sending or Emailit)
		if (isEmailConfigured(env)) {
			try {
				// Parse user settings for time format
				const parsedSettings = parseUserSettings<{ timeFormat?: string }>(user.settings);
				const timeFormat: '12h' | '24h' = parsedSettings.timeFormat === '24h' ? '24h' : '12h';

				// Use contact email for reply-to if available
				const replyToEmail = user.contact_email || user.email;

				// Get email templates to check if confirmation is enabled
				const templates = await getEmailTemplates(db, user.id);
				const confirmationEnabled = isEmailEnabled(templates, 'confirmation');

				const emailData = {
					attendeeName,
					attendeeEmail,
					eventName: eventType.name,
					eventDescription: eventType.description || '',
					startTime: startDateTime,
					endTime: endDateTime,
					meetingUrl,
					meetingType: (inviteCalendar === 'outlook' ? 'teams' : 'google_meet') as 'google_meet' | 'teams',
					bookingId,
					hostName: user.name,
					hostEmail: user.email,
					hostContactEmail: user.contact_email || undefined,
					appUrl: (env.APP_URL || '').trim().replace(/\/+$/, ''),
					timeFormat,
					timezone: isValidTimezone(timezone) ? timezone : 'UTC',
					brandColor: user.brand_color || undefined,
					attendeeNotes: notes || undefined
				};

				if (confirmationEnabled) {
					const template = templates.get('confirmation');
					await sendBookingEmail(
						{
							...emailData,
							customMessage: template?.custom_message
						},
						{
							...resolveEmailConfig(env, user.email, replyToEmail),
							replyTo: replyToEmail
						},
						template?.subject || undefined
					);
				}

				// Send admin notification email to contact_email (or fallback to main email) using host timezone
				await sendAdminNotificationEmail(
					{
						...emailData,
						timezone: isValidTimezone(hostTimezone) ? hostTimezone : 'UTC'
					},
					user.contact_email || user.email,
					resolveEmailConfig(env, user.email)
				);

				// Schedule reminder emails
				const reminderTypes: EmailTemplateType[] = ['reminder_24h', 'reminder_1h'];
				const reminderOffsets: Record<string, number> = {
					'reminder_24h': 24 * 60 * 60 * 1000, // 24 hours
					'reminder_1h': 60 * 60 * 1000 // 1 hour
				};

				for (const reminderType of reminderTypes) {
					if (isEmailEnabled(templates, reminderType)) {
						const scheduledFor = new Date(startDateTime.getTime() - reminderOffsets[reminderType]);
						// Only schedule if the reminder time is in the future
						if (scheduledFor > new Date()) {
							await db.execute(
								`INSERT INTO scheduled_emails (booking_id, template_type, scheduled_for) VALUES (?, ?, ?)`,
								[bookingId, reminderType, scheduledFor.toISOString()]
							);
						}
					}
				}
			} catch (emailError) {
				console.error('Failed to send confirmation email:', emailError);
			}
		}

		return json({
			success: true,
			bookingId,
			meetingUrl,
			meetingType: inviteCalendar === 'outlook' ? 'teams' : 'google_meet'
		});
	} catch (err: any) {
		console.error('Booking creation error:', err);
		if (err?.status) throw err; // Re-throw SvelteKit errors
		throw error(500, 'Failed to create booking');
	}
};
