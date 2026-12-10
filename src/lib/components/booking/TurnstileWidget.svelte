<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { loadTurnstileScript, type TurnstileApi } from '$lib/utils/turnstile';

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

	onMount(() => {
		let cancelled = false;

		loadTurnstileScript()
			.then((api) => {
				if (cancelled || !containerEl) return;
				turnstileApi = api;
				widgetId = api.render(containerEl, {
					sitekey: siteKey,
					action,
					theme: 'light',
					callback: (token: string) => onToken(token),
					'expired-callback': () => onToken(''),
					'timeout-callback': () => onToken(''),
					'error-callback': () => {
						onToken('');
						onError?.('Human verification failed. Please retry.');
					}
				});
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
