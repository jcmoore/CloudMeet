/**
 * Lightweight KV-backed fixed-window rate limiter for public endpoints.
 * Stores only a short SHA-256 hash prefix of the client IP (no raw IP PII).
 */

const encoder = new TextEncoder();

export interface RateLimitOptions {
	bucket: string;
	limit: number;
	windowSeconds: number;
}

export interface RateLimitResult {
	allowed: boolean;
	retryAfter: number;
}

function getClientIp(request: Request): string {
	const cfIp = request.headers.get('CF-Connecting-IP')?.trim();
	if (cfIp) return cfIp;

	const forwarded = request.headers.get('X-Forwarded-For');
	if (forwarded) {
		const first = forwarded.split(',')[0]?.trim();
		if (first) return first;
	}
	return 'unknown';
}

async function hashIpPrefix(ip: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', encoder.encode(ip));
	return Array.from(new Uint8Array(digest).subarray(0, 8))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

export async function checkRateLimit(
	kv: KVNamespace | undefined,
	request: Request,
	opts: RateLimitOptions
): Promise<RateLimitResult> {
	if (!kv) {
		return { allowed: true, retryAfter: 0 };
	}

	const nowSec = Math.floor(Date.now() / 1000);
	const windowBucket = Math.floor(nowSec / opts.windowSeconds);
	const retryAfter = Math.max(1, (windowBucket + 1) * opts.windowSeconds - nowSec);

	try {
		const ipHash = await hashIpPrefix(getClientIp(request));
		const key = `rl:${opts.bucket}:${ipHash}:${windowBucket}`;
		const rawCount = await kv.get(key);
		const count = rawCount ? Number.parseInt(rawCount, 10) || 0 : 0;

		if (count >= opts.limit) {
			return { allowed: false, retryAfter };
		}

		await kv.put(key, String(count + 1), {
			expirationTtl: Math.max(60, opts.windowSeconds)
		});

		return { allowed: true, retryAfter: 0 };
	} catch (err) {
		console.error('Rate limit KV error (failing open):', err);
		return { allowed: true, retryAfter: 0 };
	}
}
