<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageData, ActionData } from './$types';
	import Footer from '$lib/components/Footer.svelte';
	import ThemeToggle from '$lib/components/ThemeToggle.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let cancelling = $state(false);
	let reason = $state('');
	const success = $derived(page.url.searchParams.get('success') === 'true');

	function formatDateTime(dateStr: string) {
		const date = new Date(dateStr);
		return new Intl.DateTimeFormat('en-US', {
			weekday: 'long',
			year: 'numeric',
			month: 'long',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit',
			hour12: true,
			timeZoneName: 'short'
		}).format(date);
	}

	function handleSubmit() {
		cancelling = true;
		return async ({ update }: any) => {
			await update();
			cancelling = false;
		};
	}
</script>

<svelte:head>
	<title>Cancel Booking</title>
</svelte:head>

<div class="min-h-screen bg-gray-50 dark:bg-gray-950 py-12">
	<div class="max-w-2xl mx-auto px-4">
		<div class="flex justify-end mb-4">
			<ThemeToggle />
		</div>
		{#if success || data.alreadyCanceled}
			<!-- Success Message -->
			<div class="bg-white dark:bg-gray-900 border border-transparent dark:border-gray-800 rounded-lg shadow-lg p-5 sm:p-8 text-center">
				<div class="w-16 h-16 bg-green-100 dark:bg-green-900/40 rounded-full flex items-center justify-center mx-auto mb-4">
					<svg class="w-8 h-8 text-green-600 dark:text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M5 13l4 4L19 7"
						></path>
					</svg>
				</div>
				<h1 class="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-2">Booking Cancelled</h1>
				<p class="text-gray-600 dark:text-gray-400 mb-6">
					Your meeting has been cancelled successfully. The host has been notified.
				</p>
				<a
					href="/{data.booking.event_slug}"
					class="inline-block px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
				>
					Book Another Meeting
				</a>
			</div>
		{:else}
			<!-- Cancellation Form -->
			<div class="bg-white dark:bg-gray-900 border border-transparent dark:border-gray-800 rounded-lg shadow-lg p-5 sm:p-8">
				<h1 class="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-6">Cancel Booking</h1>

				{#if form?.error}
					<div class="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 rounded-lg p-4 mb-6">
						Error: {form.error}
					</div>
				{/if}

				<div class="bg-gray-50 dark:bg-gray-800/70 border border-gray-200 dark:border-gray-700 rounded-lg p-6 mb-6">
					<h2 class="font-semibold text-gray-900 dark:text-gray-100 mb-4">Booking Details</h2>
					<div class="space-y-2 text-sm">
						<div>
							<span class="text-gray-600 dark:text-gray-400">Event:</span>
							<span class="ml-2 text-gray-900 dark:text-gray-100 font-medium">{data.booking.event_name}</span>
						</div>
						<div>
							<span class="text-gray-600 dark:text-gray-400">With:</span>
							<span class="ml-2 text-gray-900 dark:text-gray-100 font-medium">{data.booking.host_name}</span>
						</div>
						<div>
							<span class="text-gray-600 dark:text-gray-400">Time:</span>
							<span class="ml-2 text-gray-900 dark:text-gray-100 font-medium"
								>{formatDateTime(data.booking.start_time)}</span
							>
						</div>
						<div>
							<span class="text-gray-600 dark:text-gray-400">Attendee:</span>
							<span class="ml-2 text-gray-900 dark:text-gray-100 font-medium">{data.booking.attendee_name}</span>
						</div>
					</div>
				</div>

				<div class="mb-6">
					<label for="reason" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
						Reason for cancellation (optional)
					</label>
					<textarea
						id="reason"
						name="reason"
						bind:value={reason}
						rows="3"
						class="w-full px-3 py-2 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 border border-gray-300 dark:border-gray-700 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm"
						placeholder="Let the host know why you're cancelling..."
					></textarea>
				</div>

				<div class="bg-yellow-50 dark:bg-yellow-950/60 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4 mb-6">
					<p class="text-sm text-yellow-800 dark:text-yellow-200">
						<strong>Warning:</strong> This action cannot be undone. The host will be notified of the cancellation.
					</p>
				</div>

				<form method="POST" use:enhance={handleSubmit}>
					<input type="hidden" name="reason" value={reason} />
					<div class="flex flex-col sm:flex-row gap-3 sm:gap-4">
						<button
							type="submit"
							disabled={cancelling}
							class="flex-1 px-6 py-3 bg-red-600 text-white rounded-lg hover:bg-red-700 transition disabled:opacity-50 font-medium"
						>
							{cancelling ? 'Cancelling...' : 'Yes, Cancel Booking'}
						</button>
						<a
							href="/{data.booking.event_slug}"
							class="flex-1 px-6 py-3 bg-gray-200 dark:bg-gray-800 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-700 transition text-center font-medium"
						>
							Keep Booking
						</a>
					</div>
				</form>
			</div>
		{/if}

		<Footer class="mt-6" />
	</div>
</div>
