<script lang="ts">
	import { formatDateLocal } from '$lib/utils/dateFormatters';

	interface Props {
		currentMonth: Date;
		selectedDate: string | null;
		availableDates: Set<string>;
		brandColor: string;
		brandLighter: string;
		brandDark: string;
		loading?: boolean;
		onDateSelect: (dateStr: string) => void;
		onPrevMonth: () => void;
		onNextMonth: () => void;
	}

	let {
		currentMonth,
		selectedDate,
		availableDates,
		brandColor,
		brandLighter,
		brandDark,
		loading = false,
		onDateSelect,
		onPrevMonth,
		onNextMonth
	}: Props = $props();

	const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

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

	function formatMonthYear(date: Date) {
		return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(date);
	}
</script>

<div>
	<div class="flex items-center justify-between mb-4">
		<div class="flex items-center gap-2">
			<h3 class="text-lg font-medium text-gray-900 dark:text-gray-100">{formatMonthYear(currentMonth)}</h3>
			{#if loading}
				<div
					class="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin"
					style="border-color: {brandColor}; border-top-color: transparent"
					aria-label="Loading availability"
				></div>
			{/if}
		</div>
		<div class="flex gap-2">
			<button onclick={onPrevMonth} class="min-w-[40px] min-h-[40px] flex items-center justify-center p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full transition" aria-label="Previous month">
				<svg class="w-5 h-5 text-gray-600 dark:text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path>
				</svg>
			</button>
			<button onclick={onNextMonth} class="min-w-[40px] min-h-[40px] flex items-center justify-center p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full transition" aria-label="Next month">
				<svg class="w-5 h-5 text-gray-600 dark:text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>
				</svg>
			</button>
		</div>
	</div>

	<div class="grid grid-cols-7 gap-1 mb-2">
		{#each weekDays as day}
			<div class="text-center text-xs font-medium text-gray-500 dark:text-gray-400 py-2">{day}</div>
		{/each}
	</div>

	<div class="grid grid-cols-7 gap-1">
		{#each calendarDays() as day}
			{@const hasSlots = availableDates.has(day.dateStr)}
			{@const isClickable = day.isAvailable && hasSlots}
			{@const isSelected = selectedDate === day.dateStr}
			<button
				type="button"
				onclick={() => isClickable && onDateSelect(day.dateStr)}
				disabled={!isClickable}
				aria-label={day.date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
				class="aspect-square min-h-[40px] sm:min-h-[44px] w-full flex items-center justify-center text-sm rounded-full transition relative
					{!day.isCurrentMonth ? 'text-gray-300 dark:text-gray-700' : ''}
					{isClickable && !isSelected ? 'font-semibold cursor-pointer brand-available-day' : ''}
					{day.isAvailable && !hasSlots && day.isCurrentMonth ? 'text-gray-400 dark:text-gray-500' : ''}
					{!day.isAvailable && day.isCurrentMonth ? 'text-gray-300 dark:text-gray-600 cursor-not-allowed' : ''}
					{isSelected ? 'text-white' : ''}"
				style="{isClickable && !isSelected ? `--cal-brand-color: ${brandColor}; --cal-brand-lighter: ${brandLighter}; --cal-brand-dark: ${brandDark}` : ''}{isSelected ? `background-color: ${brandColor}` : ''}"
			>
				{day.date.getDate()}
			</button>
		{/each}
	</div>
</div>
