/**
 * Reminder scheduling and the reminder gate.
 *
 * The cron endpoint runs every few minutes, but a reminder only becomes due
 * at a known time. The gate is one small R2 object that lets the cron skip
 * the database (and let a scale-to-zero Postgres compute sleep) until either
 * that time arrives or something may have queued a new reminder:
 *
 *   { "dirty": true,  "nonce": "<uuid>", "at": "<iso>" }
 *   { "dirty": false, "nextDue": "<iso>" | null, "checkedAt": "<iso>" }
 *
 * - Writers mark the gate dirty, with an unconditional put, before any
 *   database write that can make a reminder sendable.
 * - The cron reads the gate and its ETag. When it is clean and nothing is
 *   due, it stops. Otherwise it processes due reminders and writes the next
 *   due time back, but only if the ETag still matches. A writer that marked
 *   the gate dirty in between makes that put fail, so the next run checks
 *   again.
 * - Every dirty mark carries a fresh nonce: R2 ETags hash the content, so two
 *   identical marks would share an ETag and the second could go unnoticed.
 * - Cancelling reminders never touches the gate. A stale nextDue only costs
 *   one wasted check, after which the cron stores the real value.
 * - A clean gate older than MAX_CLEAN_AGE_MS forces a check, bounding the
 *   damage of a writer whose dirty mark failed.
 *
 * This module has no runtime imports so it can be unit tested with plain Node.
 */

import type { Database } from './db';

export const REMINDER_GATE_KEY = 'reminders/gate.json';
export const MAX_CLEAN_AGE_MS = 24 * 60 * 60 * 1000;

export const REMINDER_OFFSETS_MS = {
	reminder_24h: 24 * 60 * 60 * 1000,
	reminder_1h: 60 * 60 * 1000
} as const;

export type ReminderType = keyof typeof REMINDER_OFFSETS_MS;

/** The subset of R2Bucket the gate uses. */
export interface GateBucket {
	get(key: string): Promise<{ etag: string; text(): Promise<string> } | null>;
	put(
		key: string,
		value: string,
		options?: { onlyIf?: { etagMatches: string }; httpMetadata?: { contentType: string } }
	): Promise<{ etag: string } | null>;
}

type GateState =
	| { dirty: true; nonce: string; at: string }
	| { dirty: false; nextDue: string | null; checkedAt: string };

export type GateDecision =
	| { query: false; reason: 'clean'; nextDue: string | null }
	| {
			query: true;
			reason: 'no_gate' | 'missing' | 'unreadable' | 'invalid' | 'dirty' | 'due' | 'stale';
			/** ETag to pass to recordReminderGateClean; null means do not mark it clean on this run. */
			etag: string | null;
	  };

const JSON_METADATA = { contentType: 'application/json' };

function logGateError(event: string, err: unknown): void {
	console.error(JSON.stringify({ event, message: err instanceof Error ? err.message : String(err) }));
}

function dirtyBody(now: Date): string {
	return JSON.stringify({ dirty: true, nonce: crypto.randomUUID(), at: now.toISOString() });
}

function parseGate(text: string): GateState | null {
	try {
		const state = JSON.parse(text);
		if (state?.dirty === true) return state;
		if (state?.dirty === false && (state.nextDue === null || typeof state.nextDue === 'string')) return state;
	} catch {
		// fall through
	}
	return null;
}

/**
 * Mark the gate dirty. Await this before the database write it protects.
 * Failures are logged, not thrown: the stale-gate check catches up later.
 */
export async function markRemindersDirty(bucket: GateBucket | undefined, now: Date = new Date()): Promise<void> {
	if (!bucket) return;
	try {
		await bucket.put(REMINDER_GATE_KEY, dirtyBody(now), { httpMetadata: JSON_METADATA });
	} catch (err) {
		logGateError('reminder_gate_mark_dirty_failed', err);
	}
}

