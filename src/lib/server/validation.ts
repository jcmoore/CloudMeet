/**
 * Input validation utilities
 * Provides robust validation for user inputs
 */

import validator from 'validator';

/**
 * Maximum length limits for various fields
 */
export const MAX_LENGTHS = {
	name: 100,
	email: 254, // RFC 5321 maximum
	description: 5000,
	notes: 1000,
	slug: 50
} as const;

/**
 * Validate email address using validator.js library
 * Rejects invalid formats like: a@b.c, test@domain..com, @domain.com, user@.com
 */
export function isValidEmail(email: string): boolean {
	if (!email || typeof email !== 'string') {
		return false;
	}

	// Check length (RFC 5321: max 254 characters)
	if (email.length > MAX_LENGTHS.email) {
		return false;
	}

	// Use validator.js for robust email validation
	return validator.isEmail(email, {
		allow_display_name: false,
		require_tld: true,
		allow_ip_domain: false
	});
}

/**
 * Validate string length
 * @returns Error message if invalid, null if valid
 */
export function validateLength(
	value: string | null | undefined,
	fieldName: string,
	maxLength: number,
	required: boolean = false
): string | null {
	if (!value || value.trim().length === 0) {
		if (required) {
			return `${fieldName} is required`;
		}
		return null;
	}

	if (value.length > maxLength) {
		return `${fieldName} must be ${maxLength} characters or less`;
	}

	return null;
}

/**
 * Validate multiple fields at once
 * @returns First error message found, or null if all valid
 */
export function validateFields(validations: (string | null)[]): string | null {
	for (const error of validations) {
		if (error) {
			return error;
		}
	}
	return null;
}

const HTML_ESCAPE_MAP: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;'
};

/**
 * Escape HTML special characters for safe interpolation in HTML templates and attributes.
 */
export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

/**
 * Escape HTML and convert newlines to <br> for multi-line messages in emails.
 */
export function escapeHtmlWithBreaks(value: string): string {
	return escapeHtml(value).replace(/\r?\n/g, '<br>');
}

/**
 * Strip CR, LF, and NUL bytes from email headers / subject lines.
 */
export function sanitizeHeaderValue(value: string): string {
	return value.replace(/[\r\n\0]+/g, ' ').trim();
}

/**
 * Format an RFC 5322 From header with safely sanitized and quoted display name.
 */
export function formatFromHeader(displayName: string, email: string): string {
	const safeEmail = sanitizeHeaderValue(email).replace(/[<>"]/g, '');
	const cleanName = sanitizeHeaderValue(displayName);
	if (!cleanName) {
		return safeEmail;
	}
	const quotedName = cleanName.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
	return `"${quotedName}" <${safeEmail}>`;
}

/**
 * Allow only http: or https: URLs (rejecting javascript:, data:, vbscript:, whitespace/control chars).
 */
export function sanitizeSafeUrl(url: string | null | undefined): string | null {
	if (!url || typeof url !== 'string') return null;
	const trimmed = url.trim();
	if (!trimmed || /[\r\n\0]/.test(trimmed)) return null;
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
			return null;
		}
		return parsed.toString();
	} catch {
		return null;
	}
}

/**
 * Validate CSS hex color (#RRGGBB) or return fallback.
 */
export function sanitizeBrandColor(
	color: string | null | undefined,
	fallback = '#3b82f6'
): string {
	if (color && /^#[0-9A-Fa-f]{6}$/.test(color)) {
		return color;
	}
	return fallback;
}

/**
 * Validate whether a string is a recognized IANA time zone.
 */
export function isValidTimezone(tz: string | null | undefined): tz is string {
	if (!tz || typeof tz !== 'string' || tz.length > 100) return false;
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: tz });
		return true;
	} catch {
		return false;
	}
}

export type RasterImageMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';

/**
 * Verify image magic bytes to ensure uploaded data is a real raster image (rejects SVG & polyglots).
 */
