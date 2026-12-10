<script lang="ts">
	import type { PageData } from './$types';
	import { CalendarSettings } from '$lib/components/dashboard';
	import ThemeToggle from '$lib/components/ThemeToggle.svelte';

	let { data }: { data: PageData } = $props();
</script>

<div class="min-h-screen bg-gray-50 dark:bg-gray-950">
	<!-- Header -->
	<header class="bg-white dark:bg-gray-900 shadow-sm border-b border-transparent dark:border-gray-800">
		<div class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
			<div class="flex items-center justify-between gap-4">
				<div class="flex items-center gap-4">
					<a href="/dashboard" aria-label="Back to dashboard" class="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
						<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path>
						</svg>
					</a>
					<div>
						<h1 class="text-2xl font-bold text-gray-900 dark:text-gray-100">Calendar Settings</h1>
						<p class="text-sm text-gray-600 dark:text-gray-400">Connect calendars and configure defaults</p>
					</div>
				</div>
				<ThemeToggle />
			</div>
		</div>
	</header>

	<main class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
		<CalendarSettings user={data.user} outlookConfigured={data.outlookConfigured} />
	</main>
</div>
