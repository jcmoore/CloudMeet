<script lang="ts">
	import type { PageData } from './$types';
	import TimezoneSelector from '$lib/components/TimezoneSelector.svelte';
	import Footer from '$lib/components/Footer.svelte';
	import ThemeToggle from '$lib/components/ThemeToggle.svelte';
	import { createBrandColors } from '$lib/utils/colorUtils';
	import { detectTimezone, getCurrentTime } from '$lib/constants/timezones';
	import { formatDateLocal, formatSelectedDate } from '$lib/utils/dateFormatters';
	import { BookingCalendar } from '$lib/components/booking';

	let { data }: { data: PageData } = $props();

	// Brand colors
	const brandColor = data.booking.brandColor;
	const colors = createBrandColors(brandColor);

	let selectedDate = $state<string | null>(null);
	let selectedSlot = $state<{ start: string; end: string } | null>(null);
	let availableSlots = $state<Array<{ start: string; end: string }>>([]);
	let loading = $state(false);
	let rescheduleStatus = $state<'idle' | 'submitting' | 'success' | 'error'>('idle');
	let rescheduleError = $state('');
	let newMeetingUrl = $state<string | null>(null);

	// Track which dates have available slots
	let availableDates = $state<Set<string>>(new Set());
	let loadingAvailability = $state(false);

	// Timezone state
	let selectedTimezone = $state(detectTimezone());
	let showTimezoneDropdown = $state(false);

	// Calendar state
	let currentMonth = $state(new Date());

	// Date/time formatters
	const use12Hour = data.timeFormat !== '24h';

	function formatTime(isoStr: string) {
		const date = new Date(isoStr);
		return new Intl.DateTimeFormat('en-US', {
			hour: 'numeric',
			minute: '2-digit',
			hour12: use12Hour,
			timeZone: selectedTimezone
		}).format(date);
	}

	function formatTimeRange(start: string, end: string) {
		return `${formatTime(start)} - ${formatTime(end)}`;
	}

	function formatOriginalDateTime(dateStr: string) {
		const date = new Date(dateStr);
		return new Intl.DateTimeFormat('en-US', {
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit',
			hour12: use12Hour,
			timeZone: selectedTimezone
		}).format(date);
	}

	function prevMonth() {
		currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1);
		fetchMonthAvailability();
	}

	function nextMonth() {
		currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1);
		fetchMonthAvailability();
	}

	async function fetchMonthAvailability() {
		loadingAvailability = true;

		try {
			const year = currentMonth.getFullYear();
			const month = currentMonth.getMonth() + 1;
			const monthStr = `${year}-${String(month).padStart(2, '0')}`;

			const response = await fetch(`/api/availability/month?event=${data.booking.eventSlug}&month=${monthStr}`);
			if (!response.ok) throw new Error('Failed to fetch availability');

			const result = await response.json() as { availableDates?: string[] };
			availableDates = new Set(result.availableDates || []);
		} catch (error) {
			console.error('Error fetching month availability:', error);
			availableDates = new Set();
		} finally {
			loadingAvailability = false;
		}
	}

	$effect(() => {
		fetchMonthAvailability();
	});

	async function handleDateSelect(dateStr: string) {
		selectedDate = dateStr;
		selectedSlot = null;
		loading = true;

		try {
			const response = await fetch(`/api/availability?event=${data.booking.eventSlug}&date=${dateStr}`);
			if (!response.ok) throw new Error('Failed to fetch availability');
			const result = await response.json() as { slots?: Array<{ start: string; end: string }> };
			availableSlots = result.slots || [];
		} catch (error) {
			console.error('Error fetching availability:', error);
			availableSlots = [];
		} finally {
			loading = false;
		}
	}

	function selectSlot(slot: { start: string; end: string }) {
		selectedSlot = slot;
	}

	async function handleReschedule() {
		if (!selectedSlot) return;

		rescheduleStatus = 'submitting';
		rescheduleError = '';

		try {
			const response = await fetch('/api/bookings/reschedule', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					bookingId: data.booking.id,
					newStartTime: selectedSlot.start,
					newEndTime: selectedSlot.end,
					timezone: selectedTimezone
				})
			});

			if (!response.ok) {
				const errData = await response.json() as { message?: string };
				throw new Error(errData.message || 'Failed to reschedule booking');
			}

			const result = await response.json() as { meetingUrl?: string };
			newMeetingUrl = result.meetingUrl || null;
			rescheduleStatus = 'success';
		} catch (error: any) {
			console.error('Reschedule error:', error);
			rescheduleError = error.message || 'Failed to reschedule booking';
			rescheduleStatus = 'error';
		}
	}
