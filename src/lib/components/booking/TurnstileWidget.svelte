<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { loadTurnstileScript, type TurnstileApi } from '$lib/utils/turnstile';
	import { theme, type ResolvedTheme } from '$lib/stores/theme.svelte';

	interface Props {
		siteKey: string;
		action?: string;
		resetTrigger?: number;
		onToken: (token: string) => void;
		onError?: (message: string) => void;
	}

	let {
		siteKey,
		action = 'booking',
		resetTrigger = 0,
		onToken,
		onError
	}: Props = $props();

	let containerEl = $state<HTMLDivElement | null>(null);
	let widgetId = $state<string | undefined>(undefined);
	let turnstileApi: TurnstileApi | null = null;
	let renderedTheme: ResolvedTheme | null = null;

	function renderWidget(api: TurnstileApi, widgetTheme: ResolvedTheme) {
		if (!containerEl) return;
		if (widgetId !== undefined) {
			try {
				api.remove(widgetId);
			} catch {
				// Ignore errors if widget was already unmounted
			}
			widgetId = undefined;
		}
		renderedTheme = widgetTheme;
		widgetId = api.render(containerEl, {
			sitekey: siteKey,
			action,
			theme: widgetTheme,
			callback: (token: string) => onToken(token),
			'expired-callback': () => onToken(''),
			'timeout-callback': () => onToken(''),
			'error-callback': () => {
				onToken('');
				onError?.('Human verification failed. Please retry.');
			}
		});
	}

	onMount(() => {
		let cancelled = false;

		loadTurnstileScript()
			.then((api) => {
				if (cancelled || !containerEl) return;
				turnstileApi = api;
				renderWidget(api, theme.resolved);
			})
			.catch(() => {
				if (cancelled) return;
				onToken('');
				onError?.('Could not load human verification. Please refresh and try again.');
			});

		return () => {
			cancelled = true;
			const idToRemove = widgetId;
			widgetId = undefined;
			renderedTheme = null;
			if (idToRemove !== undefined && (turnstileApi || window.turnstile)) {
				try {
					(turnstileApi || window.turnstile)?.remove(idToRemove);
				} catch {
					// Ignore errors if widget was already unmounted
				}
			}
			onToken('');
		};
	});

	$effect(() => {
		const nextTheme = theme.resolved;
		untrack(() => {
			if (!turnstileApi || !containerEl || renderedTheme === nextTheme) return;
			renderWidget(turnstileApi, nextTheme);
			onToken('');
		});
	});

	$effect(() => {
		const trigger = resetTrigger;
		if (trigger <= 0) return;

		untrack(() => {
			if (widgetId !== undefined && window.turnstile) {
				window.turnstile.reset(widgetId);
			}
			onToken('');
		});
	});
</script>

<div bind:this={containerEl} class="min-h-[65px]"></div>
