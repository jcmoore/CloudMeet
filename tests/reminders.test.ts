import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
	MAX_CLEAN_AGE_MS,
	REMINDER_GATE_KEY,
	cancelPendingReminders,
	checkReminderGate,
	findNextReminderDue,
	markRemindersDirty,
	plannedReminders,
	queueReminders,
	recordReminderGateClean,
	type GateBucket
} from '../src/lib/server/reminders.ts';

/** In-memory R2 stand-in: like R2, single-part ETags are the MD5 of the content. */
class FakeBucket implements GateBucket {
	objects = new Map<string, string>();
	failReads = false;
	failWrites = false;

	etagOf(key: string): string | null {
		const body = this.objects.get(key);
		return body === undefined ? null : createHash('md5').update(body).digest('hex');
	}

	state(): any {
		const body = this.objects.get(REMINDER_GATE_KEY);
		return body === undefined ? undefined : JSON.parse(body);
	}

	async get(key: string) {
		if (this.failReads) throw new Error('read failed');
		const body = this.objects.get(key);
		if (body === undefined) return null;
		return { etag: this.etagOf(key)!, text: async () => body };
	}

	async put(key: string, value: string, options?: { onlyIf?: { etagMatches: string } }) {
		if (this.failWrites) throw new Error('write failed');
		if (options?.onlyIf && this.etagOf(key) !== options.onlyIf.etagMatches) return null;
		this.objects.set(key, value);
		return { etag: this.etagOf(key)! };
	}
}

/** Records SQL and answers MIN(scheduled_for) queries with a fixed value. */
function fakeDb(nextDue: string | null = null, onExecute?: () => void) {
	const statements: Array<{ sql: string; params: unknown[] }> = [];
	const db = {
		dialect: 'd1' as const,
		async query() {
			return [];
		},
		async queryOne(sql: string) {
			statements.push({ sql, params: [] });
			return { next_due: nextDue } as any;
		},
		async execute(sql: string, params: unknown[] = []) {
			onExecute?.();
			statements.push({ sql, params });
			return {};
		},
		async transaction() {
			return [];
		}
	};
	return { db, statements };
}

const t0 = new Date('2026-12-22T21:00:00.000Z');
const later = (ms: number) => new Date(t0.getTime() + ms);
const MIN = 60 * 1000;

test('without a bucket the cron always queries and never records', async () => {
	assert.deepEqual(await checkReminderGate(undefined, t0), { query: true, reason: 'no_gate', etag: null });
	assert.equal(await recordReminderGateClean(undefined, 'etag', null, t0), 'skipped');
	await markRemindersDirty(undefined, t0); // no throw
});

test('a missing gate is created dirty and not trusted until the next run', async () => {
	const bucket = new FakeBucket();
	const first = await checkReminderGate(bucket, t0);
	assert.deepEqual(first, { query: true, reason: 'missing', etag: null });
	assert.equal(bucket.state().dirty, true);
	assert.equal(await recordReminderGateClean(bucket, null, null, t0), 'skipped');

	const second = await checkReminderGate(bucket, later(5 * MIN));
	assert.equal(second.query, true);
	assert.equal(second.reason, 'dirty');
	assert.equal(await recordReminderGateClean(bucket, (second as any).etag, null, later(5 * MIN)), 'written');
	assert.equal((await checkReminderGate(bucket, later(10 * MIN))).query, false);
});

test('a clean gate skips until nextDue, then asks for a query', async () => {
	const bucket = new FakeBucket();
	await markRemindersDirty(bucket, t0);
	const dirty = await checkReminderGate(bucket, t0);
	assert.equal(dirty.reason, 'dirty');

	const due = later(60 * MIN).toISOString();
	assert.equal(await recordReminderGateClean(bucket, (dirty as any).etag, due, t0), 'written');

	assert.deepEqual(await checkReminderGate(bucket, later(59 * MIN)), { query: false, reason: 'clean', nextDue: due });
	const atDue = await checkReminderGate(bucket, later(60 * MIN));
	assert.equal(atDue.query, true);
	assert.equal(atDue.reason, 'due');
	assert.equal((atDue as any).etag, bucket.etagOf(REMINDER_GATE_KEY));
});

test('nothing pending skips until the clean state goes stale', async () => {
	const bucket = new FakeBucket();
	await markRemindersDirty(bucket, t0);
	const dirty = await checkReminderGate(bucket, t0);
	await recordReminderGateClean(bucket, (dirty as any).etag, null, t0);

	assert.equal((await checkReminderGate(bucket, later(MAX_CLEAN_AGE_MS - 1))).query, false);
	const stale = await checkReminderGate(bucket, later(MAX_CLEAN_AGE_MS));
	assert.equal(stale.query, true);
	assert.equal(stale.reason, 'stale');
});