</script>

<svelte:head>
	<title>Reschedule Meeting</title>
</svelte:head>

<div
	class="min-h-screen bg-gray-100 dark:bg-gray-950 flex flex-col items-center justify-center p-4 relative transition-colors"
	style="--brand-color: {brandColor}; --brand-light: {colors.light}; --brand-lighter: {colors.lighter}; --brand-dark: {colors.dark}; --brand-rgb: {colors.rgb.r}, {colors.rgb.g}, {colors.rgb.b};"
>
	<div class="w-full {rescheduleStatus === 'success' ? 'max-w-md' : selectedDate ? 'max-w-[920px]' : 'max-w-[680px]'} flex justify-end mb-3">
		<ThemeToggle />
	</div>

	{#if rescheduleStatus === 'success'}
		<!-- Success Screen -->
		<div class="bg-white dark:bg-gray-900 border border-transparent dark:border-gray-800 rounded-2xl shadow-lg p-5 sm:p-8 max-w-md w-full">
			<div class="text-center">
				<div class="w-20 h-20 bg-green-100 dark:bg-green-900/40 rounded-full flex items-center justify-center mx-auto mb-6">
					<svg class="w-10 h-10 text-green-600 dark:text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path>
					</svg>
				</div>
				<h1 class="text-2xl font-semibold text-gray-900 dark:text-gray-100 mb-2">Meeting Rescheduled!</h1>
				<p class="text-gray-600 dark:text-gray-400 mb-8">Your meeting has been rescheduled. A calendar update has been sent to your email.</p>

				<div class="bg-gray-50 dark:bg-gray-800/60 border border-transparent dark:border-gray-700 rounded-lg p-6 text-left mb-6">
					<h3 class="font-semibold text-gray-900 dark:text-gray-100 mb-4">{data.booking.eventName}</h3>
					<div class="space-y-3 text-sm">
						<div class="flex items-start gap-3">
							<svg class="w-5 h-5 text-gray-400 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"></path>
							</svg>
							<div>
								<p class="text-gray-900 dark:text-gray-100 font-medium">New Time</p>
								<p class="text-gray-700 dark:text-gray-300">{selectedSlot ? formatTimeRange(selectedSlot.start, selectedSlot.end) : ''}</p>
								<p class="text-gray-500 dark:text-gray-400">{selectedDate ? formatSelectedDate(selectedDate) : ''}</p>
							</div>
						</div>
						{#if newMeetingUrl}
							<div class="flex items-start gap-3">
								<svg class="w-5 h-5 text-gray-400 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"></path>
								</svg>
								<a href={newMeetingUrl} target="_blank" rel="noopener noreferrer" class="hover:underline break-all" style="color: var(--brand-color)">{data.booking.inviteCalendar === 'outlook' ? 'Join Microsoft Teams Meeting' : 'Join Google Meet'}</a>
							</div>
						{/if}
					</div>
				</div>
			</div>
		</div>
		<Footer class="mt-6" />
	{:else}
		<!-- Reschedule Form - matching main booking page layout -->
		<div class="bg-white dark:bg-gray-900 border border-transparent dark:border-gray-800 rounded-2xl shadow-lg overflow-hidden flex flex-col lg:flex-row transition-all duration-300 ease-in-out w-full {selectedDate ? 'max-w-[920px]' : 'max-w-[680px]'}">
			<!-- Left Sidebar -->
			<div class="w-full lg:w-72 border-b lg:border-b-0 lg:border-r border-gray-200 dark:border-gray-800 flex flex-col flex-shrink-0">
				{#if data.booking.coverImage}
					<div class="p-5 lg:p-6 pb-4 flex justify-center">
						<img src={data.booking.coverImage} alt="" class="max-h-12 lg:max-h-16 w-auto object-contain" />
					</div>
					<div class="border-b border-gray-200 dark:border-gray-800 mx-5 lg:mx-6"></div>
				{/if}

				<div class="flex-1 p-5 lg:p-6">
					<div class="mb-6">
						{#if data.booking.profileImage}
							<img src={data.booking.profileImage} alt={data.booking.hostName} class="w-12 h-12 rounded-full object-cover mb-3" />
						{:else}
							<div class="w-12 h-12 rounded-full flex items-center justify-center text-white font-semibold text-lg mb-3" style="background-color: var(--brand-color)">
								{data.booking.hostName?.charAt(0) || 'H'}
							</div>
						{/if}
						<p class="text-sm font-medium text-gray-600 dark:text-gray-400 mb-1">{data.booking.hostName}</p>
						<h1 class="text-2xl font-bold text-gray-900 dark:text-gray-100">{data.booking.eventName}</h1>
					</div>

					<div class="space-y-4 text-sm text-gray-600 dark:text-gray-400">
						<div class="flex items-center gap-3">
							<svg class="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path>
							</svg>
							<span>{data.booking.duration} min</span>
						</div>
						<div class="flex items-center gap-3">
							<svg class="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"></path>
							</svg>
							<span>{data.booking.inviteCalendar === 'outlook' ? 'Microsoft Teams' : 'Google Meet'}</span>
						</div>
					</div>

					<!-- Current booking info -->
					<div class="mt-6 pt-6 border-t border-gray-200 dark:border-gray-800">
						<p class="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">Current booking</p>
						<div class="bg-red-50 dark:bg-red-950/50 border border-transparent dark:border-red-900/60 rounded-lg p-3 text-sm">
							<p class="font-medium text-red-900 dark:text-red-200">{formatOriginalDateTime(data.booking.startTime)}</p>
							<p class="text-red-700 dark:text-red-300">{data.booking.attendeeName}</p>
							<p class="text-red-600 dark:text-red-400 text-xs">{data.booking.attendeeEmail}</p>
						</div>
					</div>

					{#if selectedSlot}
						<div class="mt-4">
							<p class="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">New time</p>
							<div class="bg-green-50 dark:bg-green-950/50 border border-transparent dark:border-green-900/60 rounded-lg p-3 text-sm">
								<p class="font-medium text-green-900 dark:text-green-200">{formatTime(selectedSlot.start)} - {formatTime(selectedSlot.end)}</p>
								<p class="text-green-700 dark:text-green-300">{selectedDate ? formatSelectedDate(selectedDate) : ''}</p>
							</div>
						</div>
					{/if}
				</div>
			</div>

			<!-- Main Content -->
			<div class="flex-1 p-4 sm:p-6">
				{#if rescheduleError}
					<div class="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-200 rounded-lg p-4 mb-6 max-w-2xl">
						{rescheduleError}
					</div>
				{/if}

				<div class="flex flex-col md:flex-row md:items-stretch">
					<div class="w-full md:w-80">
						<h2 class="text-lg sm:text-xl font-semibold text-gray-900 dark:text-gray-100 mb-4 sm:mb-6">Select a New Date & Time</h2>

						<BookingCalendar
							{currentMonth}
							{selectedDate}
							{availableDates}
							{brandColor}
							brandLighter={colors.lighter}
							brandDark={colors.dark}
							loading={loadingAvailability}
							onDateSelect={handleDateSelect}
							onPrevMonth={prevMonth}
							onNextMonth={nextMonth}
						/>

						<!-- Timezone selector -->
						<div class="mt-6 relative">
							<p class="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2">Time zone</p>
							<button
								type="button"
								onclick={() => showTimezoneDropdown = !showTimezoneDropdown}
								class="min-h-[44px] flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 transition"
							>
								<svg class="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
								</svg>
								<span>{selectedTimezone} ({getCurrentTime(selectedTimezone, use12Hour)})</span>
								<svg class="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path>
								</svg>
							</button>
							{#if showTimezoneDropdown}
								<TimezoneSelector
									{selectedTimezone}
									onSelect={(tz) => selectedTimezone = tz}
									onClose={() => showTimezoneDropdown = false}
									{brandColor}
								/>
							{/if}
						</div>
					</div>

					{#if selectedDate}
						<div class="w-full md:w-56 md:ml-6 border-t md:border-t-0 md:border-l border-gray-200 dark:border-gray-800 pt-5 md:pt-0 md:pl-6 mt-5 md:mt-0 flex flex-col max-h-72 md:max-h-[400px]">
							<h3 class="text-sm font-medium text-gray-500 dark:text-gray-400 mb-4 flex-shrink-0">
								{formatSelectedDate(selectedDate).split(',')[0]}
							</h3>
							{#if loading}
								<div class="flex items-center justify-center py-8">
									<div class="animate-spin rounded-full h-8 w-8 border-2 border-t-transparent" style="border-color: var(--brand-color); border-top-color: transparent"></div>
								</div>
							{:else if availableSlots.length === 0}
								<p class="text-sm text-gray-500 dark:text-gray-400 py-4">No available times</p>
							{:else}
								<div class="grid grid-cols-2 md:grid-cols-1 gap-2 overflow-y-auto flex-1 pr-1 md:pr-2 pb-2 scrollbar-thin">
									{#each availableSlots as slot}
										{#if selectedSlot === slot}
											<button type="button" class="w-full min-h-[44px] py-2.5 px-3 border-2 border-gray-900 dark:border-gray-600 bg-gray-900 dark:bg-gray-700 text-white rounded-lg text-sm font-semibold">
												{formatTime(slot.start)}
											</button>
										{:else}
											<button
												type="button"
												onclick={() => selectSlot(slot)}
												class="w-full min-h-[44px] py-2.5 px-3 border-2 rounded-lg text-sm font-semibold transition brand-outline-btn"
											>
												{formatTime(slot.start)}
											</button>
										{/if}
									{/each}
								</div>
							{/if}
						</div>
					{/if}
				</div>

				<!-- Reschedule button -->
				{#if selectedSlot}
					<div class="sticky bottom-0 z-10 bg-white/95 dark:bg-gray-900/95 backdrop-blur pt-4 pb-2 -mx-4 px-4 sm:static sm:bg-transparent sm:dark:bg-transparent sm:backdrop-blur-none sm:mx-0 sm:px-0 sm:pt-6 sm:pb-0 mt-6 border-t border-gray-200 dark:border-gray-800">
						<button
							onclick={handleReschedule}
							disabled={rescheduleStatus === 'submitting'}
							class="w-full min-h-[48px] py-3 px-6 text-white rounded-full font-semibold transition disabled:opacity-50 shadow-md sm:shadow-none"
							style="background-color: var(--brand-color)"
						>
							{rescheduleStatus === 'submitting' ? 'Rescheduling...' : 'Confirm Reschedule'}
						</button>
					</div>
				{/if}

				<!-- Cancel link -->
				<div class="mt-4 text-center">
					<a
						href="/cancel/{data.booking.id}"
						class="text-sm text-gray-500 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition"
					>
						Or cancel this meeting instead
					</a>
				</div>
			</div>
		</div>
		<Footer class="mt-6" />
	{/if}
</div>
