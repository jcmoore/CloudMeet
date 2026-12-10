/**
 * Cloudflare Turnstile server-side siteverify helpers.
 */

export const BOOKING_TURNSTILE_ACTION = 'booking';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const MAX_TOKEN_LENGTH = 2048;
const SITEVERIFY_TIMEOUT_MS = 10_000;

export interface TurnstileEnv {
	TURNSTILE_HOSTNAMES?: string;
	APP_URL?: string;
	BASE_URL?: string;
}

export interface VerifyTurnstileOptions {
	secret: string;
	token: unknown;
	remoteip?: string;
	expectedAction: string;
	expectedHostnames: Set<string>;
	fetchFn?: typeof fetch;
}

export interface VerifyTurnstileResult {
	ok: boolean;
	reason?: string;
}

/**
 * Resolve the set of allowed frontend hostnames from `TURNSTILE_HOSTNAMES` or `APP_URL`/`BASE_URL`.
 */
export function resolveExpectedTurnstileHostnames(env: TurnstileEnv | undefined): Set<string> {
	const rawList = env?.TURNSTILE_HOSTNAMES?.trim();
	if (rawList) {
		return new Set(
			rawList
				.split(',')
				.map((hostname) => hostname.trim().toLowerCase())
				.filter(Boolean)
		);
	}

	const fallbackUrl = env?.APP_URL?.trim() || env?.BASE_URL?.trim();
	if (!fallbackUrl) return new Set();

	try {
		const parsed = new URL(fallbackUrl);
		return parsed.hostname ? new Set([parsed.hostname.toLowerCase()]) : new Set();
	} catch {
		return new Set();
	}
}

/**
 * Verify a Turnstile token against Cloudflare's Siteverify endpoint and fail closed on any mismatch.
 */
export async function verifyTurnstileToken({
	secret,
	token,
	remoteip,
	expectedAction,
	expectedHostnames,
	fetchFn = fetch
}: VerifyTurnstileOptions): Promise<VerifyTurnstileResult> {
	if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
		return { ok: false, reason: 'invalid_token' };
	}

	if (!secret || expectedHostnames.size === 0) {
		return { ok: false, reason: 'misconfigured_allowlist' };
	}

	const body = new URLSearchParams({
		secret,
		response: token
	});
	if (remoteip) {
		body.set('remoteip', remoteip);
	}

	let result: {
		success?: boolean;
		action?: string;
		hostname?: string;
	};

	try {
		const response = await fetchFn(SITEVERIFY_URL, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded'
			},
			signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
			body
		});

		if (!response.ok) {
			return { ok: false, reason: `siteverify_http_${response.status}` };
		}

		result = (await response.json()) as {
			success?: boolean;
			action?: string;
			hostname?: string;
		};
	} catch {
		return { ok: false, reason: 'siteverify_error' };
	}

	if (result.success !== true) {
		return { ok: false, reason: 'siteverify_rejected' };
	}

	if (result.action !== expectedAction) {
		return { ok: false, reason: 'action_mismatch' };
	}

	if (typeof result.hostname !== 'string' || !expectedHostnames.has(result.hostname.toLowerCase())) {
		return { ok: false, reason: 'hostname_mismatch' };
	}

	return { ok: true };
}
