import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { neon } from '@neondatabase/serverless';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.join(__dirname, '..');

/**
 * Remove leading comments/whitespace to determine whether a SQL chunk contains an executable statement.
 */
function hasSqlContent(chunk) {
	let i = 0;
	while (i < chunk.length) {
		const ch = chunk[i];
		if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
			i++;
			continue;
		}
		if (ch === '-' && chunk[i + 1] === '-') {
			const nl = chunk.indexOf('\n', i + 2);
			if (nl === -1) return false;
			i = nl + 1;
			continue;
		}
		if (ch === '/' && chunk[i + 1] === '*') {
			const end = chunk.indexOf('*/', i + 2);
			if (end === -1) return false;
			i = end + 2;
			continue;
		}
		return true;
	}
	return false;
}

/**
 * Split a PostgreSQL SQL script into individual statements on `;`, ignoring
 * semicolons inside comments, single/double-quoted literals, and $tag$...$tag$ blocks.
 */
export function splitSqlStatements(sqlText) {
	const statements = [];
	let start = 0;
	let i = 0;
	const len = sqlText.length;

	while (i < len) {
		const ch = sqlText[i];

		// Line comment: -- ... \n
		if (ch === '-' && sqlText[i + 1] === '-') {
			const nl = sqlText.indexOf('\n', i + 2);
			i = nl === -1 ? len : nl + 1;
			continue;
		}

		// Block comment: /* ... */
		if (ch === '/' && sqlText[i + 1] === '*') {
			const end = sqlText.indexOf('*/', i + 2);
			i = end === -1 ? len : end + 2;
			continue;
		}

		// Single-quoted string literal (handles '' escapes)
		if (ch === "'") {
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
			continue;
		}

		// Double-quoted identifier (handles "" escapes)
		if (ch === '"') {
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
			continue;
		}

		// Dollar-quoted string/function body: $tag$ ... $tag$
		if (ch === '$') {
			const tagMatch = /^\$[A-Za-z_0-9]*\$/.exec(sqlText.slice(i));
			if (tagMatch) {
				const tag = tagMatch[0];
				const closeIdx = sqlText.indexOf(tag, i + tag.length);
				i = closeIdx === -1 ? len : closeIdx + tag.length;
				continue;
			}
		}

		if (ch === ';') {
			const chunk = sqlText.slice(start, i).trim();
			if (chunk && hasSqlContent(chunk)) {
				statements.push(chunk);
			}
			start = i + 1;
		}

		i++;
	}

	const trailing = sqlText.slice(start).trim();
	if (trailing && hasSqlContent(trailing)) {
		statements.push(trailing);
	}

	return statements;
}

/**
 * Parse a dotenv-style file (.dev.vars or .env) and look up a key.
 */
async function readEnvValue(filePath, key) {
	try {
		const content = await fs.readFile(filePath, 'utf8');
		for (const rawLine of content.split(/\r?\n/)) {
			const line = rawLine.trim();
			if (!line || line.startsWith('#')) continue;
			const eqIdx = line.indexOf('=');
			if (eqIdx === -1) continue;
			const k = line.slice(0, eqIdx).trim();
			if (k !== key) continue;
			let value = line.slice(eqIdx + 1).trim();
			if (
				(value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
				(value.startsWith("'") && value.endsWith("'") && value.length >= 2)
			) {
				value = value.slice(1, -1);
			}
			return value;
		}
	} catch (err) {
		if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
			return undefined;
		}
		throw err;
	}
	return undefined;
}

async function resolveDatabaseUrl() {
	if (process.env.DATABASE_URL?.trim()) {
		return process.env.DATABASE_URL.trim();
	}
	for (const filename of ['.dev.vars', '.env']) {
		const val = await readEnvValue(path.join(ROOT_DIR, filename), 'DATABASE_URL');
		if (val?.trim()) {
			return val.trim();
		}
	}
	return null;
}

async function applySqlFile(sql, filePath) {
	const raw = await fs.readFile(filePath, 'utf8');
	const statements = splitSqlStatements(raw);
	if (statements.length === 0) {
		console.log(`Skipping empty file: ${path.relative(ROOT_DIR, filePath)}`);
		return;
	}

	console.log(`Applying ${path.relative(ROOT_DIR, filePath)} (${statements.length} statements)...`);
	await sql.transaction((txn) => statements.map((stmt) => txn.query(stmt, [])));
}

async function getMigrationFiles() {
	const migrationsDir = path.join(ROOT_DIR, 'migrations', 'postgres');
	const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
	return entries
		.filter((e) => e.isFile() && e.name.endsWith('.sql'))
		.map((e) => path.join(migrationsDir, e.name))
		.sort();
}

async function main() {
	const args = process.argv.slice(2);
	const databaseUrl = await resolveDatabaseUrl();

	if (!databaseUrl) {
		console.error('Error: DATABASE_URL is not set.');
		console.error('Set DATABASE_URL in the environment, .dev.vars, or .env before running this script.');
		process.exit(1);
	}

	const filesToApply = [];
	const fileFlagIdx = args.indexOf('--file');

	if (fileFlagIdx !== -1) {
		const target = args[fileFlagIdx + 1];
		if (!target) {
			console.error('Error: --file requires a path argument.');
			process.exit(1);
		}
		filesToApply.push(path.isAbsolute(target) ? target : path.resolve(process.cwd(), target));
	} else if (args.includes('--migrations')) {
		filesToApply.push(...(await getMigrationFiles()));
	} else if (args.includes('--all')) {
		filesToApply.push(path.join(ROOT_DIR, 'schema.postgres.sql'), ...(await getMigrationFiles()));
	} else {
		filesToApply.push(path.join(ROOT_DIR, 'schema.postgres.sql'));
	}

	const sql = neon(databaseUrl);

	for (const filePath of filesToApply) {
		await applySqlFile(sql, filePath);
	}

	console.log('Database update complete.');
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
	main().catch((err) => {
		console.error('Database initialization failed:', err);
		process.exit(1);
	});
}
