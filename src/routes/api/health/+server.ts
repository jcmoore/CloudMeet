/**
 * Health check endpoint
 * Reports whether the database, KV and the main configuration are in place.
 * Never returns secret values, only whether they are set.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDb } from '$lib/server/db';

export const GET: RequestHandler = async ({ platform }) => {
	const env = platform?.env;
	if (!env) {
		return json({ ok: false, error: 'Platform env not available' }, { status: 500 });
	}

	const checks: Record<string, { ok: boolean }> = {};

	const db = getDb(env);
	if (!db) {
		console.error('Health check database failure: missing database binding');
		checks.database = { ok: false };
	} else {
		try {
			await db.queryOne('SELECT 1 FROM users LIMIT 1');
			checks.database = { ok: true };
		} catch (err) {
			console.error('Health check database failure:', err);
			checks.database = { ok: false };
		}
	}

	try {
		await env.KV.get('health-check');
		checks.kv = { ok: true };
	} catch (err) {
		console.error('Health check KV failure:', err);
		checks.kv = { ok: false };
	}

	const missing = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'JWT_SECRET', 'APP_URL', 'ADMIN_EMAIL'].filter(
		(name) => !(env as unknown as Record<string, string | undefined>)[name]
	);
	// A trailing newline in a secret breaks OAuth without any error
	const malformedCheckVars = [
		...(env.DATABASE_URL ? ['DATABASE_URL'] : []),
		'GOOGLE_CLIENT_ID',
		'GOOGLE_CLIENT_SECRET',
		'JWT_SECRET',
		'APP_URL'
	];
	const malformed = malformedCheckVars.filter((name) => {
		const value = (env as unknown as Record<string, string | undefined>)[name];
		return value && value !== value.trim();
	});
	if (missing.length || malformed.length) {
		console.error('Health check config issue:', { missingCount: missing.length, malformedCount: malformed.length });
	}
	checks.config = {
		ok: missing.length === 0 && malformed.length === 0
	};

	const ok = Object.values(checks).every((c) => c.ok);
	return json({ ok, checks }, { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
};
