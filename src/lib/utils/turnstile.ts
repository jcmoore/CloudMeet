/**
 * Browser loader for Cloudflare Turnstile explicit rendering.
 */

export interface TurnstileRenderOptions {
	sitekey: string;
	action?: string;
	theme?: 'light' | 'dark' | 'auto';
	callback?: (token: string) => void;
	'expired-callback'?: () => void;
	'timeout-callback'?: () => void;
	'error-callback'?: (errorCode?: string) => void;
}

export interface TurnstileApi {
	render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
	reset: (widgetId?: string) => void;
	remove: (widgetId: string) => void;
}

declare global {
	interface Window {
		turnstile?: TurnstileApi;
		__cloudmeetTurnstileLoad?: () => void;
	}
}

let loadPromise: Promise<TurnstileApi> | null = null;

/**
 * Load the Turnstile client script once in explicit render mode.
 */
export function loadTurnstileScript(): Promise<TurnstileApi> {
	if (typeof window === 'undefined') {
		return Promise.reject(new Error('Turnstile can only load in the browser'));
	}

	if (window.turnstile) {
		return Promise.resolve(window.turnstile);
	}

	if (loadPromise) {
		return loadPromise;
	}

	loadPromise = new Promise<TurnstileApi>((resolve, reject) => {
		const cleanupCallback = () => {
			delete window.__cloudmeetTurnstileLoad;
		};

		window.__cloudmeetTurnstileLoad = () => {
			cleanupCallback();
			if (window.turnstile) {
				resolve(window.turnstile);
			} else {
				loadPromise = null;
				reject(new Error('Turnstile API unavailable after script load'));
			}
		};

		const existing = document.querySelector<HTMLScriptElement>(
			'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
		);
		if (existing) {
			existing.addEventListener(
				'error',
				() => {
					cleanupCallback();
					loadPromise = null;
					reject(new Error('Failed to load Turnstile verification script'));
				},
				{ once: true }
			);
			return;
		}

		const script = document.createElement('script');
		script.src =
			'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=__cloudmeetTurnstileLoad&render=explicit';
		script.async = true;
		script.defer = true;
		script.onerror = () => {
			cleanupCallback();
			script.remove();
			loadPromise = null;
			reject(new Error('Failed to load Turnstile verification script'));
		};
		document.head.appendChild(script);
	});

	return loadPromise;
}
