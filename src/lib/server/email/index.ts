/**
 * Email service supporting Cloudflare Email Sending (native [[send_email]] binding)
 * with fallback to the Emailit REST API.
 *
 * This is the main entry point for the email module.
 * It re-exports types, formatters, and templates, and provides send functions.
 */

// Re-export types
export type {
	BookingEmailData,
	RescheduleEmailData,
	RescheduleProposalEmailData,
	EmailTemplate,
	EmailTemplateType
} from './types';

// Re-export formatters
export { createEmailFormatters, replaceSubjectVariables } from './formatters';

// Re-export template generators
export {
	generateBookingEmail,
	generateBookingEmailText,
	generateCancellationEmail,
	generateAdminCancellationEmail,
	generateRescheduleEmail,
	generateRescheduleProposalEmail,
	generateAdminRescheduleEmail,
	generateReminderEmail,
	getDefaultReminderSubject,
	generateAdminNotificationEmail
} from './templates';

import type {
	BookingEmailData,
	RescheduleEmailData,
	RescheduleProposalEmailData,
	EmailTemplate,
	EmailTemplateType
} from './types';
import type { Database } from '../db';
import { formatFromHeader, sanitizeHeaderValue } from '../validation';
import { replaceSubjectVariables } from './formatters';
import {
	generateBookingEmail,
	generateBookingEmailText,
	generateCancellationEmail,
	generateAdminCancellationEmail,
	generateRescheduleEmail,
	generateRescheduleProposalEmail,
	generateAdminRescheduleEmail,
	generateReminderEmail,
	getDefaultReminderSubject,
	generateAdminNotificationEmail
} from './templates';

/**
 * Email configuration for sending via Cloudflare SendEmail binding or Emailit API
 */
export interface EmailConfig {
	emailBinding?: SendEmail;
	apiKey?: string;
	from: string;
	replyTo?: string;
}

/**
 * Returns true if either Cloudflare Email Sending or Emailit is configured.
 */
export function isEmailConfigured(
	env: { EMAIL?: SendEmail; EMAILIT_API_KEY?: string } | undefined
): boolean {
	return Boolean(env?.EMAIL || env?.EMAILIT_API_KEY?.trim());
}

/**
 * Build an EmailConfig from Cloudflare Worker environment bindings and secrets.
 */
export function resolveEmailConfig(
	env: { EMAIL?: SendEmail; EMAILIT_API_KEY?: string; EMAIL_FROM?: string },
	fallbackFrom: string,
	replyTo?: string
): EmailConfig {
	return {
		emailBinding: env.EMAIL,
		apiKey: env.EMAILIT_API_KEY?.trim() || undefined,
		from: env.EMAIL_FROM?.trim() || fallbackFrom,
		replyTo
	};
}

/**
 * Convert HTML email content into a readable plain-text fallback.
 */
