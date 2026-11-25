// Writes apps/glasses/app.json from VITE_API_BASE_URL (process env, then the root .env). Runs before dev and build.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildAppJson, validateAppJson } from './app-json.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
if (!process.env.VITE_API_BASE_URL && existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'))
const apiBase = process.env.VITE_API_BASE_URL || 'http://localhost:8787'

const appJson = buildAppJson(apiBase)
const errors = validateAppJson(appJson)
if (errors.length > 0) {
  console.error(`app.json invalid:\n- ${errors.join('\n- ')}`)
  process.exit(1)
}
const out = join(root, 'apps/glasses/app.json')
const text = `${JSON.stringify(appJson, null, 2)}\n`
if (!existsSync(out) || readFileSync(out, 'utf8') !== text) writeFileSync(out, text)
console.log(`app.json whitelist: ${appJson.permissions[0]?.whitelist?.join(', ')}`)
