---
prerequisites:
  - 0zg0/261210-publishing-weekly-hours
---

[diy/0zg0/261210-publishing-weekly-hours]: <../../0zg0/261210-publishing-weekly-hours/README.md>
[neon-serverless]: <https://neon.com/docs/serverless/serverless-driver>

# Run on Postgres

Keep D1 as the default store, and use PostgreSQL whenever `DATABASE_URL` is
set, for example Neon through its *serverless driver*[~][neon-serverless].
Callers must not see which backend answered.

## Write queries once

Write SQL with `?` placeholders and translate them to `$1`, `$2`, … for
PostgreSQL, skipping question marks in single-quoted literals (with `''`
escapes), double-quoted identifiers, and `--` and `/* */` comments. Return
`TIME` values as `HH:MM` and timestamps as UTC ISO 8601. Compare booleans
with `TRUE` so that both dialects accept the query. Run multi-statement
changes in one transaction.

Maintain a full schema and incremental migrations for each backend, and land
every schema change in both. Provide one command that applies the full schema
to an empty database and one that applies pending migrations to an existing one.

## Try it

1. Translate `SELECT '?' AS q, "a?" AS r, ? AS v -- ?` and expect
   `SELECT '?' AS q, "a?" AS r, $1 AS v -- ?`.
2. Point `DATABASE_URL` at an empty database, apply the schema, and repeat
   *Publish Weekly Hours*[~][diy/0zg0/261210-publishing-weekly-hours].
   Expect identical responses, with weekly hours still read as `09:00`.
