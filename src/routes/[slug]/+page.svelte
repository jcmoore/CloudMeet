<script lang="ts">
	import { browser } from '$app/environment';
	import type { PageData } from './$types';
	import TimezoneSelector from '$lib/components/TimezoneSelector.svelte';
	import Footer from '$lib/components/Footer.svelte';
	import ThemeToggle from '$lib/components/ThemeToggle.svelte';
	import { createBrandColors } from '$lib/utils/colorUtils';
	import { detectTimezone, getTimezoneLabel, getTimezoneWithTime, TIMEZONE_LABELS } from '$lib/constants/timezones';
	import { formatDateLocal, formatSelectedDate, createFormatters } from '$lib/utils/dateFormatters';
	import { BookingCalendar, TimeSlotList, BookingForm, BookingSuccess, EventSidebar, TurnstileWidget } from '$lib/components/booking';

	let { data }: { data: PageData } = $props();

	// Sanitize event description to prevent XSS (only in browser, SSR uses escaped version)
	let sanitizedDescription = $state('');
	$effect(() => {
		if (data.eventType?.description) {
			if (browser) {
				import('isomorphic-dompurify').then(({ default: DOMPurify }) => {
					sanitizedDescription = DOMPurify.sanitize(data.eventType!.description!, {
						ALLOWED_TAGS: ['b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'p', 'br', 'div'],
						ALLOWED_ATTR: []
					});
				});
			} else {
				// During SSR, escape basic HTML entities as a fallback
				sanitizedDescription = data.eventType.description
					.replace(/&/g, '&amp;')
					.replace(/</g, '&lt;')
					.replace(/>/g, '&gt;');
			}
		} else {
			sanitizedDescription = '';
		}
	});

	// Brand colors
	const brandColor = data.user?.brandColor || '#3b82f6';
	const colors = createBrandColors(brandColor);

	let selectedDate = $state<string | null>(null);
	let selectedSlot = $state<{ start: string; end: string } | null>(null);
	let availableSlots = $state<Array<{ start: string; end: string }>>([]);
	let loading = $state(false);
	let showForm = $state(false);
	let bookingForm = $state({
		name: '',
		email: '',
		notes: ''
	});
	let bookingStatus = $state<'idle' | 'submitting' | 'success' | 'error'>('idle');
	let bookingError = $state('');
	let turnstileToken = $state('');
	let turnstileResetTrigger = $state(0);
	let isDesktop = $state(true);
	let meetingUrl = $state<string | null>(null);
	let meetingType = $state<'google_meet' | 'teams'>('google_meet');

	$effect(() => {
		if (!browser) return;
		const mq = window.matchMedia('(min-width: 768px)');
		isDesktop = mq.matches;
		const onChange = (e: MediaQueryListEvent) => {
			isDesktop = e.matches;
		};
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	});

	// Track which dates have available slots
	let availableDates = $state<Set<string>>(new Set());
	let loadingAvailability = $state(false);

	// Mobile step tracking
	let mobileStep = $state<'calendar' | 'times' | 'form'>('calendar');

	// Timezone state
	let selectedTimezone = $state(detectTimezone());
	let showTimezoneDropdown = $state(false);

	// Calendar state
	let currentMonth = $state(new Date());

	// Date/time formatters
	const use12Hour = data.user?.timeFormat !== '24h';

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

	function formatShortDate(dateStr: string) {
		const date = new Date(dateStr + 'T12:00:00');
		return new Intl.DateTimeFormat('en-US', {
			weekday: 'short',
			month: 'short',
			day: 'numeric'
		}).format(date);
	}

	function formatMonthYear(date: Date) {
		return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(date);
	}

	// Calendar days computation
	const calendarDays = $derived(() => {
		const year = currentMonth.getFullYear();
		const month = currentMonth.getMonth();
		const firstDay = new Date(year, month, 1);
		const lastDay = new Date(year, month + 1, 0);
		const startPadding = (firstDay.getDay() + 6) % 7;
		const days: Array<{ date: Date; isCurrentMonth: boolean; isAvailable: boolean; dateStr: string }> = [];

		for (let i = 0; i < startPadding; i++) {
			const date = new Date(year, month, i - startPadding + 1);
			days.push({
				date,
				isCurrentMonth: false,
				isAvailable: false,
				dateStr: formatDateLocal(date)
			});
		}

		const today = new Date();
		today.setHours(0, 0, 0, 0);
		for (let i = 1; i <= lastDay.getDate(); i++) {
			const date = new Date(year, month, i);
			const dateStr = formatDateLocal(date);
			const isAvailable = date >= today && date <= new Date(today.getTime() + 60 * 24 * 60 * 60 * 1000);
			days.push({
				date,
				isCurrentMonth: true,
				isAvailable,
				dateStr
			});
		}

		const remaining = 42 - days.length;
		for (let i = 1; i <= remaining; i++) {
			const date = new Date(year, month + 1, i);
			days.push({
				date,
				isCurrentMonth: false,
				isAvailable: false,
				dateStr: formatDateLocal(date)
			});
		}

		return days;
	});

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

			const response = await fetch(`/api/availability/month?event=${data.slug}&month=${monthStr}`);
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
		showForm = false;
		loading = true;
		mobileStep = 'times';

		try {
			const response = await fetch(`/api/availability?event=${data.slug}&date=${dateStr}`);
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

	// Reload the offered slots without touching the current selection
	async function refreshAvailability() {
		fetchMonthAvailability();
		if (!selectedDate) return;
		try {
			const response = await fetch(`/api/availability?event=${data.slug}&date=${selectedDate}&_=${Date.now()}`);
			if (!response.ok) return;
			const result = await response.json() as { slots?: Array<{ start: string; end: string }> };
			availableSlots = result.slots || [];
		} catch (error) {
			console.error('Error refreshing availability:', error);
		}
	}

	function selectSlot(slot: { start: string; end: string }) {
		selectedSlot = slot;
	}

	function confirmSlot() {
		showForm = true;
		mobileStep = 'form';
	}

	function goBackMobile() {
		if (mobileStep === 'form') {
			mobileStep = 'times';
			showForm = false;
		} else if (mobileStep === 'times') {
			mobileStep = 'calendar';
			selectedDate = null;
			selectedSlot = null;
			availableSlots = [];
		}
	}

	async function handleSubmit(e: Event) {
		e.preventDefault();
		const formEl = e.currentTarget as HTMLFormElement | null;
		const formToken = formEl ? new FormData(formEl).get('cf-turnstile-response') : null;
		const effectiveToken = turnstileToken || (typeof formToken === 'string' ? formToken : '');

		if (data.turnstileSiteKey && !effectiveToken) {
			bookingError = 'Please complete the human verification check and try again.';
			bookingStatus = 'error';
			return;
		}

		bookingStatus = 'submitting';
		bookingError = '';

		try {
			const response = await fetch('/api/bookings', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					eventSlug: data.slug,
					startTime: selectedSlot?.start,
					attendeeName: bookingForm.name,
					attendeeEmail: bookingForm.email,
					notes: bookingForm.notes,
					timezone: selectedTimezone,
					turnstileToken: effectiveToken || undefined
				})
			});

			if (!response.ok) {
				const errData = await response.json() as { message?: string };
				if (response.status === 409) {
					// The slot was taken in the meantime: refresh what is offered
					refreshAvailability();
				}
				throw new Error(errData.message || 'Failed to create booking');
			}

			const result = await response.json() as { meetingUrl?: string; meetingType?: 'google_meet' | 'teams' };
			meetingUrl = result.meetingUrl || null;
			meetingType = result.meetingType || 'google_meet';
			bookingStatus = 'success';
		} catch (error: any) {
			console.error('Booking error:', error);
			bookingError = error.message || 'Failed to create booking';
			bookingStatus = 'error';
		} finally {
			if (data.turnstileSiteKey && bookingStatus !== 'success') {
				turnstileToken = '';
				turnstileResetTrigger += 1;
			}
		}
	}

	const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
