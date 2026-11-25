import { readFileSync } from 'node:fs'

/** Variable names declared in .env.example (names only, never values). */
export function parseEnvExampleNames(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('#'))
    .map(line => line.split('=')[0]?.trim() ?? '')
    .filter(name => /^[A-Z][A-Z0-9_]*$/.test(name))
}

export function readEnvExampleNames(path = '.env.example'): string[] {
  return parseEnvExampleNames(readFileSync(path, 'utf8'))
}

/** true when the variable has a non-empty value. Never returns the value itself. */
export function envStatus(names: string[], env: Record<string, string | undefined>): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  for (const name of names) out[name] = (env[name] ?? '').trim().length > 0
  return out
}
