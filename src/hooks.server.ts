import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { env as workerEnv } from 'cloudflare:workers';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const AUTHENTICATED_MUTATION_PATHS = [
	'/api/bookings/cancel',
	'/api/bookings/propose-reschedule',
	'/api/profile',
	'/api/email-templates',
	'/auth/logout',
	'/auth/outlook/disconnect'
];

function getAllowedOrigins(url: URL, appUrl?: string): Set<string> {
	const allowed = new Set<string>([url.origin]);
	if (appUrl) {
		try {
			allowed.add(new URL(appUrl.trim()).origin);
		} catch {
			// Ignore invalid APP_URL
		}
	}
	return allowed;
}

function isAuthenticatedMutationPath(pathname: string): boolean {
	return AUTHENTICATED_MUTATION_PATHS.some(
		(prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
	);
}

function applySecurityHeaders(response: Response, isHttps: boolean): Response {
	try {
		response.headers.set('X-Frame-Options', 'DENY');
		response.headers.set('X-Content-Type-Options', 'nosniff');
		response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
		response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
		if (isHttps) {
			response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
		}
		return response;
	} catch {
		const headers = new Headers(response.headers);
		headers.set('X-Frame-Options', 'DENY');
		headers.set('X-Content-Type-Options', 'nosniff');
		headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
		headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
		if (isHttps) {
			headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
		}
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers
		});
	}
}

export const handle: Handle = async ({ event, resolve }) => {
	if (!event.platform?.env) {
		const mutableEvent = event as { platform?: App.Platform };
		mutableEvent.platform = {
			...event.platform,
			env: workerEnv as unknown as App.Platform['env']
		};
	}

	const { request, url, platform } = event;
	const isHttps = url.protocol === 'https:';

	if (STATE_CHANGING_METHODS.has(request.method.toUpperCase())) {
		const allowedOrigins = getAllowedOrigins(url, platform?.env?.APP_URL);
		const origin = request.headers.get('origin');
		const secFetchSite = request.headers.get('sec-fetch-site');

		if (origin && !allowedOrigins.has(origin)) {
			return applySecurityHeaders(new Response('Forbidden', { status: 403 }), isHttps);
		}

		if (secFetchSite === 'cross-site') {
			return applySecurityHeaders(new Response('Forbidden', { status: 403 }), isHttps);
		}

		if (
			isAuthenticatedMutationPath(url.pathname) &&
			secFetchSite === 'same-site' &&
			(!origin || !allowedOrigins.has(origin))
		) {
			return applySecurityHeaders(new Response('Forbidden', { status: 403 }), isHttps);
		}
	}

	const response = await resolve(event);
	return applySecurityHeaders(response, isHttps);
};

export const handleError: HandleServerError = (input) => {
	const { kind, event } = input;
	const errorId = crypto.randomUUID().slice(0, 8);
	const rayId = event.request.headers.get('cf-ray') ?? undefined;
	const status = kind === 'unknown' ? 500 : input.error.status;
	const details =
		kind === 'unknown'
			? input.error instanceof Error
				? { name: input.error.name, message: input.error.message, stack: input.error.stack }
				: String(input.error)
			: { message: input.error.message };

	const payload = {
		errorId,
		kind,
		status,
		method: event.request.method,
		path: event.url.pathname,
		rayId,
		error: details
	};

	if (status >= 500) {
		console.error(JSON.stringify(payload));
	} else {
		console.warn(JSON.stringify(payload));
	}

	if (kind === 'unknown') {
		return {
			message: `Internal Error (ref: ${errorId})`
		};
	}
};