test('a writer marking dirty during a run makes the clean write lose', async () => {
	const bucket = new FakeBucket();
	await markRemindersDirty(bucket, t0);
	const read = await checkReminderGate(bucket, t0);

	await markRemindersDirty(bucket, later(1000)); // writer, while the cron queries

	assert.equal(await recordReminderGateClean(bucket, (read as any).etag, null, t0), 'conflict');
	assert.equal(bucket.state().dirty, true);
	assert.equal((await checkReminderGate(bucket, later(5 * MIN))).reason, 'dirty');
});

test('every dirty mark gets a new ETag, even at the same instant', async () => {
	const bucket = new FakeBucket();
	await markRemindersDirty(bucket, t0);
	const read = await checkReminderGate(bucket, t0);
	await markRemindersDirty(bucket, t0); // identical apart from the nonce
	assert.notEqual(bucket.etagOf(REMINDER_GATE_KEY), (read as any).etag);
	assert.equal(await recordReminderGateClean(bucket, (read as any).etag, null, t0), 'conflict');
});

test('an unparsable gate asks for a query and can be repaired', async () => {
	const bucket = new FakeBucket();
	bucket.objects.set(REMINDER_GATE_KEY, 'not json');
	const read = await checkReminderGate(bucket, t0);
	assert.equal(read.reason, 'invalid');
	assert.equal(await recordReminderGateClean(bucket, (read as any).etag, null, t0), 'written');
	assert.equal((await checkReminderGate(bucket, later(MIN))).query, false);
});

test('storage failures fail open', async () => {
	const bucket = new FakeBucket();
	bucket.failReads = true;
	assert.deepEqual(await checkReminderGate(bucket, t0), { query: true, reason: 'unreadable', etag: null });

	bucket.failReads = false;
	bucket.failWrites = true;
	await markRemindersDirty(bucket, t0); // logged, not thrown
	assert.equal(await recordReminderGateClean(bucket, 'etag', null, t0), 'error');
});

test('plannedReminders keeps enabled reminders whose send time is ahead', () => {
	const start = later(3 * 60 * MIN);
	assert.deepEqual(
		plannedReminders(start, () => true, t0).map((r) => [r.type, r.scheduledFor.toISOString()]),
		[['reminder_1h', later(2 * 60 * MIN).toISOString()]]
	);

	const farStart = later(48 * 60 * MIN);
	assert.deepEqual(
		plannedReminders(farStart, () => true, t0).map((r) => r.type),
		['reminder_24h', 'reminder_1h']
	);
	assert.deepEqual(
		plannedReminders(farStart, (type) => type !== 'reminder_24h', t0).map((r) => r.type),
		['reminder_1h']
	);
});

test('queueReminders marks the gate dirty before inserting', async () => {
	const bucket = new FakeBucket();
	await markRemindersDirty(bucket, t0);
	const read = await checkReminderGate(bucket, t0);
	await recordReminderGateClean(bucket, (read as any).etag, null, t0);

	const dirtyAtInsert: boolean[] = [];
	const { db, statements } = fakeDb(null, () => dirtyAtInsert.push(bucket.state().dirty));
	const queued = await queueReminders(db, bucket, 'booking-1', later(48 * 60 * MIN), () => true, t0);

	assert.equal(queued, 2);
	assert.deepEqual(dirtyAtInsert, [true, true]);
	assert.deepEqual(
		statements.map((s) => s.params[1]),
		['reminder_24h', 'reminder_1h']
	);
});

test('queueReminders leaves the gate alone when nothing is queued', async () => {
	const bucket = new FakeBucket();
	const { db, statements } = fakeDb();
	assert.equal(await queueReminders(db, bucket, 'booking-1', later(30 * MIN), () => true, t0), 0);
	assert.equal(bucket.state(), undefined);
	assert.equal(statements.length, 0);
});

test('cancelPendingReminders cancels only pending rows for the booking', async () => {
	const { db, statements } = fakeDb();
	await cancelPendingReminders(db, 'booking-1');
	assert.match(statements[0].sql, /SET status = 'cancelled' WHERE booking_id = \? AND status = 'pending'/);
	assert.deepEqual(statements[0].params, ['booking-1']);
});

test('findNextReminderDue normalizes to ISO and maps empty to null', async () => {
	assert.equal(await findNextReminderDue(fakeDb('2026-12-23T20:00:00.000Z').db), '2026-12-23T20:00:00.000Z');
	assert.equal(await findNextReminderDue(fakeDb(null).db), null);
	const { statements, db } = fakeDb(null);
	await findNextReminderDue(db);
	assert.match(statements[0].sql, /se\.status = 'pending' AND b\.status = 'confirmed'/);
});
