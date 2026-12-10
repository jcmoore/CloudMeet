/**
 * Google OAuth callback handler
 */

import { redirect, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { exchangeCodeForTokens, getGoogleUserInfo, createSessionToken } from '$lib/server/auth';
import { encryptToken, getTokenEncryptionKey, timingSafeEqual } from '$lib/server/crypto';
import { getDb } from '$lib/server/db';

export const GET: RequestHandler = async ({ url, platform, cookies }) => {
	const env = platform?.env;
	if (!env) {
		throw error(500, 'Platform env not available');
	}

	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	const errorParam = url.searchParams.get('error');

	// Handle OAuth errors
	if (errorParam) {
		console.error('OAuth callback returned error:', errorParam);
		throw error(400, 'Authentication rejected');
	}

	if (!code || !state) {
		throw error(400, 'Missing code or state parameter');
	}

	const cookieState = cookies.get('oauth_state');
	cookies.delete('oauth_state', { path: '/' });

	// Verify state in both KV and initiating-browser cookie to prevent CSRF / login fixation
	const storedState = await env.KV.get(`oauth_state:${state}`);
	await env.KV.delete(`oauth_state:${state}`);
	if (!storedState || !cookieState || !timingSafeEqual(cookieState, state)) {
		throw error(400, 'Invalid state parameter');
	}

	const clientId = env.GOOGLE_CLIENT_ID?.trim();
	const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
	const appUrl = env.APP_URL?.trim().replace(/\/+$/, '');
	const adminEmail = env.ADMIN_EMAIL?.trim();
	const jwtSecret = env.JWT_SECRET?.trim();

	if (!clientId || !clientSecret || !appUrl || !adminEmail || !jwtSecret) {
		throw error(500, 'Missing OAuth configuration');
	}

	try {
		// Exchange code for tokens
		const redirectUri = `${appUrl}/auth/callback`;
		const tokens = await exchangeCodeForTokens(code, clientId, clientSecret, redirectUri);

		// Get user info
		const userInfo = await getGoogleUserInfo(tokens.access_token);

		// Restrict login to configured admin email only (fail closed, case-insensitive)
		if (userInfo.email.toLowerCase() !== adminEmail.toLowerCase()) {
			throw error(403, 'Access denied. Only the admin can log in.');
		}

		// Check if user exists in database, or create them
		const db = getDb(env);
		if (!db) {
			throw error(500, 'Database not available');
		}

		const encKey = getTokenEncryptionKey(env);
		const storedRefreshToken =
			tokens.refresh_token && encKey
				? await encryptToken(tokens.refresh_token, encKey)
				: tokens.refresh_token || null;

		// Check if user exists by email
		let user = await db.queryOne<{ id: string }>(
			'SELECT id FROM users WHERE lower(email) = lower(?)',
			[userInfo.email]
		);

		if (!user) {
			// Create the admin user
			const userId = crypto.randomUUID();
			const slug = userInfo.email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '');

			await db.execute(
				`INSERT INTO users (id, email, name, slug, google_refresh_token, created_at)
				VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
				[
					userId,
					userInfo.email,
					userInfo.name,
					slug,
					storedRefreshToken
				]
			);

			user = { id: userId };
		} else {
			// Update existing user's tokens
			await db.execute(
				`UPDATE users
				SET google_refresh_token = COALESCE(?, google_refresh_token),
					email = ?,
					name = ?
				WHERE id = ?`,
				[
					storedRefreshToken,
					userInfo.email,
					userInfo.name,
					user.id
				]
			);
		}

		// Create session token (note: user.id is now a string UUID)
		const sessionToken = await createSessionToken(user.id, jwtSecret);

		// Set session cookie
		cookies.set('session', sessionToken, {
			path: '/',
			httpOnly: true,
			secure: appUrl.startsWith('https') || url.protocol === 'https:',
			sameSite: 'lax',
			maxAge: 60 * 60 * 24 * 7 // 7 days
		});

		// Redirect to dashboard
		throw redirect(302, '/dashboard');
	} catch (err: any) {
		// Re-throw SvelteKit redirects and HTTP errors (e.g. 403)
		if (err?.status) {
			throw err;
		}
		console.error(
			JSON.stringify({
				event: 'oauth_callback_error',
				name: err instanceof Error ? err.name : undefined,
				message: err instanceof Error ? err.message : String(err),
				stack: err instanceof Error ? err.stack : undefined
			})
		);
		throw error(500, 'Authentication failed');
	}
};
