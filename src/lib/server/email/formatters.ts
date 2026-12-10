/**
 * Email date/time formatters
 */

import type { BookingEmailData } from './types';
import { isValidTimezone, sanitizeHeaderValue } from '../validation';

export interface EmailFormatters {
	formatDate: (date: Date) => string;
	formatTime: (date: Date) => string;
	formatTimeRange: (start: Date, end: Date) => string;
	formatDateTime: (date: Date) => string;
}

/**
 * Create formatters based on user preferences
 */
export function createEmailFormatters(timeFormat: '12h' | '24h' = '12h', timezone?: string): EmailFormatters {
	const safeTimeZone = isValidTimezone(timezone) ? timezone : 'UTC';
	const hour12 = timeFormat === '12h';

	const formatDate = (date: Date): string => {
		return new Intl.DateTimeFormat('en-US', {
			weekday: 'long',
			year: 'numeric',
			month: 'long',
			day: 'numeric',
			timeZone: safeTimeZone
		}).format(date);
	};

	const formatTime = (date: Date): string => {
		return new Intl.DateTimeFormat('en-US', {
			hour: 'numeric',
			minute: '2-digit',
			hour12,
			timeZoneName: 'short',
			timeZone: safeTimeZone
		}).format(date);
	};

	const formatTimeRange = (start: Date, end: Date): string => {
		const startStr = new Intl.DateTimeFormat('en-US', {
			hour: 'numeric',
			minute: '2-digit',
			hour12,
			timeZone: safeTimeZone
		}).format(start);
		return `${startStr} - ${formatTime(end)}`;
	};

	const formatDateTime = (date: Date): string => {
		return new Intl.DateTimeFormat('en-US', {
			weekday: 'long',
			year: 'numeric',
			month: 'long',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit',
			hour12,
			timeZoneName: 'short',
			timeZone: safeTimeZone
		}).format(date);
	};

	return { formatDate, formatTime, formatTimeRange, formatDateTime };
}

/**
 * Replace template variables in subject
 */
export function replaceSubjectVariables(subject: string, data: BookingEmailData): string {
	const safeTimeZone = isValidTimezone(data.timezone) ? data.timezone : 'UTC';
	const hour12 = (data.timeFormat ?? '12h') === '12h';

	const formatDate = (date: Date) => {
		return new Intl.DateTimeFormat('en-US', {
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			timeZone: safeTimeZone
		}).format(date);
	};

	const formatTime = (date: Date) => {
		return new Intl.DateTimeFormat('en-US', {
			hour: 'numeric',
			minute: '2-digit',
			hour12,
			timeZoneName: 'short',
			timeZone: safeTimeZone
		}).format(date);
	};

	return sanitizeHeaderValue(
		subject
			.replace(/{event_name}/g, data.eventName)
			.replace(/{host_name}/g, data.hostName)
			.replace(/{attendee_name}/g, data.attendeeName)
			.replace(/{date}/g, formatDate(data.startTime))
			.replace(/{time}/g, formatTime(data.startTime))
	);
}
