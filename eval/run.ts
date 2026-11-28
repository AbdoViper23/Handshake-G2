// pnpm eval: runs the scheduling and commitment detectors on eval/cases, writes eval/results.json and prints a
// markdown table. Uses real Claude when ANTHROPIC_API_KEY is set (from env or .env), otherwise FakeClaude,
// which only validates the harness: its numbers are labeled and must never be reported as Claude results.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { ReportCommitments, ReportScheduling, ReportSchedulingLive, type CardOption, type CommitmentItem } from '@handshake/shared'
import { ClaudeClient } from '../apps/server/src/ai/claude.ts'
import { OPENROUTER_BASE, OpenRouterClient, pickFreeModel } from '../apps/server/src/ai/openrouter.ts'
import { BudgetStop, EvalLlm } from './budget.ts'
import { FakeClaude } from '../apps/server/src/ai/fake.ts'
import { TIMEOUTS, type LlmClient } from '../apps/server/src/ai/llm.ts'
import { COMMITMENTS_SYSTEM, SCHEDULING_LIVE_SYSTEM, SCHEDULING_SYSTEM, commitmentsUser, schedulingUser, type ConversationContext } from '../apps/server/src/ai/prompts.ts'
import { agreedOption, mergeCommitment, quoteInTranscript, SCHEDULING_THRESHOLD, SPOKEN_THRESHOLD } from '../apps/server/src/live/pipeline.ts'
import { parseIsoInTz, zonedParts, zonedTime } from '../apps/server/src/lib/time.ts'
import { anchorStart, timeOnTable, timesSaid } from '../apps/server/src/live/agreement-guard.ts'
import { reconcileCommitment } from '../apps/server/src/live/commitment-guard.ts'
import { prefilter } from '../apps/server/src/live/scheduling.ts'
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

/** D48 zero-touch: transcript while a card is open; does the latest line settle it with no gesture? */
const AgreementCase = z.object({
  id: z.string(),
  note: z.string(),
  now: z.string(),
  user: z.string(),
  counterpart: z.string(),
  card: z.object({
    slotLabel: z.string(),
    slotStart: z.string(),
    options: z.array(z.object({ id: z.string(), kind: z.enum(['book_free', 'book_anyway', 'keep', 'book', 'skip']), label: z.string(), startAt: z.string().nullable() })),
  }),
  transcript: z.array(z.object({ speaker: z.string(), text: z.string() })).min(1),
  expected: z.object({ auto_resolve: z.boolean(), option_id: z.string().nullable().optional(), start_iso: z.string().nullable().optional() }),
})
type AgreementCase = z.infer<typeof AgreementCase>

const root = join(import.meta.dirname, 'cases')
function load(dir: string): Case[] {
  return readdirSync(join(root, dir))
    .filter(f => f.endsWith('.json'))
    .sort()
    .map(f => Case.parse(JSON.parse(readFileSync(join(root, dir, f), 'utf8'))))
}

// Env (process first, then .env; values never printed). LLM_PROVIDER picks Claude or OpenRouter like the server (D42).
if (existsSync('.env')) process.loadEnvFile('.env')
const providerName = (process.env.LLM_PROVIDER ?? 'anthropic').trim().toLowerCase()
const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim()
const openrouterKey = process.env.OPENROUTER_API_KEY?.trim()
const models = { fast: process.env.CLAUDE_FAST_MODEL || 'claude-haiku-5-5', smart: process.env.CLAUDE_SMART_MODEL || 'claude-sonnet-5-5' }
const silent = { info: () => {}, warn: () => {} }
let llm: LlmClient
let provider: string
let modelIds: string[] = []
let live = false
if (providerName === 'openrouter' && openrouterKey) {
  let model = process.env.OPENROUTER_MODEL?.trim()
  if (!model) {
    const list = (await (await fetch(`${OPENROUTER_BASE}/models`)).json()) as { data: Parameters<typeof pickFreeModel>[0] }
    model = pickFreeModel(list.data) ?? undefined
    if (!model) throw new Error('No free OpenRouter model with JSON output in the live list')
  }
  modelIds = [model]
  provider = `OpenRouter (${model})`
  live = true
  llm = new OpenRouterClient({ apiKey: openrouterKey, model, referer: 'https://github.com/handshake-g2', log: silent })
} else if (providerName === 'anthropic' && anthropicKey) {
  modelIds = [models.fast, models.smart]
  provider = `Claude (${models.fast})`
  live = true
  llm = new ClaudeClient(anthropicKey, models, silent)
} else {
  provider = 'FakeClaude (deterministic rules, harness check only)'
  llm = new FakeClaude()
}
// Free tiers: cache, pace and cap real calls (eval/budget.ts). EVAL_SETS=agreement,scheduling,commitments selects sets.
const sets = new Set((process.env.EVAL_SETS ?? 'scheduling,commitments,agreement').split(',').map(x => x.trim()))
if (live) {
  llm = new EvalLlm(llm, modelIds[0]!, {
    maxCalls: Number(process.env.EVAL_MAX_CALLS ?? Infinity),
    minIntervalMs: Number(process.env.EVAL_MIN_INTERVAL_MS ?? (providerName === 'openrouter' ? 3200 : 0)),
    cacheDir: join(import.meta.dirname, '.cache'),
    useCache: process.env.EVAL_NO_CACHE !== '1',
  })
}
let stopped: string | null = null
const scored = { scheduling: 0, commitments: 0, agreement: 0 }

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

