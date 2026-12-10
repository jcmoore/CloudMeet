/**
 * Google OAuth login initiation
 */

import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAuthUrl, getCurrentUser } from '$lib/server/auth';
import { isAccessConfigured } from '$lib/server/access';

export const GET: RequestHandler = async (event) => {
	const { platform, url, cookies } = event;
	const env = platform?.env;
	if (!env) {
		throw new Error('Platform env not available');
	}

	// Behind Cloudflare Access the identity is already verified: skip the Google round trip
	if (isAccessConfigured(env) && (await getCurrentUser(event))) {
		throw redirect(302, '/dashboard');
	}

	const clientId = env.GOOGLE_CLIENT_ID?.trim();
	const appUrl = env.APP_URL?.trim().replace(/\/+$/, '');

	if (!clientId || !appUrl) {
		throw new Error('Missing OAuth configuration');
	}

	// Generate state token for CSRF protection
	const state = crypto.randomUUID();

	// Bind state to both KV and an HttpOnly cookie for the initiating browser
	await env.KV.put(`oauth_state:${state}`, '1', { expirationTtl: 600 });
	cookies.set('oauth_state', state, {
		path: '/',
		httpOnly: true,
		secure: appUrl.startsWith('https') || url.protocol === 'https:',
		sameSite: 'lax',
		maxAge: 600
	});

	const redirectUri = `${appUrl}/auth/callback`;
	const authUrl = getAuthUrl(clientId, redirectUri, state);

	throw redirect(302, authUrl, { external: ['https://accounts.google.com'] });
};
