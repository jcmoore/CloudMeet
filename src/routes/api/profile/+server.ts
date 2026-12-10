/**
 * Profile API endpoint
 * Handles profile updates including name and image
 */

import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getCurrentUser } from '$lib/server/auth';
import {
	isValidEmail,
	isValidImageReference,
	MAX_LENGTHS,
	validateLength,
	validateRasterImageBytes
} from '$lib/server/validation';
import { getDb } from '$lib/server/db';
import { parseUserSettings } from '$lib/server/busy';

export const PUT: RequestHandler = async (event) => {
	const userId = await getCurrentUser(event);
	if (!userId) {
		throw error(401, 'Unauthorized');
	}

	const env = event.platform?.env;
	if (!env) {
		throw error(500, 'Platform env not available');
	}

	const db = getDb(env);
	if (!db) {
		throw error(500, 'Database not available');
	}
	const jsonPlaceholder = db.dialect === 'postgres' ? '?::jsonb' : '?';

	try {
		const body = await event.request.json() as {
			name?: string;
			profileImage?: string | null;
			brandColor?: string | null;
			contactEmail?: string | null;
			timeFormat?: '12h' | '24h';
			// Global calendar settings
			defaultAvailabilityCalendars?: 'google' | 'outlook' | 'both';
			defaultInviteCalendar?: 'google' | 'outlook';
			// Selected calendars for availability checking
			selectedGoogleCalendars?: string[];
			googleAllEventsBusyCalendars?: string[];
		};
		const { name, profileImage, brandColor, contactEmail, timeFormat, defaultAvailabilityCalendars, defaultInviteCalendar, selectedGoogleCalendars, googleAllEventsBusyCalendars } = body;

		// Get existing settings
		const existingUser = await db.queryOne<{ settings: Record<string, unknown> | string | null }>(
			'SELECT settings FROM users WHERE id = ?',
			[userId]
		);

		const existingSettings = parseUserSettings<Record<string, unknown>>(existingUser?.settings);

		const isValidCalendarIdList = (ids: unknown): ids is string[] =>
			Array.isArray(ids) &&
			ids.length <= 50 &&
			ids.every((id) => typeof id === 'string' && id.trim().length > 0 && id.length <= 254);

		// If this is a calendar settings update (no name provided)
		if (
			name === undefined &&
			(defaultAvailabilityCalendars !== undefined ||
				defaultInviteCalendar !== undefined ||
				selectedGoogleCalendars !== undefined ||
				googleAllEventsBusyCalendars !== undefined)
		) {
			if (
				defaultAvailabilityCalendars !== undefined &&
				!['google', 'outlook', 'both'].includes(defaultAvailabilityCalendars)
			) {
				throw error(400, 'Invalid availability calendars setting');
			}
			if (
				defaultInviteCalendar !== undefined &&
				!['google', 'outlook'].includes(defaultInviteCalendar)
			) {
				throw error(400, 'Invalid invite calendar setting');
			}
			if (selectedGoogleCalendars !== undefined && !isValidCalendarIdList(selectedGoogleCalendars)) {
				throw error(400, 'Invalid selected calendars');
			}
			if (
				googleAllEventsBusyCalendars !== undefined &&
				!isValidCalendarIdList(googleAllEventsBusyCalendars)
			) {
				throw error(400, 'Invalid all-events busy calendars');
			}

			// Update only calendar settings
			const newSettings = {
				...existingSettings,
				defaultAvailabilityCalendars: defaultAvailabilityCalendars ?? existingSettings.defaultAvailabilityCalendars ?? 'both',
				defaultInviteCalendar: defaultInviteCalendar ?? existingSettings.defaultInviteCalendar ?? 'google',
				...(selectedGoogleCalendars !== undefined && { selectedGoogleCalendars }),
				...(googleAllEventsBusyCalendars !== undefined && { googleAllEventsBusyCalendars })
			};

			await db.execute(`UPDATE users SET settings = ${jsonPlaceholder} WHERE id = ?`, [
				JSON.stringify(newSettings),
				userId
			]);

			try {
				let cursor: string | undefined;
				for (let page = 0; page < 10; page++) {
					const listed = await env.KV.list({ prefix: 'availability:', cursor });
					if (listed.keys.length > 0) {
						await Promise.all(listed.keys.map((k) => env.KV.delete(k.name)));
					}
					if (listed.list_complete) break;
					cursor = listed.cursor;
				}
			} catch (cacheErr) {
				console.warn('Failed to clear availability cache after calendar settings update:', cacheErr);
			}

			return json({ success: true });
		}

		// Profile update with name
		if (!name || name.trim().length === 0) {
			throw error(400, 'Name is required');
		}

		// Validate input lengths
		const nameLengthError = validateLength(name, 'Name', MAX_LENGTHS.name, true);
		if (nameLengthError) {
			throw error(400, nameLengthError);
		}

		// Validate profile image reference (strict raster data URL or https URL)
		let validProfileImage: string | null = null;
		if (profileImage) {
			if (!isValidImageReference(profileImage)) {
				throw error(400, 'Invalid profile image');
			}
			validProfileImage = profileImage.trim();
		}

		// Validate brand color if provided
		const colorRegex = /^#[0-9A-Fa-f]{6}$/;
		const validBrandColor = brandColor && colorRegex.test(brandColor) ? brandColor : '#3b82f6';

		// Validate contact email if provided (use robust email validation)
		let validContactEmail: string | null = null;
		if (contactEmail) {
			if (!isValidEmail(contactEmail)) {
				throw error(400, 'Invalid contact email address');
			}
			validContactEmail = contactEmail.trim();
		}

		// Build settings JSON preserving calendar settings
		const settings = JSON.stringify({
			...existingSettings,
			timeFormat: timeFormat === '24h' ? '24h' : '12h'
		});

		// Update user profile
		await db.execute(
			`UPDATE users SET name = ?, profile_image = ?, brand_color = ?, contact_email = ?, settings = ${jsonPlaceholder} WHERE id = ?`,
			[name.trim(), validProfileImage, validBrandColor, validContactEmail, settings, userId]
		);

		return json({ success: true });
	} catch (err: any) {
		console.error('Profile update error:', err);
		if (err?.status) throw err;
		throw error(500, 'Failed to update profile');
	}
};

