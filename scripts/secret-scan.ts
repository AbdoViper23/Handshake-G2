// Usage: tsx scripts/secret-scan.ts --staged | --history | --dir <path>
// Exits 1 when anything that looks like a credential is found. Prints pattern names and locations, never the match.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { findSecrets } from './secret-patterns.ts'

const [mode, arg] = process.argv.slice(2)
const report: string[] = []

function scanText(label: string, text: string, addedOnly: boolean): void {
  const lines = addedOnly
    ? text
        .split('\n')
        .filter(l => l.startsWith('+') && !l.startsWith('+++'))
        .join('\n')
    : text
  for (const h of findSecrets(lines)) report.push(`${label}:${h.line} ${h.name}`)
}

function walk(dir: string): void {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else scanText(p, readFileSync(p, 'latin1'), false)
  }
}

if (mode === '--staged')
  scanText(
    'staged diff',
    execFileSync('git', ['diff', '--cached'], { encoding: 'utf8', maxBuffer: 1e9 }),
    true,
  )
else if (mode === '--history')
  scanText(
    'git history',
    execFileSync('git', ['log', '-p', '--all'], { encoding: 'utf8', maxBuffer: 1e9 }),
    true,
  )
else if (mode === '--dir' && arg) walk(arg)
else {
  console.error('usage: secret-scan.ts --staged | --history | --dir <path>')
  process.exit(2)
}

if (report.length > 0) {
  console.error(`SECRET SCAN FAILED (${report.length}):\n${report.join('\n')}`)
  process.exit(1)
}
console.log(`secret scan clean (${mode}${arg ? ' ' + arg : ''})`)
