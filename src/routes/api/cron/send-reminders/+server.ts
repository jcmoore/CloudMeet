/**
 * Cron endpoint for sending scheduled reminder emails
 * Should be called periodically (e.g., every 5 minutes) via external cron service
 * or Cloudflare Workers Cron Triggers
 *
 * Security: Uses a secret token to prevent unauthorized calls
 *
 * The reminder gate (an R2 object) lets most runs return without touching the
 * database, so a scale-to-zero Postgres compute can sleep between reminders.
 */

import { json, error, type RequestEvent } from '@sveltejs/kit';
import {
	sendReminderEmail,
	getEmailTemplates,
	isEmailConfigured,
	resolveEmailConfig,
	type EmailTemplateType
} from '$lib/server/email';
import { timingSafeSecretEqual } from '$lib/server/crypto';
import { getDb } from '$lib/server/db';
import { parseUserSettings } from '$lib/server/busy';
import { isValidTimezone } from '$lib/server/validation';
import { checkReminderGate, findNextReminderDue, recordReminderGateClean } from '$lib/server/reminders';

export const GET = async ({ request, platform }: RequestEvent) => {
	const env = platform?.env;
	if (!env) {
		throw error(500, 'Platform env not available');
	}

	// Fail closed: require CRON_SECRET and authenticate via request headers only
	if (!env.CRON_SECRET) {
		throw error(503, 'Cron secret not configured');
	}

	const authHeader = request.headers.get('authorization');
	const bearerMatch = authHeader ? /^Bearer\s+(.+)$/i.exec(authHeader.trim()) : null;
	const providedSecret = bearerMatch?.[1] || request.headers.get('x-cron-secret') || '';

	if (!providedSecret || !(await timingSafeSecretEqual(providedSecret, env.CRON_SECRET))) {
		throw error(401, 'Unauthorized');
	}

	const now = new Date();
	const gate = await checkReminderGate(env.REMINDER_GATE, now);
	if (!gate.query) {
		return json({ success: true, timestamp: now.toISOString(), processed: 0, gate: gate.reason, nextDue: gate.nextDue });
	}

	const db = getDb(env);
	if (!db) {
		throw error(500, 'Database not available');
	}

	try {
		// Get pending emails that are scheduled to be sent now or in the past
		const pendingEmails = await db.query<{
			id: string;
			booking_id: string;
			template_type: string;
			scheduled_for: string;
			attendee_name: string;
			attendee_email: string;
			start_time: string;
			end_time: string;
			meeting_url: string | null;
			status: string;
			event_name: string;
			event_description: string | null;
			invite_calendar: string | null;
			user_id: string;
			host_name: string;
			host_email: string;
			contact_email: string | null;
			settings: Record<string, unknown> | string | null;
			brand_color: string | null;
			timezone: string | null;
		}>(
			`SELECT se.id, se.booking_id, se.template_type, se.scheduled_for,
				b.attendee_name, b.attendee_email, b.start_time, b.end_time, b.meeting_url, b.status,
				e.name as event_name, e.description as event_description, e.invite_calendar,
				u.id as user_id, u.name as host_name, u.email as host_email, u.contact_email, u.settings, u.brand_color, u.timezone
			FROM scheduled_emails se
			JOIN bookings b ON se.booking_id = b.id
			JOIN event_types e ON b.event_type_id = e.id
			JOIN users u ON b.user_id = u.id
			WHERE se.status = 'pending'
			AND se.scheduled_for <= ?
			AND b.status = 'confirmed'
			ORDER BY se.scheduled_for ASC
			LIMIT 50`,
			[now.toISOString()]
		);

		const results = {
			processed: 0,
			sent: 0,
			skipped: 0,
			failed: 0,
			errors: [] as string[]
		};

		for (const email of pendingEmails) {
			results.processed++;

			try {
				// Skip if the meeting has already passed
				const meetingStart = new Date(email.start_time);
				if (meetingStart < now) {
					await db.execute(
						`UPDATE scheduled_emails SET status = 'cancelled', error_message = 'Meeting already passed' WHERE id = ?`,
						[email.id]
					);
					results.skipped++;
					continue;
				}

				// Get user's email templates to check if still enabled and get custom settings
				const templates = await getEmailTemplates(db, email.user_id);
				const template = templates.get(email.template_type as EmailTemplateType);

				// Skip if template is disabled
				if (template && !template.is_enabled) {
					await db.execute(
						`UPDATE scheduled_emails SET status = 'cancelled', error_message = 'Template disabled' WHERE id = ?`,
						[email.id]
					);
					results.skipped++;
					continue;
				}

				// Send the reminder email
				if (isEmailConfigured(env)) {
					// Parse user settings for time format
					const settings = parseUserSettings<{ timeFormat?: string }>(email.settings);
					const timeFormat: '12h' | '24h' = settings.timeFormat === '24h' ? '24h' : '12h';

					const replyToEmail = email.contact_email || email.host_email;

					await sendReminderEmail(
						{
							attendeeName: email.attendee_name,
							attendeeEmail: email.attendee_email,
							eventName: email.event_name,
							eventDescription: email.event_description || '',
							startTime: new Date(email.start_time),
							endTime: new Date(email.end_time),
							meetingUrl: email.meeting_url,
							meetingType: email.invite_calendar === 'outlook' ? 'teams' : 'google_meet',
							bookingId: email.booking_id,
							hostName: email.host_name,
							hostEmail: email.host_email,
							hostContactEmail: email.contact_email || undefined,
							appUrl: (env.APP_URL || '').trim().replace(/\/+$/, ''),
							customMessage: template?.custom_message,
							timeFormat,
							timezone: isValidTimezone(email.timezone) ? email.timezone : 'UTC',
							brandColor: email.brand_color || undefined
						},
						email.template_type as 'reminder_24h' | 'reminder_1h' | 'reminder_30m',
						{
							...resolveEmailConfig(env, email.host_email, replyToEmail),
							replyTo: replyToEmail
						},
						template?.subject || undefined
					);

					// Mark as sent
					await db.execute(
						`UPDATE scheduled_emails SET status = 'sent', sent_at = CURRENT_TIMESTAMP WHERE id = ?`,
						[email.id]
					);
					results.sent++;
				} else {
					// No email config - mark as failed
					await db.execute(
						`UPDATE scheduled_emails SET status = 'failed', error_message = 'Email provider not configured' WHERE id = ?`,
						[email.id]
					);
					results.failed++;
				}
			} catch (err: any) {
				console.error(`Failed to send reminder email ${email.id}:`, err);
				await db.execute(
					`UPDATE scheduled_emails SET status = 'failed', error_message = ? WHERE id = ?`,
					[err.message || 'Unknown error', email.id]
				);
				results.failed++;
				results.errors.push(`Email ${email.id}: Failed to send reminder`);
			}
		}

		// Store when the database next needs checking. Left dirty (and retried next run)
		// if a writer marked the gate while this run was working.
		const nextDue = await findNextReminderDue(db);
		const gateWrite = await recordReminderGateClean(env.REMINDER_GATE, gate.etag, nextDue, now);

		return json({
			success: true,
			timestamp: now.toISOString(),
			...results,
			gate: gate.reason,
			gateWrite,
			nextDue
		});
	} catch (err: any) {
		console.error('Cron send-reminders error:', err);
		throw error(500, 'Failed to process reminder emails');
	}
};
