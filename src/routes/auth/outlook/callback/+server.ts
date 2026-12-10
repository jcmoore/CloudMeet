/**
 * Outlook OAuth callback endpoint
 * Stores the refresh token for calendar access
 */

import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getCurrentUser } from '$lib/server/auth';
import { encryptToken, getTokenEncryptionKey } from '$lib/server/crypto';
import { exchangeOutlookCode, getOutlookUserProfile } from '$lib/server/outlook-calendar';
import { getDb } from '$lib/server/db';

export const GET: RequestHandler = async (event) => {
	const { url, platform } = event;
	const env = platform?.env;
	if (!env) {
		throw redirect(302, '/dashboard?error=server_error');
	}

	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	const oauthError = url.searchParams.get('error');

	if (oauthError) {
		console.error('Outlook OAuth error:', oauthError, url.searchParams.get('error_description'));
		throw redirect(302, '/dashboard?error=outlook_auth_failed');
	}

	if (!code || !state) {
		throw redirect(302, '/dashboard?error=invalid_request');
	}

	const clientId = env.MICROSOFT_CLIENT_ID?.trim();
	const clientSecret = env.MICROSOFT_CLIENT_SECRET?.trim();
	const appUrl = env.APP_URL?.trim().replace(/\/+$/, '');

	if (!clientId || !clientSecret || !appUrl) {
		throw redirect(302, '/dashboard?error=outlook_not_configured');
	}

	// Verify state and ensure callback matches the authenticated session user
	const storedUserId = await env.KV.get(`outlook_oauth_state:${state}`);
	await env.KV.delete(`outlook_oauth_state:${state}`);
	if (!storedUserId) {
		throw redirect(302, '/dashboard?error=invalid_state');
	}

	const currentUserId = await getCurrentUser(event);
	if (!currentUserId || currentUserId !== storedUserId) {
		throw redirect(302, '/dashboard?error=unauthorized');
	}

	try {
		const redirectUri = `${appUrl}/auth/outlook/callback`;

		// Exchange code for tokens
		const tokens = await exchangeOutlookCode(
			code,
			clientId,
			clientSecret,
			redirectUri
		);

		// Get user profile to verify the connection
		await getOutlookUserProfile(tokens.access_token);

		// Store encrypted refresh token in database
		const encKey = getTokenEncryptionKey(env);
		const storedRefreshToken = encKey
			? await encryptToken(tokens.refresh_token, encKey)
			: tokens.refresh_token;
		const db = getDb(env);
		if (!db) {
			throw redirect(302, '/dashboard?error=server_error');
		}
		await db.execute('UPDATE users SET outlook_refresh_token = ? WHERE id = ?', [
			storedRefreshToken,
			storedUserId
		]);

		throw redirect(302, '/dashboard?success=outlook_connected');
	} catch (err: unknown) {
		if (err && typeof err === 'object' && 'status' in err && err.status === 302) throw err;
		console.error(
			JSON.stringify({
				event: 'outlook_oauth_callback_error',
				name: err instanceof Error ? err.name : undefined,
				message: err instanceof Error ? err.message : String(err),
				stack: err instanceof Error ? err.stack : undefined
			})
		);
		throw redirect(302, '/dashboard?error=outlook_connection_failed');
	}
};
