/**
 * Cryptographic helpers (Workers Web Crypto API)
 * - Constant-time secret and signature comparisons
 * - Symmetric AES-256-GCM encryption for OAuth refresh tokens at rest
 */

const TOKEN_PREFIX = 'enc:v1:';
const TOKEN_KEY_CONTEXT = 'cloudmeet:token-enc:v1:';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Constant-time comparison for equal-length strings (e.g. hex HMAC signatures).
 */
export function timingSafeEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	}
	return diff === 0;
}

/**
 * Constant-time comparison for arbitrary-length secrets.
 * Hashes both values with SHA-256 first so length differences are not leaked.
 */
export async function timingSafeSecretEqual(a: string, b: string): Promise<boolean> {
	const [hashA, hashB] = await Promise.all([
		crypto.subtle.digest('SHA-256', encoder.encode(a)),
		crypto.subtle.digest('SHA-256', encoder.encode(b))
	]);
	const bytesA = new Uint8Array(hashA);
	const bytesB = new Uint8Array(hashB);
	let diff = 0;
	for (let i = 0; i < bytesA.length; i++) {
		diff |= bytesA[i] ^ bytesB[i];
	}
	return diff === 0;
}

export function isEncryptedToken(value: string): boolean {
	return value.startsWith(TOKEN_PREFIX);
}

export function getTokenEncryptionKey(
	env: { TOKEN_ENCRYPTION_KEY?: string; JWT_SECRET?: string } | undefined
): string | undefined {
	return env?.TOKEN_ENCRYPTION_KEY?.trim() || env?.JWT_SECRET?.trim() || undefined;
}

function bytesToBase64Url(bytes: Uint8Array): string {
	let binary = '';
	const chunkSize = 8192;
	for (let i = 0; i < bytes.length; i += chunkSize) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
	const padded = input
		.replace(/-/g, '+')
		.replace(/_/g, '/')
		.padEnd(Math.ceil(input.length / 4) * 4, '=');
	const binary = atob(padded);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

async function deriveAesKey(secret: string, usages: KeyUsage[]): Promise<CryptoKey> {
	const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`${TOKEN_KEY_CONTEXT}${secret}`));
	return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, usages);
}

/**
 * Encrypt a sensitive token using AES-256-GCM with a random 96-bit IV.
 */
export async function encryptToken(plaintext: string, secret: string): Promise<string> {
	const key = await deriveAesKey(secret, ['encrypt']);
	const iv = new Uint8Array(12);
	crypto.getRandomValues(iv);
	const ciphertext = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv },
		key,
		encoder.encode(plaintext)
	);
	return `${TOKEN_PREFIX}${bytesToBase64Url(iv)}:${bytesToBase64Url(new Uint8Array(ciphertext))}`;
}

/**
 * Decrypt a stored token. Plaintext legacy values (without `enc:v1:`) pass through unchanged.
 */
export async function decryptToken(stored: string, secret: string): Promise<string> {
	if (!isEncryptedToken(stored)) {
		return stored;
	}
	const rest = stored.slice(TOKEN_PREFIX.length);
	const sep = rest.indexOf(':');
	if (sep <= 0) {
		throw new Error('Invalid encrypted token format');
	}
	const iv = base64UrlToBytes(rest.slice(0, sep));
	const ciphertext = base64UrlToBytes(rest.slice(sep + 1));
	if (iv.length !== 12 || ciphertext.length === 0) {
		throw new Error('Invalid encrypted token payload');
	}
	const key = await deriveAesKey(secret, ['decrypt']);
	const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
	return decoder.decode(plaintext);
}
