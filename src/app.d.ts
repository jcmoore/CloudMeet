/// <reference types="@sveltejs/kit" />
/// <reference types="@cloudflare/workers-types" />

declare global {
	namespace App {
		interface Platform {
			env: {
				DB?: D1Database;
				DATABASE_URL?: string;
				KV: KVNamespace;
				/** Optional R2 bucket holding the reminder gate (see $lib/server/reminders) */
				REMINDER_GATE?: R2Bucket;
				GOOGLE_CLIENT_ID: string;
				GOOGLE_CLIENT_SECRET: string;
				MICROSOFT_CLIENT_ID?: string;
				MICROSOFT_CLIENT_SECRET?: string;
				JWT_SECRET: string;
				TOKEN_ENCRYPTION_KEY?: string;
				BASE_URL: string;
				APP_URL?: string;
				ADMIN_EMAIL?: string;
				CF_ACCESS_TEAM_DOMAIN?: string;
				CF_ACCESS_AUD?: string;
				EMAIL?: SendEmail;
				EMAILIT_API_KEY?: string;
				EMAIL_FROM?: string;
				TURNSTILE_SITE_KEY?: string;
				TURNSTILE_SECRET_KEY?: string;
				TURNSTILE_HOSTNAMES?: string;
				CRON_SECRET?: string;
			};
			context?: {
				waitUntil(promise: Promise<any>): void;
			};
			caches?: CacheStorage & { default: Cache };
		}
		interface Locals {
			user?: {
				id: string;
				email: string;
				name: string;
			};
		}
	}
}

export {};