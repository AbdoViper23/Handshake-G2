// Demo data constants from docs/13-demo-seed.md (single source of truth, D12).

export const DEMO_TZ = 'Asia/Dubai'

export const DEMO_USER = { name: 'Karim Hassan', email: 'karim@demo.handshake.local' } as const

export const DEMO_PEOPLE = {
  omar: { displayName: 'Omar Said', email: 'omar@acme.example', company: 'Acme' },
  sara: { displayName: 'Sara Ali', email: 'sara@acme.example', company: 'Acme' },
  lina: { displayName: 'Lina Farouk', email: 'lina@northwind.example', company: 'Northwind Capital' },
  youssef: { displayName: 'Youssef Adel', email: 'youssef@gridline.example', company: 'Gridline' },
} as const

export type DemoPersonKey = keyof typeof DEMO_PEOPLE

/** Scripted demo conversation (docs/13). Labels in order of first appearance: Omar speaks first => S0. */
export const DEMO_SCRIPT: { speaker: 'S0' | 'S1'; who: 'Omar' | 'Karim'; text: string }[] = [
  { speaker: 'S0', who: 'Omar', text: 'Can we follow up next week, Tuesday at three?' },
  { speaker: 'S1', who: 'Karim', text: 'Tuesday at three works for me.' },
  { speaker: 'S1', who: 'Karim', text: "Actually four is better, let's do four." },
  { speaker: 'S0', who: 'Omar', text: 'Four works for me.' },
  { speaker: 'S1', who: 'Karim', text: "I'll send you the deck by Thursday." },
  { speaker: 'S0', who: 'Omar', text: "Great, and I'll introduce you to Sara from our ops team." },
]

export const DEMO_INTRO_EMAIL = {
  from: 'omar@acme.example',
  subject: 'Intro: Karim <> Sara',
  snippet: 'Karim, meet Sara, who runs ops at Acme. Sara, Karim is the founder I mentioned...',
} as const