export const POST: RequestHandler = async (event) => {
	const userId = await getCurrentUser(event);
	if (!userId) {
		throw error(401, 'Unauthorized');
	}

	const env = event.platform?.env;
	if (!env) {
		throw error(500, 'Platform env not available');
	}

	const db = getDb(env);
	if (!db) {
		throw error(500, 'Database not available');
	}

	try {
		const formData = await event.request.formData();
		const file = formData.get('image');

		if (!(file instanceof File) || file.size === 0) {
			throw error(400, 'No image provided');
		}

		// Check file size (max 2MB) before reading full payload
		if (file.size > 2 * 1024 * 1024) {
			throw error(400, 'Image must be less than 2MB');
		}

		// Convert to base64 data URL for storage
		const buffer = await file.arrayBuffer();
		const bytes = new Uint8Array(buffer);

		// Verify actual raster magic bytes (rejects SVG and spoofed MIME types)
		const verifiedMime = validateRasterImageBytes(bytes);
		if (!verifiedMime) {
			throw error(400, 'Image must be a valid PNG, JPEG, GIF, or WebP file');
		}

		// Convert to base64 in chunks to avoid stack overflow
		let binary = '';
		const chunkSize = 8192;
		for (let i = 0; i < bytes.length; i += chunkSize) {
			const chunk = bytes.subarray(i, i + chunkSize);
			binary += String.fromCharCode.apply(null, chunk as unknown as number[]);
		}
		const base64 = btoa(binary);
		const dataUrl = `data:${verifiedMime};base64,${base64}`;

		// Update profile image
		await db.execute('UPDATE users SET profile_image = ? WHERE id = ?', [dataUrl, userId]);

		return json({ success: true, imageUrl: dataUrl });
	} catch (err: any) {
		console.error('Image upload error:', err);
		if (err?.status) throw err;
		throw error(500, 'Failed to upload image');
	}
};
