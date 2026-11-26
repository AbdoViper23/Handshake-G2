// pnpm seed:google [email] (D51): creates or refreshes the docs/13 calendar in the linked REAL Google account, relative
// to now in Asia/Dubai, then checks Drive and prints what to create by hand (our Drive scope is read-only).
// Runs only for a linked account on SEED_GOOGLE_ALLOWLIST. Uses the running local server (one PGlite process at a
// time); when the server is stopped it opens the database itself.
import { existsSync } from 'node:fs'

if (existsSync('.env')) process.loadEnvFile('.env')
const email = process.argv[2]
const port = Number(process.env.PORT ?? 8787)

interface SeedOut {
  account: string
  tz: string
  events: { key: string; summary: string; action: string; start: string; removedDuplicates: number }[]
  drive: { name: string; kind: string; sharing: string; found: boolean; shared: boolean | null }[]
}

async function viaServer(): Promise<SeedOut | null> {
  let res: Response
  try {
    res = await fetch(`http://127.0.0.1:${port}/v1/dev/seed-google`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(email ? { email } : {}),
    })
  } catch {
    return null // server not running
  }
  const body = (await res.json()) as SeedOut & { error?: { message: string } }
  if (!res.ok) throw new Error(body.error?.message ?? `HTTP ${res.status}`)
  return body
}

async function inProcess(): Promise<SeedOut> {
  const { loadConfig } = await import('../apps/server/src/config.ts')
  const { openDb } = await import('../apps/server/src/db/client.ts')
  const { runSeed, seedTarget } = await import('../apps/server/src/routes/dev-seed.ts')
  const config = loadConfig(process.env)
  const db = await openDb({ databaseUrl: config.databaseUrl, pglitePath: config.databaseUrl ? undefined : 'apps/server/.pglite' })
  try {
    return await runSeed(config, await seedTarget(db.db, config, email), new Date())
  } finally {
    await db.close()
  }
}

const out = (await viaServer()) ?? (await inProcess())
console.log(`Seeded the calendar of ${out.account} in its time zone ${out.tz} (no invitations sent):`)
for (const e of out.events) console.log(`  ${e.action.padEnd(7)} ${e.summary.padEnd(26)} ${e.start}${e.removedDuplicates ? `  (${e.removedDuplicates} duplicate removed)` : ''}`)
console.log('\nDrive (our scope is read-only, so create these by hand in the same account):')
for (const f of out.drive) {
  const state = !f.found ? 'MISSING' : f.sharing.startsWith('anyone') && !f.shared ? 'FOUND, NOT SHARED' : 'ok'
  console.log(`  [${state}] ${f.name} (${f.kind}, ${f.sharing})`)
}
if (out.drive.some(f => !f.found || (f.sharing.startsWith('anyone') && !f.shared)))
  console.log('  -> Acme_deck_v3: Google Slides, Share > General access > "Anyone with the link" > Viewer.')
console.log('\nGmail (for the thread reply, docs/13): from the Omar account, email this account with the subject "Coffee this week".')
