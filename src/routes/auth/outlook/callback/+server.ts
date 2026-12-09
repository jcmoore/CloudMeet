/**
 * Outlook OAuth callback endpoint
 * Stores the refresh token for calendar access
 */

import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { exchangeOutlookCode, getOutlookUserProfile } from '$lib/server/outlook-calendar';
import { getDb } from '$lib/server/db';

export const GET: RequestHandler = async ({ url, platform }) => {
	const env = platform?.env;
	if (!env) {
		throw redirect(302, '/dashboard?error=server_error');
	}

	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	const error = url.searchParams.get('error');

	if (error) {
		console.error('Outlook OAuth error:', error, url.searchParams.get('error_description'));
		throw redirect(302, '/dashboard?error=outlook_auth_failed');
	}

	if (!code || !state) {
		throw redirect(302, '/dashboard?error=invalid_request');
	}

	if (!env.MICROSOFT_CLIENT_ID || !env.MICROSOFT_CLIENT_SECRET) {
		throw redirect(302, '/dashboard?error=outlook_not_configured');
	}

	// Verify state and get userId
	const storedUserId = await env.KV.get(`outlook_oauth_state:${state}`);
	if (!storedUserId) {
		throw redirect(302, '/dashboard?error=invalid_state');
	}

	// Clean up state
	await env.KV.delete(`outlook_oauth_state:${state}`);

	try {
		const redirectUri = `${env.APP_URL}/auth/outlook/callback`;

		// Exchange code for tokens
		const tokens = await exchangeOutlookCode(
			code,
			env.MICROSOFT_CLIENT_ID,
			env.MICROSOFT_CLIENT_SECRET,
			redirectUri
		);

		// Get user profile to verify the connection
		await getOutlookUserProfile(tokens.access_token);

		// Store refresh token in database
		const db = getDb(env);
		if (!db) {
			throw redirect(302, '/dashboard?error=server_error');
		}
		await db.execute(
			'UPDATE users SET outlook_refresh_token = $1 WHERE id = $2',
			[tokens.refresh_token, storedUserId]
		);

		throw redirect(302, '/dashboard?success=outlook_connected');
	} catch (err: unknown) {
		if (err && typeof err === 'object' && 'status' in err && err.status === 302) throw err;
		console.error('Outlook OAuth callback error:', err);
		throw redirect(302, '/dashboard?error=outlook_connection_failed');
	}
};
