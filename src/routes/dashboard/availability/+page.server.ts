/**
 * Availability settings page
 */

import { redirect, fail } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { getCurrentUser } from '$lib/server/auth';
import { getDb, type SqlStatement } from '$lib/server/db';

export const load: PageServerLoad = async (event) => {
	const userId = await getCurrentUser(event);

	if (!userId) {
		throw redirect(302, '/auth/login');
	}

	const db = getDb(event.platform?.env);
	if (!db) {
		throw new Error('Database not available');
	}

	// Get existing availability rules
	const rules = await db.query<{
		id: number;
		day_of_week: number;
		start_time: string;
		end_time: string;
	}>(
		`SELECT id, day_of_week, start_time, end_time
		FROM availability_rules
		WHERE user_id = ? AND event_type_id IS NULL
		ORDER BY day_of_week, start_time`,
		[userId]
	);

	// Get user's timezone
	const user = await db.queryOne<{ timezone: string | null }>(
		'SELECT timezone FROM users WHERE id = ?',
		[userId]
	);

	return {
		rules,
		timezone: user?.timezone || 'UTC'
	};
};

export const actions: Actions = {
	save: async (event) => {
		const userId = await getCurrentUser(event);

		if (!userId) {
			throw redirect(302, '/auth/login');
		}

		const db = getDb(event.platform?.env);
		if (!db) {
			return fail(500, { error: 'Database not available' });
		}

		const formData = await event.request.formData();
		const rulesJson = formData.get('rules');
		const timezone = formData.get('timezone');

		if (!rulesJson || typeof rulesJson !== 'string') {
			return fail(400, { error: 'Invalid rules data' });
		}

		try {
			const rules = JSON.parse(rulesJson);
			const statements: SqlStatement[] = [];

			// Update user's timezone if provided
			if (timezone && typeof timezone === 'string') {
				statements.push({
					sql: 'UPDATE users SET timezone = ? WHERE id = ?',
					params: [timezone, userId]
				});
			}

			// Delete existing rules
			statements.push({
				sql: 'DELETE FROM availability_rules WHERE user_id = ? AND event_type_id IS NULL',
				params: [userId]
			});

			// Insert new rules
			for (const rule of rules) {
				if (!rule.enabled) continue;

				statements.push({
					sql: `INSERT INTO availability_rules (user_id, day_of_week, start_time, end_time)
						VALUES (?, ?, ?, ?)`,
					params: [userId, rule.day, rule.startTime, rule.endTime]
				});
			}

			await db.transaction(statements);

			return { success: true };
		} catch (error) {
			console.error('Error saving availability:', error);
			return fail(500, { error: 'Failed to save availability rules' });
		}
	}
};
