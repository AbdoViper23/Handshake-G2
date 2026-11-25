import type { Person, PromiseView } from '@handshake/shared'

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name
}

/** "Omar (Acme)" */
export function personLabel(p: Person | null): string {
  if (!p) return 'Who?'
  const first = firstName(p.displayName)
  return p.company ? `${first} (${p.company})` : first
}

/** "You owe: deck - 1d late" / "Omar owes: intro to Sara" (docs/03 S1, D23: " - " instead of column alignment). */
export function promiseLine(p: PromiseView): string {
  const who = p.direction === 'user_owes' ? 'You owe' : `${firstName(p.personName)} owes`
  return p.dueLabel ? `${who}: ${p.object} - ${p.dueLabel}` : `${who}: ${p.object}`
}

/** "02:14" */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** "482 913" */
export function spacedCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`
}
