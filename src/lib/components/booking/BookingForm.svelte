<script lang="ts">
	import TurnstileWidget from './TurnstileWidget.svelte';

	interface Props {
		bookingForm: {
			name: string;
			email: string;
			notes: string;
		};
		bookingStatus: 'idle' | 'submitting' | 'success' | 'error';
		bookingError: string;
		brandColor: string;
		brandDark: string;
		turnstileSiteKey?: string | null;
		renderTurnstile?: boolean;
		turnstileResetTrigger?: number;
		onTurnstileToken?: (token: string) => void;
		onTurnstileError?: (message: string) => void;
		onSubmit: (e: Event) => void;
	}

	let {
		bookingForm = $bindable(),
		bookingStatus,
		bookingError,
		brandColor,
		brandDark,
		turnstileSiteKey = null,
		renderTurnstile = true,
		turnstileResetTrigger = 0,
		onTurnstileToken,
		onTurnstileError,
		onSubmit
	}: Props = $props();
</script>

<div class="max-w-md">
	<h2 class="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-6">Enter Details</h2>

	{#if bookingError}
		<div class="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 rounded-lg p-4 mb-6">
			{bookingError}
		</div>
	{/if}

	<form onsubmit={onSubmit} class="space-y-5">
		<div>
			<label for="name" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Name *</label>
			<input
				type="text"
				id="name"
				bind:value={bookingForm.name}
				required
				class="w-full px-4 py-3 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-700 rounded-lg focus:ring-2 focus:border-transparent outline-none"
				style="--tw-ring-color: {brandColor}"
			/>
		</div>
		<div>
			<label for="email" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Email *</label>
			<input
				type="email"
				id="email"
				bind:value={bookingForm.email}
				required
				class="w-full px-4 py-3 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-700 rounded-lg focus:ring-2 focus:border-transparent outline-none"
				style="--tw-ring-color: {brandColor}"
			/>
		</div>
		<div>
			<label for="notes" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
				Please share anything that will help prepare for our meeting.
			</label>
			<textarea
				id="notes"
				bind:value={bookingForm.notes}
				rows="4"
				class="w-full px-4 py-3 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-700 rounded-lg focus:ring-2 focus:border-transparent outline-none resize-none"
				style="--tw-ring-color: {brandColor}"
			></textarea>
		</div>
		{#if turnstileSiteKey && renderTurnstile}
			<TurnstileWidget
				siteKey={turnstileSiteKey}
				action="booking"
				resetTrigger={turnstileResetTrigger}
				onToken={(token) => onTurnstileToken?.(token)}
				onError={(message) => onTurnstileError?.(message)}
			/>
		{/if}
		<button
			type="submit"
			disabled={bookingStatus === 'submitting'}
			class="w-full text-white py-3 px-6 rounded-full font-semibold transition disabled:opacity-50"
			style="background-color: {brandColor}"
			onmouseenter={(e) => e.currentTarget.style.backgroundColor = brandDark}
			onmouseleave={(e) => e.currentTarget.style.backgroundColor = brandColor}
		>
			{bookingStatus === 'submitting' ? 'Scheduling...' : 'Schedule Event'}
		</button>
	</form>
</div>
