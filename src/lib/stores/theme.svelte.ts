export const THEME_STORAGE_KEY = 'cloudmeet-theme';

export type ResolvedTheme = 'light' | 'dark';
export type ThemePreference = 'light' | 'dark' | 'system';

/**
 * Resolve the effective theme from stored preference and OS dark mode preference.
 */
export function resolveTheme(
	stored: string | null | undefined,
	systemPrefersDark: boolean
): ResolvedTheme {
	if (stored === 'dark') return 'dark';
	if (stored === 'light') return 'light';
	return systemPrefersDark ? 'dark' : 'light';
}

let resolvedState = $state<ResolvedTheme>('light');
let preferenceState = $state<ThemePreference>('system');

function applyDomTheme(resolved: ResolvedTheme): void {
	if (typeof document === 'undefined') return;
	document.documentElement.classList.toggle('dark', resolved === 'dark');
}

function getSystemPrefersDark(): boolean {
	if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
		return false;
	}
	return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export const theme = {
	get resolved(): ResolvedTheme {
		return resolvedState;
	},
	get preference(): ThemePreference {
		return preferenceState;
	},
	get isDark(): boolean {
		return resolvedState === 'dark';
	},

	/**
	 * Initialize theme state on mount and subscribe to OS preference updates.
	 */
	init(): () => void {
		if (typeof window === 'undefined') return () => {};

		let stored: string | null = null;
		try {
			stored = window.localStorage.getItem(THEME_STORAGE_KEY);
		} catch {
			stored = null;
		}

		preferenceState = stored === 'light' || stored === 'dark' ? stored : 'system';
		const systemDark = getSystemPrefersDark();
		resolvedState = resolveTheme(stored, systemDark);
		applyDomTheme(resolvedState);

		if (typeof window.matchMedia !== 'function') {
			return () => {};
		}

		const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
		const handleChange = (event: MediaQueryListEvent) => {
			if (preferenceState === 'system') {
				resolvedState = event.matches ? 'dark' : 'light';
				applyDomTheme(resolvedState);
			}
		};

		mediaQuery.addEventListener('change', handleChange);
		return () => mediaQuery.removeEventListener('change', handleChange);
	},

	/**
	 * Explicitly set and persist the theme preference.
	 */
	set(next: ThemePreference): void {
		preferenceState = next;
		try {
			if (typeof window !== 'undefined') {
				if (next === 'system') {
					window.localStorage.removeItem(THEME_STORAGE_KEY);
				} else {
					window.localStorage.setItem(THEME_STORAGE_KEY, next);
				}
			}
		} catch {
			// Ignore storage failures in restricted contexts
		}

		resolvedState = resolveTheme(next === 'system' ? null : next, getSystemPrefersDark());
		applyDomTheme(resolvedState);
	},

	/**
	 * Toggle between light and dark theme immediately.
	 */
	toggle(): void {
		this.set(resolvedState === 'dark' ? 'light' : 'dark');
	}
};