/** Decide whether the cron must query the database on this run. */
export async function checkReminderGate(bucket: GateBucket | undefined, now: Date = new Date()): Promise<GateDecision> {
	if (!bucket) return { query: true, reason: 'no_gate', etag: null };

	try {
		const object = await bucket.get(REMINDER_GATE_KEY);
		if (!object) {
			// Create the gate as dirty. A writer may have marked it between our get and
			// this put, so do not trust it enough to mark it clean until the next run.
			await bucket.put(REMINDER_GATE_KEY, dirtyBody(now), { httpMetadata: JSON_METADATA });
			return { query: true, reason: 'missing', etag: null };
		}

		const state = parseGate(await object.text());
		if (!state) return { query: true, reason: 'invalid', etag: object.etag };
		if (state.dirty) return { query: true, reason: 'dirty', etag: object.etag };

		const checkedAt = Date.parse(state.checkedAt);
		if (!Number.isFinite(checkedAt) || now.getTime() - checkedAt >= MAX_CLEAN_AGE_MS) {
			return { query: true, reason: 'stale', etag: object.etag };
		}
		if (state.nextDue !== null) {
			const nextDue = Date.parse(state.nextDue);
			if (!Number.isFinite(nextDue) || now.getTime() >= nextDue) {
				return { query: true, reason: 'due', etag: object.etag };
			}
		}
		return { query: false, reason: 'clean', nextDue: state.nextDue };
	} catch (err) {
		logGateError('reminder_gate_read_failed', err);
		return { query: true, reason: 'unreadable', etag: null };
	}
}

/**
 * Store the next due time, only if the gate is unchanged since checkReminderGate read it.
 * Returns 'conflict' when a writer marked it dirty in between.
 */
export async function recordReminderGateClean(
	bucket: GateBucket | undefined,
	etag: string | null,
	nextDue: string | null,
	now: Date = new Date()
): Promise<'written' | 'conflict' | 'skipped' | 'error'> {
	if (!bucket || !etag) return 'skipped';
	try {
		const body = JSON.stringify({ dirty: false, nextDue, checkedAt: now.toISOString() });
		const written = await bucket.put(REMINDER_GATE_KEY, body, {
			onlyIf: { etagMatches: etag },
			httpMetadata: JSON_METADATA
		});
		return written ? 'written' : 'conflict';
	} catch (err) {
		logGateError('reminder_gate_write_failed', err);
		return 'error';
	}
}

/** Reminders to queue for a meeting: enabled types whose send time is still ahead. */
export function plannedReminders(
	start: Date,
	isEnabled: (type: ReminderType) => boolean,
	now: Date = new Date()
): Array<{ type: ReminderType; scheduledFor: Date }> {
	return (Object.keys(REMINDER_OFFSETS_MS) as ReminderType[])
		.filter((type) => isEnabled(type))
		.map((type) => ({ type, scheduledFor: new Date(start.getTime() - REMINDER_OFFSETS_MS[type]) }))
		.filter(({ scheduledFor }) => scheduledFor > now);
}

/**
 * Queue reminder emails for a booking, marking the gate dirty first.
 * Returns how many were queued.
 */
export async function queueReminders(
	db: Database,
	bucket: GateBucket | undefined,
	bookingId: string,
	start: Date,
	isEnabled: (type: ReminderType) => boolean,
	now: Date = new Date()
): Promise<number> {
	const planned = plannedReminders(start, isEnabled, now);
	if (planned.length === 0) return 0;

	await markRemindersDirty(bucket, now);
	for (const { type, scheduledFor } of planned) {
		await db.execute(`INSERT INTO scheduled_emails (booking_id, template_type, scheduled_for) VALUES (?, ?, ?)`, [
			bookingId,
			type,
			scheduledFor.toISOString()
		]);
	}
	return planned.length;
}

/** Cancel a booking's pending reminders. Cancelling never needs to touch the gate. */
export async function cancelPendingReminders(db: Database, bookingId: string): Promise<void> {
	await db.execute(`UPDATE scheduled_emails SET status = 'cancelled' WHERE booking_id = ? AND status = 'pending'`, [
		bookingId
	]);
}

/**
 * Earliest pending reminder on a confirmed booking, or null. Reminders on other
 * bookings cannot be sent and are skipped; a booking only becomes confirmed
 * again through a write that queues fresh reminders and marks the gate dirty.
 * Due reminders left pending (more than one batch, or a failed update) make
 * this time past, so the next run queries again.
 */
export async function findNextReminderDue(db: Database): Promise<string | null> {
	const row = await db.queryOne<{ next_due: string | null }>(
		`SELECT MIN(se.scheduled_for) AS next_due
		FROM scheduled_emails se
		JOIN bookings b ON se.booking_id = b.id
		WHERE se.status = 'pending' AND b.status = 'confirmed'`
	);
	if (!row?.next_due) return null;
	const parsed = new Date(row.next_due);
	return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}
