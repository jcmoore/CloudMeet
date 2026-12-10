/**
 * Reschedule email templates
 */

import type { RescheduleEmailData, RescheduleProposalEmailData } from '../types';
import { createEmailFormatters } from '../formatters';
import {
	escapeHtml,
	escapeHtmlWithBreaks,
	sanitizeBrandColor,
	sanitizeSafeUrl
} from '../../validation';
import { generateBaseEmail, generateActionButton, generateManagementLinks, generateYourMessageCard, generateAttendeeNotesCard } from './base';

/**
 * Generate HTML email for reschedule
 */
export function generateRescheduleEmail(data: RescheduleEmailData): string {
	const { formatDate, formatTimeRange } = createEmailFormatters(data.timeFormat, data.timezone);
	const brandColor = sanitizeBrandColor(data.brandColor);

	const cancelUrl = `${data.appUrl}/cancel/${encodeURIComponent(data.bookingId)}`;
	const rescheduleUrl = `${data.appUrl}/reschedule/${encodeURIComponent(data.bookingId)}`;

	const headerContent = `
		<h1 style="margin: 0; color: #ffffff; font-size: 28px; font-weight: 700;">Meeting Rescheduled</h1>
	`;

	const customMessageSection = data.customMessage ? `
		<p style="margin: 0 0 30px; color: #4b5563; font-size: 16px; line-height: 24px; padding: 16px; background-color: #f9fafb; border-radius: 8px; border-left: 4px solid #f97316;">
			${escapeHtmlWithBreaks(data.customMessage)}
		</p>
	` : '';

	const attendeeNotesSection = data.attendeeNotes
		? generateYourMessageCard(data.attendeeNotes)
		: '';

	const meetingLabel = data.meetingType === 'teams' ? 'Join Microsoft Teams Meeting' : 'Join Google Meet';
	const actionButton = data.meetingUrl
		? generateActionButton(data.meetingUrl, meetingLabel, brandColor)
		: '';

	const managementLinks = generateManagementLinks(rescheduleUrl, cancelUrl, brandColor)
		.replace('Reschedule</a>', 'Reschedule Again</a>');

	const bodyContent = `
		<p style="margin: 0 0 20px; color: #4b5563; font-size: 16px; line-height: 24px;">
			Hi <strong>${escapeHtml(data.attendeeName)}</strong>,
		</p>
		<p style="margin: 0 0 30px; color: #4b5563; font-size: 16px; line-height: 24px;">
			Your meeting with <strong>${escapeHtml(data.hostName)}</strong> has been rescheduled to a new time.
		</p>
		${customMessageSection}
		${attendeeNotesSection}

		<!-- Old time crossed out -->
		<table role="presentation" style="width: 100%; border-collapse: collapse; background-color: #fef2f2; border-radius: 8px; border: 1px solid #fecaca; margin-bottom: 16px;">
			<tr>
				<td style="padding: 16px;">
					<div style="color: #991b1b; font-size: 12px; font-weight: 600; text-transform: uppercase; margin-bottom: 8px;">Previous Time</div>
					<div style="color: #991b1b; font-size: 16px; text-decoration: line-through;">${escapeHtml(formatDate(data.oldStartTime))} at ${escapeHtml(formatTimeRange(data.oldStartTime, data.oldEndTime))}</div>
				</td>
			</tr>
		</table>

		<!-- New time highlighted -->
		<table role="presentation" style="width: 100%; border-collapse: collapse; background-color: #f0fdf4; border-radius: 8px; border: 1px solid #bbf7d0; margin-bottom: 30px;">
			<tr>
				<td style="padding: 16px;">
					<div style="color: #166534; font-size: 12px; font-weight: 600; text-transform: uppercase; margin-bottom: 8px;">New Time</div>
					<div style="color: #166534; font-size: 16px; font-weight: 600;">${escapeHtml(formatDate(data.startTime))} at ${escapeHtml(formatTimeRange(data.startTime, data.endTime))}</div>
				</td>
			</tr>
		</table>

		${actionButton}
		${managementLinks}
	`;

	return generateBaseEmail({
		title: 'Meeting Rescheduled',
		headerGradient: 'linear-gradient(135deg, #f97316 0%, #ea580c 100%)',
		headerContent,
		bodyContent,
		footerContent: `This is an automated email from ${escapeHtml(data.hostName)}'s meeting scheduler.`,
		hostName: data.hostName
	});
}