export function validateRasterImageBytes(bytes: Uint8Array): RasterImageMime | null {
	if (bytes.length < 12) return null;

	// PNG: 89 50 4E 47 0D 0A 1A 0A
	if (
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return 'image/png';
	}

	// JPEG: FF D8 FF
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return 'image/jpeg';
	}

	// GIF: GIF87a or GIF89a
	if (
		bytes[0] === 0x47 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x38 &&
		(bytes[4] === 0x37 || bytes[4] === 0x39) &&
		bytes[5] === 0x61
	) {
		return 'image/gif';
	}

	// WebP: RIFF....WEBP
	if (
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return 'image/webp';
	}

	return null;
}

const DATA_IMAGE_RE = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/=]+)$/;

/**
 * Validate profileImage / cover_image string values: allow strict raster data: URLs within byte limit
 * or clean https:// URLs <= 2048 chars. Rejects SVG, data:text/html, javascript:, and oversized blobs.
 */
export function isValidImageReference(value: string, maxBytes = 2 * 1024 * 1024): boolean {
	if (typeof value !== 'string') return false;
	const trimmed = value.trim();
	if (!trimmed) return false;

	const dataMatch = DATA_IMAGE_RE.exec(trimmed);
	if (dataMatch) {
		const b64 = dataMatch[2];
		const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
		const decodedBytes = Math.floor((b64.length * 3) / 4) - padding;
		return decodedBytes > 0 && decodedBytes <= maxBytes;
	}

	if (trimmed.length <= 2048 && !/[\s\r\n\0]/.test(trimmed)) {
		try {
			const parsed = new URL(trimmed);
			return parsed.protocol === 'https:';
		} catch {
			return false;
		}
	}

	return false;
}

const ALLOWED_RICH_TAGS = new Set([
	'b',
	'strong',
	'i',
	'em',
	'u',
	'ul',
	'ol',
	'li',
	'p',
	'br',
	'div'
]);

const STRIP_BLOCK_RE =
	/<(script|style|iframe|object|embed|form|svg|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

/**
 * Deterministic server-side HTML sanitizer for rich-text event descriptions.
 * Strips dangerous blocks and all disallowed tags/attributes, leaving only simple formatting tags.
 */
export function sanitizeRichTextHtml(html: string): string {
	if (!html) return '';

	let cleaned = html;
	let prev: string;
	do {
		prev = cleaned;
		cleaned = cleaned
			.replace(/<!--[\s\S]*?-->/g, '')
			.replace(STRIP_BLOCK_RE, '')
			.replace(/<\/?(script|style|iframe|object|embed|form|svg|noscript|template)\b[^>]*>/gi, '');
	} while (cleaned !== prev);

	const out: string[] = [];
	const tagRe = /<[^<>]*>/g;
	let lastIndex = 0;
	let match: RegExpExecArray | null;

	while ((match = tagRe.exec(cleaned)) !== null) {
		if (match.index > lastIndex) {
			out.push(cleaned.slice(lastIndex, match.index).replace(/</g, '&lt;').replace(/>/g, '&gt;'));
		}

		const rawTag = match[0];
		const parsed = /^<(\/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)(?:[\s/][^<>]*)?>$/.exec(rawTag);
		if (parsed) {
			const isClosing = parsed[1] === '/';
			const tagName = parsed[2].toLowerCase();
			if (ALLOWED_RICH_TAGS.has(tagName)) {
				if (isClosing) {
					if (tagName !== 'br') out.push(`</${tagName}>`);
				} else {
					out.push(`<${tagName}>`);
				}
			}
		}

		lastIndex = match.index + rawTag.length;
	}

	if (lastIndex < cleaned.length) {
		out.push(cleaned.slice(lastIndex).replace(/</g, '&lt;').replace(/>/g, '&gt;'));
	}

	return out.join('');
}

/**
 * Strip HTML tags to readable plain text (used in plain-text emails).
 */
export function stripHtmlToText(html: string): string {
	if (!html) return '';
	return sanitizeRichTextHtml(html)
		.replace(/<\s*br\s*\/?>/gi, '\n')
		.replace(/<\/(p|div|li|ul|ol)>/gi, '\n')
		.replace(/<[^>]+>/g, '')
		.replace(/&nbsp;/gi, ' ')
		.replace(/&amp;/gi, '&')
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&quot;/gi, '"')
		.replace(/&#39;/gi, "'")
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}
