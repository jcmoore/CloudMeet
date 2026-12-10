/**
 * Dual-backend database adapter supporting Cloudflare D1 (SQLite) and PostgreSQL (e.g. Neon).
 * Queries are written using portable `?` positional parameters; when backed by PostgreSQL, `?`
 * placeholders outside quoted literals/comments are translated to `$1, $2, ...`.
 */

import { neon, types, type CustomTypesConfig } from '@neondatabase/serverless';

export type DatabaseDialect = 'd1' | 'postgres';

export interface SqlStatement {
	sql: string;
	params?: unknown[];
}

export interface Database {
	readonly dialect: DatabaseDialect;
	query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
	queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
	execute(sql: string, params?: unknown[]): Promise<{ changes?: number }>;
	transaction(statements: SqlStatement[]): Promise<unknown[][]>;
}

/**
 * Trim trailing zero seconds from PostgreSQL TIME values (`09:00:00` -> `09:00`)
 * so `<input type="time">` and HH:MM validators behave consistently across D1 and PostgreSQL.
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

/**
 * Convert `?` parameter placeholders to PostgreSQL `$1, $2, ...` while ignoring `?`
 * inside single-quoted string literals (`'...'` with `''`), double-quoted identifiers,
 * `--` line comments, and `/* ... * /` block comments.
 */
export function convertPlaceholdersToPostgres(sqlText: string): string {
	let out = '';
	let paramIndex = 0;
	let i = 0;
	const len = sqlText.length;

	while (i < len) {
		const ch = sqlText[i];

		// Line comment: -- ...\n
		if (ch === '-' && sqlText[i + 1] === '-') {
			const nl = sqlText.indexOf('\n', i + 2);
			if (nl === -1) {
				out += sqlText.slice(i);
				break;
			}
			out += sqlText.slice(i, nl + 1);
			i = nl + 1;
			continue;
		}

		// Block comment: /* ... */
		if (ch === '/' && sqlText[i + 1] === '*') {
			const end = sqlText.indexOf('*/', i + 2);
			if (end === -1) {
				out += sqlText.slice(i);
				break;
			}
			out += sqlText.slice(i, end + 2);
			i = end + 2;
			continue;
		}

		// Single-quoted literal ('...' with '' escape)
		if (ch === "'") {
			const start = i;
			i++;
			while (i < len) {
				if (sqlText[i] === "'") {
					if (sqlText[i + 1] === "'") {
						i += 2;
						continue;
					}
					i++;
					break;
				}
				i++;
			}
			out += sqlText.slice(start, i);
			continue;
		}

		// Double-quoted identifier ("..." with "" escape)
		if (ch === '"') {
			const start = i;
			i++;
			while (i < len) {
				if (sqlText[i] === '"') {
					if (sqlText[i + 1] === '"') {
						i += 2;
						continue;
					}
					i++;
					break;
				}
				i++;
			}
			out += sqlText.slice(start, i);
			continue;
		}

		if (ch === '?') {
			paramIndex++;
			out += `$${paramIndex}`;
			i++;
			continue;
		}

		out += ch;
		i++;
	}

	return out;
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

export function createPostgresDb(databaseUrl: string): Database {
	const sql = neon(databaseUrl);
	const queryOpts = { types: neonTypes };

	return {
		dialect: 'postgres',
		async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
			const rows = await sql.query(convertPlaceholdersToPostgres(text), params, queryOpts);
			return rows as T[];
		},
		async queryOne<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T | null> {
			const rows = await sql.query(convertPlaceholdersToPostgres(text), params, queryOpts);
			return (rows[0] as T | undefined) ?? null;
		},
		async execute(text: string, params: unknown[] = []): Promise<{ changes?: number }> {
			const rows = await sql.query(convertPlaceholdersToPostgres(text), params, queryOpts);
			return { changes: Array.isArray(rows) ? rows.length : undefined };
		},
		async transaction(statements: SqlStatement[]): Promise<unknown[][]> {
			if (statements.length === 0) return [];
			const results = await sql.transaction(
				statements.map((stmt) =>
					sql.query(convertPlaceholdersToPostgres(stmt.sql), stmt.params ?? [], queryOpts)
				)
			);
			return results as unknown[][];
		}
	};
}

function coerceD1Params(params: unknown[] = []): unknown[] {
	return params.map((value) => (typeof value === 'boolean' ? (value ? 1 : 0) : value));
}

export function createD1Db(d1: D1Database): Database {
	return {
		dialect: 'd1',
		async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
			const bound = d1.prepare(text).bind(...coerceD1Params(params));
			const res = await bound.all<T>();
			return res.results ?? [];
		},
		async queryOne<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T | null> {
			const bound = d1.prepare(text).bind(...coerceD1Params(params));
			const row = await bound.first<T>();
			return row ?? null;
		},
		async execute(text: string, params: unknown[] = []): Promise<{ changes?: number }> {
			const bound = d1.prepare(text).bind(...coerceD1Params(params));
			const res = await bound.run();
			return { changes: res.meta?.changes };
		},
		async transaction(statements: SqlStatement[]): Promise<unknown[][]> {
			if (statements.length === 0) return [];
			const prepared = statements.map((stmt) =>
				d1.prepare(stmt.sql).bind(...coerceD1Params(stmt.params ?? []))
			);
			const results = await d1.batch(prepared);
			return results.map((res) => res.results ?? []);
		}
	};
}

export function getDb(env: { DATABASE_URL?: string; DB?: D1Database } | undefined): Database | null {
	const url = env?.DATABASE_URL?.trim();
	if (url) {
		return createPostgresDb(url);
	}
	if (env?.DB) {
		return createD1Db(env.DB);
	}
	return null;
}