/**
 * Generate HTML email for host-initiated reschedule proposal
 */
export function generateRescheduleProposalEmail(data: RescheduleProposalEmailData): string {
	const { formatDate, formatTimeRange } = createEmailFormatters(data.timeFormat, data.timezone);
	const safeColor = sanitizeBrandColor(data.brandColor);
	const safeResponseUrl = sanitizeSafeUrl(data.responseUrl) || '';

	const headerContent = `
		<h1 style="margin: 0; color: #ffffff; font-size: 28px; font-weight: 700;">Reschedule Request</h1>
	`;

	const customMessageSection = data.message ? `
		<div style="margin: 0 0 24px; padding: 16px; background-color: #f9fafb; border-radius: 8px; border-left: 4px solid #f59e0b;">
			<p style="margin: 0; color: #4b5563; font-size: 15px; line-height: 22px;">${escapeHtmlWithBreaks(data.message)}</p>
		</div>
	` : '';

	const actionButtons = safeResponseUrl ? `
		<table role="presentation" style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
			<tr>
				<td align="center">
					<a href="${escapeHtml(safeResponseUrl)}?action=accept" style="display: inline-block; padding: 14px 24px; background-color: #10b981; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 14px; margin: 6px 8px;">Accept New Time</a>
					<a href="${escapeHtml(safeResponseUrl)}?action=decline" style="display: inline-block; padding: 14px 24px; background-color: #ef4444; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 14px; margin: 6px 8px;">Decline</a>
				</td>
			</tr>
		</table>

		<p style="margin: 0; color: #6b7280; font-size: 14px; line-height: 20px; text-align: center;">
			Or <a href="${escapeHtml(safeResponseUrl)}?action=counter" style="color: ${safeColor}; text-decoration: none;">propose a different time</a>
		</p>
	` : '';

	const bodyContent = `
		<p style="margin: 0 0 20px; color: #4b5563; font-size: 16px; line-height: 24px;">
			Hi <strong>${escapeHtml(data.attendeeName)}</strong>,
		</p>
		<p style="margin: 0 0 24px; color: #4b5563; font-size: 16px; line-height: 24px;">
			<strong>${escapeHtml(data.hostName)}</strong> would like to reschedule your meeting (<strong>${escapeHtml(data.eventName)}</strong>).
		</p>

		${customMessageSection}

		<!-- Original time -->
		<table role="presentation" style="width: 100%; border-collapse: collapse; background-color: #fef2f2; border-radius: 8px; border: 1px solid #fecaca; margin-bottom: 16px;">
			<tr>
				<td style="padding: 16px;">
					<div style="color: #991b1b; font-size: 12px; font-weight: 600; margin-bottom: 8px; text-transform: uppercase;">Original Time</div>
					<div style="color: #111827; font-size: 15px; font-weight: 500; text-decoration: line-through;">${escapeHtml(formatDate(data.oldStartTime))}</div>
					<div style="color: #6b7280; font-size: 14px; text-decoration: line-through;">${escapeHtml(formatTimeRange(data.oldStartTime, data.oldEndTime))}</div>
				</td>
			</tr>
		</table>

		<!-- Proposed time -->
		<table role="presentation" style="width: 100%; border-collapse: collapse; background-color: #f0fdf4; border-radius: 8px; border: 1px solid #bbf7d0; margin-bottom: 30px;">
			<tr>
				<td style="padding: 16px;">
					<div style="color: #166534; font-size: 12px; font-weight: 600; margin-bottom: 8px; text-transform: uppercase;">Proposed Time</div>
					<div style="color: #111827; font-size: 15px; font-weight: 500;">${escapeHtml(formatDate(data.newStartTime))}</div>
					<div style="color: #6b7280; font-size: 14px;">${escapeHtml(formatTimeRange(data.newStartTime, data.newEndTime))}</div>
				</td>
			</tr>
		</table>

		${actionButtons}
	`;

	return generateBaseEmail({
		title: 'Reschedule Request',
		headerGradient: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
		headerContent,
		bodyContent,
		footerContent: `This reschedule request was sent by ${escapeHtml(data.hostName)}.`,
		hostName: data.hostName
	});
}

