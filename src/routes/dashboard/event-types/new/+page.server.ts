/**
 * Create new event type
 */

import { redirect, fail } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { getCurrentUser } from '$lib/server/auth';
import { parseUserSettings } from '$lib/server/busy';
import { getDb } from '$lib/server/db';
import { parseEventOverrides, saveEventHours } from '$lib/server/event-overrides';
import {
	isValidImageReference,
	MAX_LENGTHS,
	sanitizeRichTextHtml,
	validateFields,
	validateLength
} from '$lib/server/validation';

export const load: PageServerLoad = async (event) => {
	const userId = await getCurrentUser(event);

	if (!userId) {
		throw redirect(302, '/auth/login');
	}

	const db = getDb(event.platform?.env);
	if (!db) {
		return {
			googleConnected: false,
			outlookConnected: false,
			outlookConfigured: false,
			defaultAvailabilityCalendars: undefined,
			defaultInviteCalendar: undefined
		};
	}

	// Get user info for calendar connection status and settings
	const user = await db.queryOne<{
		google_refresh_token: string | null;
		outlook_refresh_token: string | null;
		settings: Record<string, unknown> | string | null;
	}>(
		'SELECT google_refresh_token, outlook_refresh_token, settings FROM users WHERE id = $1',
		[userId]
	);

	// Check if Microsoft OAuth is configured
	const outlookConfigured = !!(event.platform?.env?.MICROSOFT_CLIENT_ID && event.platform?.env?.MICROSOFT_CLIENT_SECRET);

	// Parse user settings for global calendar defaults
	const userSettings = parseUserSettings<{
		defaultAvailabilityCalendars?: 'google' | 'outlook' | 'both';
		defaultInviteCalendar?: 'google' | 'outlook';
	}>(user?.settings);

	return {
		googleConnected: !!user?.google_refresh_token,
		outlookConnected: !!user?.outlook_refresh_token,
		outlookConfigured,
		defaultAvailabilityCalendars: userSettings.defaultAvailabilityCalendars,
		defaultInviteCalendar: userSettings.defaultInviteCalendar
	};
};

export const actions: Actions = {
	default: async (event) => {
		const userId = await getCurrentUser(event);

		if (!userId) {
			throw redirect(302, '/auth/login');
		}

		const db = getDb(event.platform?.env);
		if (!db) {
			return fail(500, { error: 'Database not available' });
		}

		const formData = await event.request.formData();
		const name = formData.get('name');
		const slug = formData.get('slug');
		const duration = formData.get('duration');
		const description = formData.get('description') || '';
		const isActive = formData.get('is_active') === 'on';
		const coverImage = formData.get('cover_image') || '';
		const overrideCalendarSettings = formData.get('override_calendar_settings') === 'on';
		// Only use custom values if override is enabled, otherwise null (use global)
		const availabilityCalendars = overrideCalendarSettings ? (formData.get('availability_calendars') || 'both') : null;
		const inviteCalendar = overrideCalendarSettings ? (formData.get('invite_calendar') || 'google') : null;

		if (!name || !slug || !duration) {
			return fail(400, { error: 'Missing required fields' });
		}

		const durationNum = Number.parseInt(duration.toString(), 10);
		if (!Number.isFinite(durationNum) || durationNum < 5 || durationNum > 480) {
			return fail(400, { error: 'Duration must be between 5 and 480 minutes' });
		}

		const coverImageStr = coverImage ? coverImage.toString().trim() : '';
		if (coverImageStr && !isValidImageReference(coverImageStr)) {
			return fail(400, { error: 'Invalid cover image format or size' });
		}

		const availabilityStr = availabilityCalendars ? availabilityCalendars.toString() : null;
		if (availabilityStr !== null && !['google', 'outlook', 'both'].includes(availabilityStr)) {
			return fail(400, { error: 'Invalid availability calendars setting' });
		}

		const inviteStr = inviteCalendar ? inviteCalendar.toString() : null;
		if (inviteStr !== null && !['google', 'outlook'].includes(inviteStr)) {
			return fail(400, { error: 'Invalid invite calendar setting' });
		}

		const sanitizedDescription = sanitizeRichTextHtml(description.toString());

		const overrides = parseEventOverrides(formData);
		if ('error' in overrides) {
			return fail(400, { error: overrides.error });
		}

		// Validate input lengths
		const lengthError = validateFields([
			validateLength(name.toString(), 'Name', MAX_LENGTHS.name, true),
			validateLength(slug.toString(), 'Slug', MAX_LENGTHS.slug, true),
			validateLength(sanitizedDescription, 'Description', MAX_LENGTHS.description, false)
		]);
		if (lengthError) {
			return fail(400, { error: lengthError });
		}

		// Validate slug is URL-safe
		const slugStr = slug.toString().toLowerCase();
		if (!/^[a-z0-9-]+$/.test(slugStr)) {
			return fail(400, { error: 'Slug can only contain lowercase letters, numbers, and hyphens' });
		}

		try {
			// Check if slug already exists for this user
			const existing = await db.queryOne<{ id: string }>(
				'SELECT id FROM event_types WHERE user_id = $1 AND slug = $2',
				[userId, slugStr]
			);

			if (existing) {
				return fail(400, { error: 'An event type with this slug already exists' });
			}

			// Insert new event type
			const created = await db.queryOne<{ id: string }>(
				`INSERT INTO event_types (user_id, name, slug, duration_minutes, description, is_active, cover_image, availability_calendars, invite_calendar,
					buffer_minutes, min_notice_minutes, max_advance_days, google_calendar_ids, created_at)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, CURRENT_TIMESTAMP)
				RETURNING id`,
				[
					userId,
					name.toString(),
					slugStr,
					durationNum,
					sanitizedDescription,
					isActive,
					coverImageStr,
					availabilityStr,
					inviteStr,
					overrides.bufferMinutes,
					overrides.minNoticeMinutes,
					overrides.maxAdvanceDays,
					overrides.googleCalendarIds ? JSON.stringify(overrides.googleCalendarIds) : null
				]
			);

			if (overrides.hours && created) {
				await saveEventHours(db, userId, created.id, overrides.hours);
			}

			throw redirect(302, '/dashboard');
		} catch (error: any) {
			if (error?.status === 302) throw error; // Re-throw redirects
			console.error('Error creating event type:', error);
			return fail(500, { error: 'Failed to create event type' });
		}
	}
};