export function htmlToPlainText(html: string): string {
	return html
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<style\b[\s\S]*?<\/style>/gi, '')
		.replace(/<script\b[\s\S]*?<\/script>/gi, '')
		.replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_match, href, text) => {
			const cleanText = text.replace(/<[^>]+>/g, '').trim();
			const decodedHref = href.replace(/&amp;/g, '&');
			return !cleanText || cleanText.includes(decodedHref)
				? cleanText || decodedHref
				: `${cleanText} (${decodedHref})`;
		})
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/(?:p|div|tr|li|h[1-6])>/gi, '\n')
		.replace(/<[^>]+>/g, '')
		.replace(/&nbsp;/gi, ' ')
		.replace(/&amp;/gi, '&')
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&quot;/gi, '"')
		.replace(/&#39;/g, "'")
		.split('\n')
		.map((line) => line.replace(/[ \t]+/g, ' ').trim())
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/**
 * Send a transactional email using Cloudflare Email Sending (preferred) or Emailit API.
 */
export async function sendTransactionalEmail(
	payload: {
		fromName: string;
		to: string;
		subject: string;
		html: string;
		text?: string;
	},
	config: EmailConfig
): Promise<void> {
	const cleanName = sanitizeHeaderValue(payload.fromName);
	const cleanFrom = sanitizeHeaderValue(config.from);
	const cleanTo = sanitizeHeaderValue(payload.to);
	const cleanReplyTo = config.replyTo ? sanitizeHeaderValue(config.replyTo) : undefined;
	const cleanSubject = sanitizeHeaderValue(payload.subject);
	const textBody = payload.text?.trim() || htmlToPlainText(payload.html);

	if (config.emailBinding) {
		const message: EmailMessageBuilder = {
			from: cleanName ? { name: cleanName, email: cleanFrom } : cleanFrom,
			to: cleanTo,
			subject: cleanSubject,
			html: payload.html,
			text: textBody,
			...(cleanReplyTo ? { replyTo: cleanReplyTo } : {})
		};
		await config.emailBinding.send(message);
		return;
	}

	if (config.apiKey) {
		const response = await fetch('https://api.emailit.com/v2/emails', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${config.apiKey}`
			},
			body: JSON.stringify({
				from: formatFromHeader(payload.fromName, config.from),
				to: cleanTo,
				...(cleanReplyTo ? { reply_to: cleanReplyTo } : {}),
				subject: cleanSubject,
				text: textBody,
				html: payload.html
			})
		});

		if (!response.ok) {
			const error = await response.text();
			throw new Error(`Failed to send email (${response.status}): ${error}`);
		}
		return;
	}

	throw new Error('Email provider not configured');
}

/**
 * Send booking confirmation email
 */
export async function sendBookingEmail(
	data: BookingEmailData,
	config: EmailConfig & { replyTo: string },
	customSubject?: string
): Promise<void> {
	const htmlBody = generateBookingEmail(data);
	const textBody = generateBookingEmailText(data);
	const subject = customSubject
		? replaceSubjectVariables(customSubject, data)
		: `Meeting Confirmed: ${data.eventName} with ${data.hostName}`;

	try {
		await sendTransactionalEmail(
			{
				fromName: data.hostName,
				to: data.attendeeEmail,
				subject,
				html: htmlBody,
				text: textBody
			},
			config
		);
	} catch (error) {
		console.error('Email sending error:', error);
		throw error;
	}
}

/**
 * Send cancellation email
 */
export async function sendCancellationEmail(
	data: BookingEmailData,
	config: EmailConfig & { replyTo: string },
	customSubject?: string
): Promise<void> {
	const htmlBody = generateCancellationEmail(data);
	const subject = customSubject
		? replaceSubjectVariables(customSubject, data)
		: `Meeting Cancelled: ${data.eventName}`;

	try {
		await sendTransactionalEmail(
			{
				fromName: data.hostName,
				to: data.attendeeEmail,
				subject,
				html: htmlBody
			},
			config
		);
	} catch (error) {
		console.error('Cancellation email error:', error);
		throw error;
	}
}

/**
 * Send reschedule email
 */
export async function sendRescheduleEmail(
	data: RescheduleEmailData,
	config: EmailConfig & { replyTo: string },
	customSubject?: string
): Promise<void> {
	const htmlBody = generateRescheduleEmail(data);
	const subject = customSubject
		? replaceSubjectVariables(customSubject, data)
		: `Meeting Rescheduled: ${data.eventName} with ${data.hostName}`;

	try {
		await sendTransactionalEmail(
			{
				fromName: data.hostName,
				to: data.attendeeEmail,
				subject,
				html: htmlBody
			},
			config
		);
	} catch (error) {
		console.error('Reschedule email error:', error);
		throw error;
	}
}

/**
 * Send host-initiated reschedule proposal email
 */
export async function sendRescheduleProposalEmail(
	data: RescheduleProposalEmailData,
	config: EmailConfig
): Promise<void> {
	const htmlBody = generateRescheduleProposalEmail(data);

	try {
		await sendTransactionalEmail(
			{
				fromName: data.hostName,
				to: data.attendeeEmail,
				subject: `Reschedule Request: ${data.eventName} with ${data.hostName}`,
				html: htmlBody
			},
			config
		);
	} catch (error) {
		console.error('Reschedule proposal email error:', error);
		throw error;
	}
}

/**
 * Send reminder email
 */
export async function sendReminderEmail(
	data: BookingEmailData,
	reminderType: 'reminder_24h' | 'reminder_1h' | 'reminder_30m',
	config: EmailConfig & { replyTo: string },
	customSubject?: string
): Promise<void> {
	const htmlBody = generateReminderEmail(data, reminderType);
	const subject = customSubject
		? replaceSubjectVariables(customSubject, data)
		: getDefaultReminderSubject(data, reminderType);

	try {
		await sendTransactionalEmail(
			{
				fromName: data.hostName,
				to: data.attendeeEmail,
				subject,
				html: htmlBody
			},
			config
		);
	} catch (error) {
		console.error('Reminder email error:', error);
		throw error;
	}
}

/**
 * Send admin notification email when a booking is made
 */
export async function sendAdminNotificationEmail(
	data: BookingEmailData,
	adminEmail: string,
	config: EmailConfig
): Promise<void> {
	const htmlBody = generateAdminNotificationEmail(data);

	try {
		await sendTransactionalEmail(
			{
				fromName: 'CloudMeet',
				to: adminEmail,
				subject: `New Booking: ${data.eventName} with ${data.attendeeName}`,
				html: htmlBody
			},
			config
		);
	} catch (error) {
		console.error('Admin notification email error:', error);
		throw error;
	}
}

/**
 * Send admin notification for cancellation
 */
export async function sendAdminCancellationNotification(
	data: BookingEmailData,
	adminEmail: string,
	config: EmailConfig
): Promise<void> {
	const htmlBody = generateAdminCancellationEmail(data);

	try {
		await sendTransactionalEmail(
			{
				fromName: 'CloudMeet',
				to: adminEmail,
				subject: `Booking Cancelled: ${data.eventName} with ${data.attendeeName}`,
				html: htmlBody
			},
			config
		);
	} catch (error) {
		console.error('Admin cancellation notification error:', error);
		throw error;
	}
}

/**
 * Send admin notification for reschedule
 */
export async function sendAdminRescheduleNotification(
	data: RescheduleEmailData,
	adminEmail: string,
	config: EmailConfig
): Promise<void> {
	const htmlBody = generateAdminRescheduleEmail(data);

	try {
		await sendTransactionalEmail(
			{
				fromName: 'CloudMeet',
				to: adminEmail,
				subject: `Booking Rescheduled: ${data.eventName} with ${data.attendeeName}`,
				html: htmlBody
			},
			config
		);
	} catch (error) {
		console.error('Admin reschedule notification error:', error);
		throw error;
	}
}

/**
 * Get email templates for a user
 */
export async function getEmailTemplates(
	db: Database,
	userId: string
): Promise<Map<EmailTemplateType, EmailTemplate>> {
	const templates = await db.query<{
		template_type: EmailTemplateType;
		is_enabled: boolean | number;
		subject: string | null;
		custom_message: string | null;
	}>('SELECT template_type, is_enabled, subject, custom_message FROM email_templates WHERE user_id = ?', [
		userId
	]);

	const map = new Map<EmailTemplateType, EmailTemplate>();
	for (const t of templates) {
		map.set(t.template_type, {
			template_type: t.template_type,
			is_enabled: Boolean(t.is_enabled),
			subject: t.subject,
			custom_message: t.custom_message
		});
	}
	return map;
}

/**
 * Check if a specific email type is enabled
 */
export function isEmailEnabled(
	templates: Map<EmailTemplateType, EmailTemplate>,
	type: EmailTemplateType
): boolean {
	const template = templates.get(type);
	// Default to enabled if no template exists
	return template ? template.is_enabled : true;
}
