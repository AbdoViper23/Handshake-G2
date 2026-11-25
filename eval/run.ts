// pnpm eval: runs the scheduling and commitment detectors on eval/cases, writes eval/results.json and prints a
// markdown table. Uses real Claude when ANTHROPIC_API_KEY is set (from env or .env), otherwise FakeClaude,
// which only validates the harness: its numbers are labeled and must never be reported as Claude results.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { ReportCommitments, ReportScheduling, type CommitmentItem } from '@handshake/shared'
import { ClaudeClient } from '../apps/server/src/ai/claude.ts'
import { FakeClaude } from '../apps/server/src/ai/fake.ts'
import { TIMEOUTS, type LlmClient } from '../apps/server/src/ai/llm.ts'
import { COMMITMENTS_SYSTEM, SCHEDULING_SYSTEM, commitmentsUser, schedulingUser, type ConversationContext } from '../apps/server/src/ai/prompts.ts'
import { mergeCommitment, quoteInTranscript, SCHEDULING_THRESHOLD } from '../apps/server/src/live/pipeline.ts'
import { parseIsoInTz, zonedParts } from '../apps/server/src/lib/time.ts'
import { matchItems, percentile, ratio, tzForOffset, type PredItem } from './metrics.ts'

const Case = z.object({
  id: z.string(),
  note: z.string(),
  now: z.string(),
  user: z.string(),
  counterpart: z.string(),
  transcript: z.array(z.object({ speaker: z.string(), text: z.string() })).min(1),
  expected: z.object({
    scheduling: z.object({ status: z.enum(['proposed', 'agreed', 'rejected', 'none']), start_iso: z.string().nullable() }),
    commitments: z.array(z.object({ direction: z.enum(['user_owes', 'counterpart_owes']), dedupe_key: z.string(), due_iso: z.string().nullable() })),
  }),
})
type Case = z.infer<typeof Case>

const root = join(import.meta.dirname, 'cases')
function load(dir: string): Case[] {
  return readdirSync(join(root, dir))
    .filter(f => f.endsWith('.json'))
    .sort()
    .map(f => Case.parse(JSON.parse(readFileSync(join(root, dir, f), 'utf8'))))
}

if (!process.env.ANTHROPIC_API_KEY && existsSync('.env')) process.loadEnvFile('.env')
const key = process.env.ANTHROPIC_API_KEY?.trim()
const models = { fast: process.env.CLAUDE_FAST_MODEL || 'claude-haiku-5-5', smart: process.env.CLAUDE_SMART_MODEL || 'claude-sonnet-5-5' }
const silent = { info: () => {}, warn: () => {} }
const llm: LlmClient = key ? new ClaudeClient(key, models, silent) : new FakeClaude()
const provider = key ? `Claude (${models.fast})` : 'FakeClaude (deterministic rules, harness check only)'

function ctxFor(c: Case): ConversationContext {
  return {
    now: new Date(c.now),
    tz: tzForOffset(c.now),
    userName: c.user,
    counterpart: { name: c.counterpart, email: null, company: null },
    lines: c.transcript.map(l => ({ speaker: l.speaker, text: l.text })),
    mode: 'live',
  }
}