const realCalls = () => (llm instanceof EvalLlm ? llm.calls : 0)
/** One model call. `real`: it went to the provider (cache hits are not latency). `stop`: the budget ended the run. */
async function timed<T>(fn: () => Promise<T>): Promise<{ v: T | null; ms: number; error: string | null; real: boolean; stop: boolean }> {
  const t0 = Date.now()
  const before = realCalls()
  try {
    const v = await fn()
    return { v, ms: Date.now() - t0, error: null, real: realCalls() > before || !(llm instanceof EvalLlm), stop: false }
  } catch (e) {
    if (e instanceof BudgetStop) {
      stopped = e.message
      return { v: null, ms: 0, error: e.message, real: false, stop: true }
    }
    return { v: null, ms: Date.now() - t0, error: (e as Error).message, real: realCalls() > before, stop: false }
  }
}

const schedCases = load('scheduling')
const agreementCases: AgreementCase[] = readdirSync(join(root, 'agreement'))
  .filter(f => f.endsWith('.json'))
  .sort()
  .map(f => AgreementCase.parse(JSON.parse(readFileSync(join(root, 'agreement', f), 'utf8'))))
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
for (const c of sets.has('scheduling') ? schedCases : []) {
  if (stopped) break
  const ctx = ctxFor(c)
  const r = await timed(() =>
    llm.generate({ task: 'scheduling', tier: 'fast', system: SCHEDULING_SYSTEM, user: schedulingUser(ctx), schema: ReportScheduling, context: ctx, maxTokens: 600, timeoutMs: TIMEOUTS.fast }),
  )
  if (r.stop) break
  scored.scheduling++
  if (r.real) schedLatency.push(r.ms)
  const exp = c.expected.scheduling
  const pred = r.v
  // Same correction as the live pipeline (D54): day and time as spoken, for a start the model put in the future.
  const reported = pred ? parseIsoInTz(pred.start_iso, ctx.tz) : null
  const spokenDay = ctx.lines.slice(-4).some(l => prefilter(l.text, ctx.now, ctx.tz).day)
  const start = reported && (reported > ctx.now || spokenDay) ? anchorStart(reported, ctx.lines, t => prefilter(t, ctx.now, ctx.tz).day, ctx.tz, (y, mo, d, h, mi) => zonedTime(y, mo, d, h, mi, ctx.tz)) : reported
  // Decision rule from docs/07: a card needs proposed/agreed, confidence >= 0.75 and a start time.
  const predPositive = Boolean(pred && timeOnTable(ctx.lines) && (pred.status === 'proposed' || pred.status === 'agreed') && pred.confidence >= (ctx.lines.slice(-4).some(l => prefilter(l.text, ctx.now, ctx.tz).day) && ctx.lines.slice(-4).some(l => timesSaid(l.text).length > 0) ? SPOKEN_THRESHOLD : SCHEDULING_THRESHOLD) && start)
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

const agreeLatency: number[] = []
// ---- zero-touch agreement (D48): auto-resolve precision matters most (a wrong booking without a gesture) ----
let atp = 0
let afp = 0
let afn = 0
for (const c of sets.has('agreement') ? agreementCases : []) {
  if (stopped) break
  const base = ctxFor({ ...c, expected: { scheduling: { status: 'none', start_iso: null }, commitments: [] } })
  const options = c.card.options as CardOption[]
  const ctx: ConversationContext = { ...base, card: { slotLabel: c.card.slotLabel, options: options.map(o => ({ id: o.id, kind: o.kind, label: o.label, startIso: o.startAt })) } }
  const r = await timed(() =>
    llm.generate({ task: 'scheduling', tier: 'fast', system: SCHEDULING_LIVE_SYSTEM, user: schedulingUser(ctx), schema: ReportSchedulingLive, context: ctx, maxTokens: 600, timeoutMs: TIMEOUTS.fast }),
  )
  if (r.stop) break
  scored.agreement++
  if (r.real) agreeLatency.push(r.ms)
  const pred = r.v && quoteInTranscript(r.v.quote, ctx.lines) ? agreedOption(r.v, options, new Date(c.card.slotStart), ctx.tz, ctx.now, ctx.lines) : null
  const exp = c.expected
  if (pred && exp.auto_resolve) {
    // The right booking: the same offered option, or (new time) the same start.
    const predStart = pred.kind === 'option' ? pred.opt.startAt : pred.slot.toISOString()
    const same = exp.option_id ? pred.kind === 'option' && pred.opt.id === exp.option_id : Boolean(exp.start_iso && predStart && Date.parse(predStart) === Date.parse(exp.start_iso))
    if (same) atp++
    else {
      afp++
      afn++
      failures.push({ id: c.id, what: `auto-resolved to the wrong slot (${pred.kind === 'option' ? pred.opt.id : predStart})` })
    }
  } else if (pred) {
    afp++
    failures.push({ id: c.id, what: `auto-resolved but should wait for a tap (${r.v?.agreement_type} conf ${r.v?.confidence})` })
  } else if (exp.auto_resolve) {
    afn++
    failures.push({ id: c.id, what: `missed agreement: got ${r.v ? `${r.v.agreement_type} conf ${r.v.confidence}` : r.error ?? 'no result'}` })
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
for (const c of sets.has('commitments') ? [...commitCases, ...schedCases] : []) {
  if (stopped) break
  const ctx = ctxFor(c)
  const r = await timed(() =>
    llm.generate({ task: 'commitments', tier: 'fast', system: COMMITMENTS_SYSTEM, user: commitmentsUser(ctx, []), schema: ReportCommitments, context: ctx, maxTokens: 1200, timeoutMs: TIMEOUTS.fast }),
  )
  if (r.stop) break
  scored.commitments++
  if (r.real) commitLatency.push(r.ms)
  const merged = new Map<string, CommitmentItem>()
  for (const it of r.v?.items ?? []) {
    if (!quoteInTranscript(it.quote, ctx.lines)) continue
    const checked = reconcileCommitment(it, ctx) // same rule as production (D55)
    if (checked) mergeCommitment(merged, checked)
  }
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
  liveClaude: providerName === 'anthropic' && live,
  live,
  modelIds,
  date: new Date().toISOString().slice(0, 10),
  cases: { scheduling: schedCases.length, commitments: commitCases.length + schedCases.length, agreement: agreementCases.length },
  /** Cases actually scored in this run (a free-tier budget can stop a run; continue it later from the cache). */
  scored,
  incomplete: stopped,
  realCalls: realCalls(),
  cachedAnswers: llm instanceof EvalLlm ? llm.cached : 0,
  scheduling: {
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    startExactMatch: ratio(startOk, startChecked),
    statusAccuracy: ratio(statusOk, schedCases.length),
    tp,
    fp,
    fn,
  },
  autoResolve: {
    precision: ratio(atp, atp + afp),
    recall: ratio(atp, atp + afn),
    tp: atp,
    fp: afp,
    fn: afn,
    /** Real numbers need a live model run; FakeClaude only checks the harness (D48). */
    status: live ? (stopped || scored.agreement < agreementCases.length ? 'partial' : 'measured') : 'pending (FakeClaude harness check only)',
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
    agreementCall: { p50: percentile(agreeLatency, 50), p90: percentile(agreeLatency, 90) },
    commitmentsCall: { p50: percentile(commitLatency, 50), p90: percentile(commitLatency, 90) },
    note: 'Claude call latency only. End-of-utterance-to-card latency comes from live session logs ("scheduling card" totalMs).',
  },
  targets: { autoResolvePrecision: 0.95, autoResolveRecall: 0.7, schedulingPrecision: 0.9, schedulingRecall: 0.8, commitmentPrecision: 0.85, commitmentRecall: 0.85, directionAccuracy: 0.9 },
  failures,
}
writeFileSync(join(import.meta.dirname, 'results.json'), `${JSON.stringify(results, null, 2)}\n`)

const f = (v: number | null) => (v === null ? 'n/a' : v.toFixed(2))
console.log(`Eval provider: ${provider}  real calls: ${results.realCalls}, cached: ${results.cachedAnswers}${stopped ? `  STOPPED: ${stopped}` : ''}`)
console.log(`Scored: scheduling ${scored.scheduling}/${schedCases.length}, commitments ${scored.commitments}/${commitCases.length + schedCases.length}, agreement ${scored.agreement}/${agreementCases.length}\n`)
console.log('| Metric | Value | Target |')
console.log('|---|---|---|')
console.log(`| Scheduling precision (${schedCases.length} cases) | ${f(results.scheduling.precision)} | >= 0.90 |`)
console.log(`| Scheduling recall | ${f(results.scheduling.recall)} | >= 0.80 |`)
console.log(`| Start time exact match | ${f(results.scheduling.startExactMatch)} | - |`)
const pend = live ? '' : ' (pending)'
console.log(`| Auto-resolve precision (${agreementCases.length} cases)${pend} | ${f(results.autoResolve.precision)} | >= 0.95 |`)
console.log(`| Auto-resolve recall${pend} | ${f(results.autoResolve.recall)} | >= 0.70 |`)
console.log(`| Commitment precision (${commitCases.length + schedCases.length} cases) | ${f(results.commitments.precision)} | >= 0.85 |`)
console.log(`| Commitment recall | ${f(results.commitments.recall)} | >= 0.85 |`)
console.log(`| Direction accuracy | ${f(results.commitments.directionAccuracy)} | >= 0.90 |`)
console.log(`| Due date accuracy | ${f(results.commitments.dueAccuracy)} | - |`)
console.log(`| Scheduling call p50 / p90 (ms) | ${results.latencyMs.schedulingCall.p50} / ${results.latencyMs.schedulingCall.p90} | - |`)
console.log(`\n${failures.length} failure notes written to eval/results.json`)