/**
 * Generate admin reschedule notification email
 */
export function generateAdminRescheduleEmail(data: RescheduleEmailData): string {
	const { formatDate, formatTimeRange } = createEmailFormatters(data.timeFormat, data.timezone);
	const brandColor = sanitizeBrandColor(data.brandColor);

	const headerContent = `
		<h1 style="margin: 0; color: #ffffff; font-size: 28px; font-weight: 700;">Booking Rescheduled</h1>
	`;

	const attendeeNotesSection = data.attendeeNotes
		? generateAttendeeNotesCard(data.attendeeName, data.attendeeNotes)
		: '';

	const adminMeetingLabel = data.meetingType === 'teams' ? 'Join Microsoft Teams Meeting' : 'Join Google Meet';
	const actionButton = data.meetingUrl
		? generateActionButton(data.meetingUrl, adminMeetingLabel, brandColor)
		: '';

	const bodyContent = `
		<p style="margin: 0 0 20px; color: #4b5563; font-size: 16px; line-height: 24px;">
			A meeting has been rescheduled.
		</p>

		<table role="presentation" style="width: 100%; border-collapse: collapse; background-color: #f9fafb; border-radius: 8px; border: 1px solid #e5e7eb; margin-bottom: 20px;">
			<tr>
				<td style="padding: 24px;">
					<div style="margin-bottom: 12px;">
						<div style="color: #6b7280; font-size: 14px; margin-bottom: 4px;">Attendee</div>
						<div style="color: #111827; font-size: 16px; font-weight: 500;">${escapeHtml(data.attendeeName)}</div>
						<div style="color: #6b7280; font-size: 14px;">${escapeHtml(data.attendeeEmail)}</div>
					</div>

					<div>
						<div style="color: #6b7280; font-size: 14px; margin-bottom: 4px;">Event</div>
						<div style="color: #111827; font-size: 16px; font-weight: 500;">${escapeHtml(data.eventName)}</div>
					</div>
				</td>
			</tr>
		</table>

		${attendeeNotesSection}

		<!-- Old Time -->
		<table role="presentation" style="width: 100%; border-collapse: collapse; background-color: #fef2f2; border-radius: 8px; border: 1px solid #fecaca; margin-bottom: 16px;">
			<tr>
				<td style="padding: 16px;">
					<div style="color: #991b1b; font-size: 12px; font-weight: 600; margin-bottom: 8px; text-transform: uppercase;">Old Time</div>
					<div style="color: #111827; font-size: 15px; font-weight: 500; text-decoration: line-through;">${escapeHtml(formatDate(data.oldStartTime))}</div>
					<div style="color: #6b7280; font-size: 14px; text-decoration: line-through;">${escapeHtml(formatTimeRange(data.oldStartTime, data.oldEndTime))}</div>
				</td>
			</tr>
		</table>

		<!-- New Time -->
		<table role="presentation" style="width: 100%; border-collapse: collapse; background-color: #f0fdf4; border-radius: 8px; border: 1px solid #bbf7d0; margin-bottom: 30px;">
			<tr>
				<td style="padding: 16px;">
					<div style="color: #166534; font-size: 12px; font-weight: 600; margin-bottom: 8px; text-transform: uppercase;">New Time</div>
					<div style="color: #111827; font-size: 15px; font-weight: 500;">${escapeHtml(formatDate(data.startTime))}</div>
					<div style="color: #6b7280; font-size: 14px;">${escapeHtml(formatTimeRange(data.startTime, data.endTime))}</div>
				</td>
			</tr>
		</table>

		${actionButton}
	`;

	return generateBaseEmail({
		title: 'Booking Rescheduled',
		headerGradient: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
		headerContent,
		bodyContent,
		footerContent: `This is an automated notification for ${escapeHtml(data.hostName)}.`,
		hostName: data.hostName
	});
}