const dayOf = (d: Date, tz: string) => {
  const p = zonedParts(d, tz)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

async function timed<T>(fn: () => Promise<T>): Promise<{ v: T | null; ms: number; error: string | null }> {
  const t0 = Date.now()
  try {
    return { v: await fn(), ms: Date.now() - t0, error: null }
  } catch (e) {
    return { v: null, ms: Date.now() - t0, error: (e as Error).message }
  }
}

const schedCases = load('scheduling')
const commitCases = load('commitments')
const failures: { id: string; what: string }[] = []

// ---- scheduling ----
let tp = 0
let fp = 0
let fn = 0
let statusOk = 0
let startChecked = 0
let startOk = 0
const schedLatency: number[] = []
for (const c of schedCases) {
  const ctx = ctxFor(c)
  const r = await timed(() =>
    llm.generate({ task: 'scheduling', tier: 'fast', system: SCHEDULING_SYSTEM, user: schedulingUser(ctx), schema: ReportScheduling, context: ctx, maxTokens: 600, timeoutMs: TIMEOUTS.fast }),
  )
  schedLatency.push(r.ms)
  const exp = c.expected.scheduling
  const pred = r.v
  const start = pred ? parseIsoInTz(pred.start_iso, ctx.tz) : null
  // Decision rule from docs/07: a card needs proposed/agreed, confidence >= 0.75 and a start time.
  const predPositive = Boolean(pred && (pred.status === 'proposed' || pred.status === 'agreed') && pred.confidence >= SCHEDULING_THRESHOLD && start)
  const expPositive = exp.status === 'proposed' || exp.status === 'agreed'
  const predStatus = predPositive ? pred?.status : pred?.status === 'rejected' ? 'rejected' : 'none'
  if (predStatus === exp.status) statusOk++
  if (predPositive && expPositive && pred?.status === exp.status) {
    tp++
    if (exp.start_iso) {
      startChecked++
      const ok = start !== null && Math.abs(start.getTime() - new Date(exp.start_iso).getTime()) < 60_000
      if (ok) startOk++
      else failures.push({ id: c.id, what: `start ${pred?.start_iso ?? 'null'} != ${exp.start_iso}` })
    }
  } else if (predPositive) {
    fp++
    failures.push({ id: c.id, what: `false positive: ${pred?.status} ${pred?.start_iso ?? ''} (expected ${exp.status})` })
  } else if (expPositive) {
    fn++
    failures.push({ id: c.id, what: `missed: got ${pred ? `${pred.status} conf ${pred.confidence}` : r.error ?? 'no result'} (expected ${exp.status})` })
  } else if (predStatus !== exp.status) {
    failures.push({ id: c.id, what: `status ${predStatus} != ${exp.status}` })
  }
}

// ---- commitments (all 60 cases: scheduling cases expect none) ----
let predCount = 0
let expCount = 0
let matchedFull = 0
let keyMatched = 0
let dirOk = 0
let dueChecked = 0
let dueOk = 0
const commitLatency: number[] = []
for (const c of [...commitCases, ...schedCases]) {
  const ctx = ctxFor(c)
  const r = await timed(() =>
    llm.generate({ task: 'commitments', tier: 'fast', system: COMMITMENTS_SYSTEM, user: commitmentsUser(ctx, []), schema: ReportCommitments, context: ctx, maxTokens: 1200, timeoutMs: TIMEOUTS.fast }),
  )
  commitLatency.push(r.ms)
  const merged = new Map<string, CommitmentItem>()
  for (const it of r.v?.items ?? []) if (quoteInTranscript(it.quote, ctx.lines)) mergeCommitment(merged, it)
  const pred: PredItem[] = [...merged.values()]
    .filter(i => i.confidence >= 0.5)
    .map(i => {
      const d = parseIsoInTz(i.due_iso, ctx.tz)
      return { direction: i.direction, dedupe_key: i.dedupe_key, due_day: d ? dayOf(d, ctx.tz) : null }
    })
  const exp = c.expected.commitments
  predCount += pred.length
  expCount += exp.length
  const keyPairs = matchItems(exp, pred)
  keyMatched += keyPairs.length
  for (const { e, p } of keyPairs) {
    if (e.direction === p.direction) {
      dirOk++
      matchedFull++
      if (e.due_iso) {
        dueChecked++
        if (p.due_day === e.due_iso.slice(0, 10)) dueOk++
        else failures.push({ id: c.id, what: `due ${p.due_day ?? 'null'} != ${e.due_iso.slice(0, 10)} (${e.dedupe_key})` })
      }
    } else failures.push({ id: c.id, what: `direction ${p.direction} != ${e.direction} (${e.dedupe_key})` })
  }
  if (keyPairs.length < exp.length) failures.push({ id: c.id, what: `missed ${exp.length - keyPairs.length} commitment(s)` })
  if (keyPairs.length < pred.length) failures.push({ id: c.id, what: `extra: ${pred.filter(p => !keyPairs.some(k => k.p === p)).map(p => `${p.direction} ${p.dedupe_key}`).join('; ')}` })
}

const results = {
  runAt: new Date().toISOString(),
  provider,
  liveClaude: Boolean(key),
  cases: { scheduling: schedCases.length, commitments: commitCases.length },
  scheduling: {
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    startExactMatch: ratio(startOk, startChecked),
    statusAccuracy: ratio(statusOk, schedCases.length),
    tp,
    fp,
    fn,
  },
  commitments: {
    precision: ratio(matchedFull, predCount),
    recall: ratio(matchedFull, expCount),
    directionAccuracy: ratio(dirOk, keyMatched),
    dueAccuracy: ratio(dueOk, dueChecked),
    predicted: predCount,
    expected: expCount,
  },
  latencyMs: {
    schedulingCall: { p50: percentile(schedLatency, 50), p90: percentile(schedLatency, 90) },
    commitmentsCall: { p50: percentile(commitLatency, 50), p90: percentile(commitLatency, 90) },
    note: 'Claude call latency only. End-of-utterance-to-card latency comes from live session logs ("scheduling card" totalMs).',
  },
  targets: { schedulingPrecision: 0.9, schedulingRecall: 0.8, commitmentPrecision: 0.85, commitmentRecall: 0.85, directionAccuracy: 0.9 },
  failures,
}
writeFileSync(join(import.meta.dirname, 'results.json'), `${JSON.stringify(results, null, 2)}\n`)

const f = (v: number | null) => (v === null ? 'n/a' : v.toFixed(2))
console.log(`Eval provider: ${provider}\n`)
console.log('| Metric | Value | Target |')
console.log('|---|---|---|')
console.log(`| Scheduling precision (${schedCases.length} cases) | ${f(results.scheduling.precision)} | >= 0.90 |`)
console.log(`| Scheduling recall | ${f(results.scheduling.recall)} | >= 0.80 |`)
console.log(`| Start time exact match | ${f(results.scheduling.startExactMatch)} | - |`)
console.log(`| Commitment precision (${commitCases.length + schedCases.length} cases) | ${f(results.commitments.precision)} | >= 0.85 |`)
console.log(`| Commitment recall | ${f(results.commitments.recall)} | >= 0.85 |`)
console.log(`| Direction accuracy | ${f(results.commitments.directionAccuracy)} | >= 0.90 |`)
console.log(`| Due date accuracy | ${f(results.commitments.dueAccuracy)} | - |`)
console.log(`| Scheduling call p50 / p90 (ms) | ${results.latencyMs.schedulingCall.p50} / ${results.latencyMs.schedulingCall.p90} | - |`)
console.log(`\n${failures.length} failure notes written to eval/results.json`)