</script>

<svelte:head>
	<title>{data.eventType?.name || 'Book a Meeting'}</title>
	<!-- Dynamic favicon based on brand color -->
	<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,{encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><defs><linearGradient id='grad' x1='0%' y1='0%' x2='100%' y2='100%'><stop offset='0%' style='stop-color:${brandColor};stop-opacity:1'/><stop offset='100%' style='stop-color:${colors.darkHex};stop-opacity:1'/></linearGradient></defs><circle cx='16' cy='16' r='15' fill='url(%23grad)'/><rect x='7' y='9' width='18' height='15' rx='2' fill='white' opacity='0.95'/><rect x='7' y='9' width='18' height='5' rx='2' fill='white'/><rect x='7' y='12' width='18' height='2' fill='${brandColor}'/><rect x='10' y='6' width='2.5' height='5' rx='1' fill='white'/><rect x='19.5' y='6' width='2.5' height='5' rx='1' fill='white'/><circle cx='16' cy='18' r='4' fill='none' stroke='${colors.darkHex}' stroke-width='1.5'/><line x1='16' y1='18' x2='16' y2='16' stroke='${colors.darkHex}' stroke-width='1.5' stroke-linecap='round'/><line x1='16' y1='18' x2='18' y2='18' stroke='${colors.darkHex}' stroke-width='1.5' stroke-linecap='round'/></svg>`)}" />
</svelte:head>

<div
	class="min-h-screen bg-white dark:bg-gray-950 md:bg-gray-100 md:dark:bg-gray-950 flex flex-col items-center md:justify-center md:p-4 relative transition-colors"
	style="--brand-color: {brandColor}; --brand-light: {colors.light}; --brand-lighter: {colors.lighter}; --brand-dark: {colors.dark}; --brand-rgb: {colors.rgb.r}, {colors.rgb.g}, {colors.rgb.b};"
>
	<div class="hidden md:block fixed top-4 right-4 z-30">
		<ThemeToggle />
	</div>

	{#if bookingStatus === 'success'}
		<!-- Success Screen -->
		<BookingSuccess
			eventName={data.eventType?.name || 'Meeting'}
			{selectedDate}
			{selectedSlot}
			{meetingUrl}
			{meetingType}
			{brandColor}
			{formatTimeRange}
			{formatSelectedDate}
		/>
		<Footer class="mt-6" />
	{:else}
		<!-- MOBILE LAYOUT (< 768px) - Full page -->
		<div class="md:hidden min-h-screen w-full bg-white dark:bg-gray-950">
			<!-- Mobile top bar with Back button and ThemeToggle -->
			<div class="flex items-center justify-between px-4 pt-3 pb-1">
				{#if mobileStep !== 'calendar'}
					<button onclick={goBackMobile} class="flex items-center gap-2 min-h-[44px] pr-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100" aria-label="Go back">
						<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path>
						</svg>
						<span class="text-sm font-medium">Back</span>
					</button>
				{:else}
					<div></div>
				{/if}
				<ThemeToggle />
			</div>

			<!-- Cover Image with divider below -->
			{#if data.eventType?.cover_image}
				<div class="px-4 pt-2 flex justify-center">
					<img src={data.eventType.cover_image} alt="" class="max-h-12 w-auto object-contain" />
				</div>
				<div class="border-b border-gray-200 dark:border-gray-800 mx-4 mt-3"></div>
			{/if}

			<!-- Profile Image centered with name below -->
			{#if mobileStep === 'calendar'}
				<div class="flex flex-col items-center pt-3 pb-3 px-4">
					{#if data.user?.profileImage}
						<img src={data.user.profileImage} alt={data.user.name} class="w-16 h-16 rounded-full object-cover border-2 border-white dark:border-gray-900 shadow-md" />
					{:else}
						<div class="w-16 h-16 rounded-full flex items-center justify-center text-white font-semibold text-2xl border-2 border-white dark:border-gray-900 shadow-md" style="background-color: var(--brand-color)">
							{data.user?.name?.charAt(0) || 'M'}
						</div>
					{/if}
					<p class="mt-2 text-sm font-semibold text-gray-600 dark:text-gray-400">{data.user?.name || 'Host'}</p>
				</div>

				<!-- Meeting Title -->
				<div class="px-4 pb-3">
					<h1 class="text-xl font-bold text-gray-900 dark:text-gray-100 text-center">{data.eventType?.name || 'Meeting'}</h1>
				</div>

				<!-- Meeting Details List -->
				<div class="px-6 pb-5">
					<ul class="space-y-3 text-sm text-gray-600 dark:text-gray-400">
						<li class="flex items-center gap-3">
							<svg class="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path>
							</svg>
							<span>{data.eventType?.duration} min</span>
						</li>
						<li class="flex items-center gap-3">
							<svg class="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"></path>
							</svg>
							<span>{data.eventType?.invite_calendar === 'outlook' ? 'Microsoft Teams' : 'Google Meet'}</span>
						</li>
						<li class="flex items-center gap-3">
							<svg class="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
							</svg>
							<button
								type="button"
								onclick={() => showTimezoneDropdown = !showTimezoneDropdown}
								class="flex items-center gap-1 hover:text-gray-900 dark:hover:text-gray-100 transition"
							>
								<span>{getTimezoneWithTime(selectedTimezone, use12Hour)}</span>
								<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path>
								</svg>
							</button>
						</li>
					</ul>
					{#if showTimezoneDropdown}
						<div class="mt-2">
							<TimezoneSelector
								{selectedTimezone}
								onSelect={(tz) => selectedTimezone = tz}
								onClose={() => showTimezoneDropdown = false}
								{brandColor}
							/>
						</div>
					{/if}
				</div>

				<!-- Description -->
				{#if data.eventType?.description}
					<div class="px-6 pb-5 text-sm text-gray-600 dark:text-gray-300 prose prose-sm dark:prose-invert max-w-none">
						{@html sanitizedDescription}
					</div>
				{/if}

				<!-- Breakline / Divider -->
				<div class="border-b border-gray-200 dark:border-gray-800 mx-6 mb-6"></div>

				<!-- Calendar with arrows around month name -->
				<div class="px-4 pb-8 max-w-sm mx-auto">
					<h2 class="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4 text-center">Select a Date & Time</h2>

					<!-- Month navigation with arrows on sides -->
					<div class="flex items-center justify-between mb-4">
						<button onclick={prevMonth} class="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full transition" aria-label="Previous month">
							<svg class="w-5 h-5 text-gray-600 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path>
							</svg>
						</button>
						<div class="flex items-center gap-2">
							<h3 class="text-base font-semibold text-gray-900 dark:text-gray-100">{formatMonthYear(currentMonth)}</h3>
							{#if loadingAvailability}
								<span class="inline-block w-3.5 h-3.5 rounded-full border-2 border-t-transparent animate-spin" style="border-color: var(--brand-color); border-top-color: transparent;" aria-label="Loading availability"></span>
							{/if}
						</div>
						<button onclick={nextMonth} class="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full transition" aria-label="Next month">
							<svg class="w-5 h-5 text-gray-600 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>
							</svg>
						</button>
					</div>

					<!-- Weekday headers -->
					<div class="grid grid-cols-7 gap-1 mb-2">
						{#each weekDays as day}
							<div class="text-center text-xs font-medium text-gray-500 dark:text-gray-400 py-2">{day}</div>
						{/each}
					</div>

					<!-- Calendar grid -->
					<div class="grid grid-cols-7 gap-1">
						{#each calendarDays() as day}
							{@const hasSlots = availableDates.has(day.dateStr)}
							{@const isClickable = day.isAvailable && hasSlots}
							{@const isSelected = selectedDate === day.dateStr}
							<button
								type="button"
								onclick={() => isClickable && handleDateSelect(day.dateStr)}
								disabled={!isClickable}
								class="aspect-square min-h-[44px] w-full flex items-center justify-center text-sm rounded-full transition
									{!day.isCurrentMonth ? 'text-gray-300 dark:text-gray-700' : ''}
									{isClickable && !isSelected ? 'font-semibold brand-available-day' : ''}
									{day.isAvailable && !hasSlots && day.isCurrentMonth ? 'text-gray-400 dark:text-gray-600' : ''}
									{!day.isAvailable && day.isCurrentMonth ? 'text-gray-300 dark:text-gray-700' : ''}
									{isSelected ? 'text-white font-semibold' : ''}"
								style={isSelected ? 'background-color: var(--brand-color)' : ''}
							>
								{day.date.getDate()}
							</button>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Mobile Time Slots -->
			{#if mobileStep === 'times'}
				<div class="px-4 pb-24 max-w-md mx-auto">
					<h2 class="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2 text-center">Select a Time</h2>
					<p class="text-sm text-gray-500 dark:text-gray-400 text-center mb-6">{selectedDate ? formatSelectedDate(selectedDate) : ''}</p>
					{#if loading}
						<div class="flex items-center justify-center py-8">
							<div class="animate-spin rounded-full h-8 w-8 border-2 border-t-transparent" style="border-color: var(--brand-color); border-top-color: transparent;"></div>
						</div>
					{:else if availableSlots.length === 0}
						<p class="text-sm text-gray-500 dark:text-gray-400 py-4 text-center">No available times for this date</p>
					{:else}
						<div class="grid grid-cols-2 gap-3">
							{#each availableSlots as slot}
								{@const isSelected = selectedSlot === slot}
								<button
									type="button"
									onclick={() => selectSlot(slot)}
									class="min-h-[44px] py-3 px-4 border-2 rounded-lg text-sm font-semibold transition
										{isSelected ? 'border-gray-900 dark:border-gray-600 bg-gray-900 dark:bg-gray-700 text-white' : 'brand-outline-btn'}"
								>
									{formatTime(slot.start)}
								</button>
							{/each}
						</div>
						{#if selectedSlot}
							<div class="sticky bottom-0 left-0 right-0 mt-6 pt-3 pb-4 bg-white/95 dark:bg-gray-950/95 backdrop-blur border-t border-gray-200 dark:border-gray-800 -mx-4 px-4">
								<button
									type="button"
									onclick={confirmSlot}
									class="w-full min-h-[48px] py-3 px-6 text-white rounded-full font-semibold transition shadow-md"
									style="background-color: var(--brand-color)"
								>
									Next
								</button>
							</div>
						{/if}
					{/if}
				</div>
			{/if}

			<!-- Mobile Booking Form -->
			{#if mobileStep === 'form'}
				<div class="px-6 pb-8">
					{#if bookingError}
						<div class="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-200 rounded-lg p-3 mb-4 text-sm">
							{bookingError}
						</div>
					{/if}
					<h2 class="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2 text-center">Enter Details</h2>
					<p class="text-sm text-gray-500 dark:text-gray-400 text-center mb-6">
						{selectedDate ? formatShortDate(selectedDate) : ''}{selectedSlot ? ` at ${formatTime(selectedSlot.start)}` : ''}
					</p>
					<form onsubmit={handleSubmit} class="space-y-4">
						<div>
							<label for="mobile-name" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Name *</label>
							<input
								type="text"
								id="mobile-name"
								bind:value={bookingForm.name}
								required
								class="w-full px-4 py-3 border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-2 focus:border-transparent outline-none text-sm"
								style="--tw-ring-color: var(--brand-color)"
							/>
						</div>
						<div>
							<label for="mobile-email" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Email *</label>
							<input
								type="email"
								id="mobile-email"
								bind:value={bookingForm.email}
								required
								class="w-full px-4 py-3 border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-2 focus:border-transparent outline-none text-sm"
								style="--tw-ring-color: var(--brand-color)"
							/>
						</div>
						<div>
							<label for="mobile-notes" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
								Additional notes
							</label>
							<textarea
								id="mobile-notes"
								bind:value={bookingForm.notes}
								rows="4"
								class="w-full px-4 py-3 border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-2 focus:border-transparent outline-none resize-none text-sm"
								style="--tw-ring-color: var(--brand-color)"
							></textarea>
						</div>
						{#if data.turnstileSiteKey && !isDesktop}
							<TurnstileWidget
								siteKey={data.turnstileSiteKey}
								action="booking"
								resetTrigger={turnstileResetTrigger}
								onToken={(token) => { turnstileToken = token; }}
								onError={(message) => { bookingError = message; }}
							/>
						{/if}
						<button
							type="submit"
							disabled={bookingStatus === 'submitting'}
							class="w-full text-white py-3 px-6 rounded-full font-semibold transition disabled:opacity-50"
							style="background-color: var(--brand-color)"
						>
							{bookingStatus === 'submitting' ? 'Scheduling...' : 'Schedule Event'}
						</button>
					</form>
				</div>
			{/if}

			<!-- Mobile Footer -->
			<Footer class="px-6 pb-8" />
		</div>

		<!-- DESKTOP / TABLET LAYOUT (>= 768px) -->
		<div class="hidden md:flex md:flex-col lg:flex-row bg-white dark:bg-gray-900 border border-transparent dark:border-gray-800 rounded-2xl shadow-lg overflow-hidden transition-all duration-300 ease-in-out w-full {showForm ? 'max-w-[700px]' : selectedDate ? 'max-w-[920px]' : 'max-w-[680px]'}">
			<!-- Left Sidebar -->
			<EventSidebar
				user={data.user}
				eventType={data.eventType}
				{selectedDate}
				{selectedSlot}
				{brandColor}
				{formatTime}
			/>

			<!-- Main Content -->
			<div class="flex-1 p-6">
				{#if bookingError}
					<div class="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-200 rounded-lg p-4 mb-6 max-w-2xl">
						{bookingError}
					</div>
				{/if}

				{#if showForm}
					<BookingForm
						bind:bookingForm
						{bookingStatus}
						{bookingError}
						{brandColor}
						brandDark={colors.dark}
						turnstileSiteKey={data.turnstileSiteKey}
						renderTurnstile={isDesktop}
						{turnstileResetTrigger}
						onTurnstileToken={(token) => { turnstileToken = token; }}
						onTurnstileError={(message) => { bookingError = message; }}
						onSubmit={handleSubmit}
					/>
				{:else}
					<div class="flex flex-col md:flex-row md:items-stretch">
						<div class="w-full md:w-80">
							<h2 class="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-6">Select a Date & Time</h2>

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

							<div class="mt-6 relative">
								<p class="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2">Time zone</p>
								<button
									type="button"
									onclick={() => showTimezoneDropdown = !showTimezoneDropdown}
									class="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 transition"
								>
									<svg class="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
										<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
									</svg>
									<span>{getTimezoneWithTime(selectedTimezone, use12Hour)}</span>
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
							<TimeSlotList
								{selectedDate}
								{availableSlots}
								{selectedSlot}
								{loading}
								{brandColor}
								{formatTime}
								onSelectSlot={selectSlot}
								onConfirm={confirmSlot}
							/>
						{/if}
					</div>
				{/if}
			</div>
		</div>

		<Footer class="mt-6" />
	{/if}
</div>
