/**
 * Dashboard page - shows event types and recent bookings
 */

import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getCurrentUser } from '$lib/server/auth';
import { getDb } from '$lib/server/db';

export const load: PageServerLoad = async (event) => {
	const userId = await getCurrentUser(event);

	if (!userId) {
		throw redirect(302, '/auth/login');
	}

	const db = getDb(event.platform?.env);
	if (!db) {
		throw new Error('Database not available');
	}

	// Get user info
	const user = await db.queryOne<{
		id: string;
		email: string;
		name: string;
		slug: string;
		profile_image: string | null;
		brand_color: string | null;
		settings: Record<string, unknown> | string | null;
		contact_email: string | null;
	}>(
		'SELECT id, email, name, slug, profile_image, brand_color, settings, contact_email FROM users WHERE id = ?',
		[userId]
	);

	// Get event types
	const eventTypes = await db.query<{
		id: string;
		name: string;
		slug: string;
		duration: number;
		description: string;
		is_active: boolean | number;
	}>(
		`SELECT id, name, slug, duration_minutes as duration, description, is_active
		FROM event_types
		WHERE user_id = ?
		ORDER BY name ASC`,
		[userId]
	);

	// Get upcoming bookings (only future meetings)
	const recentBookings = await db.query<{
		id: string;
		start_time: string;
		end_time: string;
		attendee_name: string;
		attendee_email: string;
		status: string;
		created_at: string;
		event_type_name: string;
		event_type_slug: string;
		event_type_id: string;
		duration_minutes: number;
		attendee_notes: string | null;
		canceled_by: string | null;
		cancellation_reason: string | null;
	}>(
		`SELECT b.id, b.start_time, b.end_time, b.attendee_name, b.attendee_email,
			b.status, b.created_at, b.attendee_notes, b.canceled_by, b.cancellation_reason,
			b.event_type_id, et.name as event_type_name, et.slug as event_type_slug, et.duration_minutes
		FROM bookings b
		JOIN event_types et ON b.event_type_id = et.id
		WHERE b.user_id = ? AND b.start_time >= ?
		ORDER BY b.created_at DESC
		LIMIT 20`,
		[userId, new Date().toISOString()]
	);

	const appUrl = event.platform?.env?.APP_URL || '';

	return {
		user,
		eventTypes: eventTypes.map((et) => ({
			...et,
			is_active: Boolean(et.is_active)
		})),
		recentBookings,
		appUrl
	};
};
