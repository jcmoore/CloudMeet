/**
 * Event Type API endpoint (single-user)
 * Returns event type data by slug
 */

import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDb } from '$lib/server/db';
import { parseUserSettings } from '$lib/server/busy';

export const GET: RequestHandler = async ({ params, platform }) => {
	const env = platform?.env;
	if (!env) {
		throw error(500, 'Platform env not available');
	}

	const slug = params.slug;
	const db = getDb(env);
	if (!db) {
		throw error(500, 'Database not available');
	}

	try {
		// Get the first (and only) user
		const user = await db.queryOne<{
			id: string;
			slug: string;
			name: string;
			profile_image: string | null;
			brand_color: string | null;
			settings: Record<string, unknown> | string | null;
			outlook_refresh_token: string | null;
		}>('SELECT id, slug, name, profile_image, brand_color, settings, outlook_refresh_token FROM users LIMIT 1');

		if (!user) {
			throw error(404, 'User not found');
		}

		// Get event type
		const eventType = await db.queryOne<{
			id: string;
			name: string;
			slug: string;
			duration: number;
			description: string;
			is_active: boolean | number;
			cover_image: string | null;
			invite_calendar: string | null;
		}>(
			'SELECT id, name, slug, duration_minutes as duration, description, is_active, cover_image, invite_calendar FROM event_types WHERE user_id = ? AND slug = ? AND is_active = TRUE',
			[user.id, slug]
		);

		if (!eventType) {
			throw error(404, 'Event type not found or inactive');
		}

		// Parse user settings
		const userSettings = parseUserSettings<{ timeFormat?: string; defaultInviteCalendar?: string }>(user.settings);

		// Determine effective invite calendar: use event type override if set, otherwise use global settings
		// Fall back to Google if Outlook not available
		const outlookConnected = !!user.outlook_refresh_token;
		const outlookConfigured = !!(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET);
		let effectiveInviteCalendar = eventType.invite_calendar || userSettings.defaultInviteCalendar || 'google';
		if (effectiveInviteCalendar === 'outlook' && (!outlookConnected || !outlookConfigured)) {
			effectiveInviteCalendar = 'google';
		}

		return json({
			slug: eventType.slug,
			eventType: {
				...eventType,
				is_active: Boolean(eventType.is_active),
				invite_calendar: effectiveInviteCalendar // Return the effective calendar, not the stored one
			},
			user: {
				name: user.name,
				profileImage: user.profile_image,
				brandColor: user.brand_color || '#3b82f6',
				timeFormat: userSettings.timeFormat || '12h'
			}
		});
	} catch (err: any) {
		console.error('Event type API error:', err);
		if (err?.status) throw err;
		throw error(500, 'Failed to fetch event type');
	}
};
