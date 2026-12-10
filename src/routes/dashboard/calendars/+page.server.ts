/**
 * Calendar Settings page
 */

import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getCurrentUser } from '$lib/server/auth';
import { getDb } from '$lib/server/db';
import { parseUserSettings } from '$lib/server/busy';

export const load: PageServerLoad = async (event) => {
	const userId = await getCurrentUser(event);

	if (!userId) {
		throw redirect(302, '/auth/login');
	}

	const db = getDb(event.platform?.env);
	if (!db) {
		return {
			user: null,
			outlookConfigured: false
		};
	}

	// Get user info including calendar connection status
	const user = await db.queryOne<{
		id: string;
		google_refresh_token: string | null;
		outlook_refresh_token: string | null;
		settings: Record<string, unknown> | string | null;
	}>(
		'SELECT id, google_refresh_token, outlook_refresh_token, settings FROM users WHERE id = ?',
		[userId]
	);

	// Check if Microsoft OAuth is configured
	const outlookConfigured = !!(event.platform?.env?.MICROSOFT_CLIENT_ID && event.platform?.env?.MICROSOFT_CLIENT_SECRET);

	// Parse user settings for global calendar defaults
	const userSettings = parseUserSettings<{
		defaultAvailabilityCalendars?: 'google' | 'outlook' | 'both';
		defaultInviteCalendar?: 'google' | 'outlook';
		selectedGoogleCalendars?: string[];
		googleAllEventsBusyCalendars?: string[];
	}>(user?.settings);

	return {
		user: user ? {
			googleConnected: !!user.google_refresh_token,
			outlookConnected: !!user.outlook_refresh_token,
			defaultAvailabilityCalendars: userSettings.defaultAvailabilityCalendars,
			defaultInviteCalendar: userSettings.defaultInviteCalendar,
			selectedGoogleCalendars: userSettings.selectedGoogleCalendars,
			googleAllEventsBusyCalendars: userSettings.googleAllEventsBusyCalendars
		} : null,
		outlookConfigured
	};
};
