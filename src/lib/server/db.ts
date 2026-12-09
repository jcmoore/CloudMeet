/**
 * Neon / PostgreSQL database client and type normalization.
 */

import { neon, types, type CustomTypesConfig } from '@neondatabase/serverless';

export interface SqlStatement {
	sql: string;
	params?: unknown[];
}

export interface Database {
	query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
	queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
	execute(sql: string, params?: unknown[]): Promise<void>;
	transaction(statements: SqlStatement[]): Promise<unknown[][]>;
}

/**
 * Trim trailing zero seconds from PostgreSQL TIME values (`09:00:00` -> `09:00`)
 * so `<input type="time">` and HH:MM validators behave consistently.
 */
export function normalizeTime(val: string): string {
	return /^\d{2}:\d{2}:00(?:\.0+)?$/.test(val) ? val.slice(0, 5) : val;
}

/**
 * Normalize PostgreSQL TIMESTAMP / TIMESTAMPTZ strings to strict UTC ISO 8601.
 */
export function normalizeTimestamp(val: string, _withTimeZone: boolean = true): string {
	const trimmed = val.trim();
	const isoBase = trimmed
		.replace(' ', 'T')
		.replace(/([+-]\d{2})$/, '$1:00')
		.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
	const hasOffset = /(?:Z|[+-]\d{2}:\d{2})$/i.test(isoBase);
	const parsed = new Date(hasOffset ? isoBase : `${isoBase}Z`);
	return Number.isNaN(parsed.getTime()) ? val : parsed.toISOString();
}

const neonTypes: CustomTypesConfig = {
	getTypeParser(oid, format) {
		if (oid === types.builtins.DATE) {
			return (val: string) => val;
		}
		if (oid === types.builtins.TIME) {
			return normalizeTime;
		}
		if (oid === types.builtins.TIMESTAMPTZ) {
			return (val: string) => normalizeTimestamp(val, true);
		}
		if (oid === types.builtins.TIMESTAMP) {
			return (val: string) => normalizeTimestamp(val, false);
		}
		return types.getTypeParser(oid, format);
	}
};

export function createDb(databaseUrl: string): Database {
	const sql = neon(databaseUrl);
	const queryOpts = { types: neonTypes };

	return {
		async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
			const rows = await sql.query(text, params, queryOpts);
			return rows as T[];
		},
		async queryOne<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T | null> {
			const rows = await sql.query(text, params, queryOpts);
			return (rows[0] as T | undefined) ?? null;
		},
		async execute(text: string, params: unknown[] = []): Promise<void> {
			await sql.query(text, params, queryOpts);
		},
		async transaction(statements: SqlStatement[]): Promise<unknown[][]> {
			if (statements.length === 0) return [];
			const results = await sql.transaction(
				statements.map((stmt) => sql.query(stmt.sql, stmt.params ?? [], queryOpts))
			);
			return results as unknown[][];
		}
	};
}

export function getDb(env: { DATABASE_URL?: string } | undefined): Database | null {
	const url = env?.DATABASE_URL?.trim();
	if (!url) return null;
	return createDb(url);
}
