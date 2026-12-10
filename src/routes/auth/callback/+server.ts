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

	const clientId = env.GOOGLE_CLIENT_ID;
	const clientSecret = env.GOOGLE_CLIENT_SECRET;
	const appUrl = env.APP_URL;
	const adminEmail = env.ADMIN_EMAIL;

	if (!clientId || !clientSecret || !appUrl || !adminEmail || !env.JWT_SECRET) {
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
			'SELECT id FROM users WHERE lower(email) = lower($1)',
			[userInfo.email]
		);

		if (!user) {
			// Create the admin user
			const userId = crypto.randomUUID();
			const slug = userInfo.email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '');

			await db.execute(
				`INSERT INTO users (id, email, name, slug, google_refresh_token, created_at)
				VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)`,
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
				SET google_refresh_token = COALESCE($1, google_refresh_token),
					email = $2,
					name = $3
				WHERE id = $4`,
				[
					storedRefreshToken,
					userInfo.email,
					userInfo.name,
					user.id
				]
			);
		}

		// Create session token (note: user.id is now a string UUID)
		const sessionToken = await createSessionToken(user.id, env.JWT_SECRET);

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
		console.error('OAuth callback error:', err);
		throw error(500, 'Authentication failed');
	}
};
