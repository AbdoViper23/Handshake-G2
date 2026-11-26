import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator'
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js'
import { migrate as migratePostgres } from 'drizzle-orm/postgres-js/migrator'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import postgres from 'postgres'
import * as schema from './schema.ts'

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>

export interface DbHandle {
  db: Db
  kind: 'pglite' | 'postgres'
  close(): Promise<void>
}

const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url))

/**
 * Opens the database and runs migrations.
 * - databaseUrl set: Postgres (production).
 * - otherwise PGlite: `pglitePath` directory, or in-memory when omitted (tests).
 */
export async function openDb(opts: { databaseUrl?: string; pglitePath?: string; production?: boolean }): Promise<DbHandle> {
  if (opts.databaseUrl) {
    // Neon's pooled endpoint (host contains "-pooler") runs PgBouncer in transaction mode: no prepared statements.
    const pooled = /-pooler\./.test(safeHost(opts.databaseUrl))
    const sql = postgres(opts.databaseUrl, { max: 5, onnotice: () => {}, ...(pooled ? { prepare: false } : {}) })
    const db = drizzlePostgres(sql, { schema })
    await migratePostgres(db, { migrationsFolder })
    return { db: db as unknown as Db, kind: 'postgres', close: () => sql.end() }
  }
  // Render's disk is ephemeral: production never falls back to a local PGlite directory (D43).
  if (opts.production) throw new Error('DATABASE_URL is required in production (no local PGlite on Render)')
  const client = opts.pglitePath ? new PGlite(opts.pglitePath) : new PGlite()
  const db = drizzlePglite(client, { schema })
  await migratePglite(db, { migrationsFolder })
  return { db: db as unknown as Db, kind: 'pglite', close: () => client.close() }
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}
