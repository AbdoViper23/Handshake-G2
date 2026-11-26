import type { z } from 'zod'
import {
  ApiError as ApiErrorBody,
  AskRes,
  ClosePrepareRes,
  CloseSendRes,
  DemoAdvanceRes,
  DemoReceiptLinkRes,
  DemoSessionRes,
  HealthRes,
  HomeRes,
  NudgeSendRes,
  OkRes,
  PairStartRes,
  PairStatusRes,
  PersonRes,
  ReceiptDecisionRes,
  RecentPeopleRes,
  ReviewRes,
  SessionCommitRes,
  SessionStartRes,
  VerifyRunRes,
  type CommitDecision,
} from '@handshake/shared'

export const API_TIMEOUT_MS = 8000

/** Failure with a lens-ready line (CLAUDE.md: every external call has a typed error and a fallback string). */
export class ApiFailure extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly lens: string,
  ) {
    super(`${code} (${status})`)
  }
}

export const OFFLINE_LENS = 'Offline. Showing saved data.'

export class Api {
  constructor(
    private readonly baseUrl: string,
    private readonly token: () => string | null,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
    private readonly timeoutMs = API_TIMEOUT_MS,
  ) {}

  private async req<T>(
    method: string,
    path: string,
    schema: z.ZodType<T>,
    body?: unknown,
    timeoutMs = this.timeoutMs,
  ): Promise<T> {
    const headers: Record<string, string> = {}
    const t = this.token()
    if (t) headers.authorization = `Bearer ${t}`
    let payload: BodyInit | undefined
    if (body instanceof Uint8Array) {
      headers['content-type'] = 'application/octet-stream'
      payload = body as unknown as BodyInit
    } else if (body !== undefined) {
      headers['content-type'] = 'application/json'
      payload = JSON.stringify(body)
    }
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    let res: Response
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: payload,
        signal: ctrl.signal,
      })
    } catch (e) {
      const aborted = (e as Error).name === 'AbortError'
      throw new ApiFailure(
        aborted ? 'timeout' : 'offline',
        0,
        aborted ? 'Server slow. Nothing changed.' : OFFLINE_LENS,
      )
    } finally {
      clearTimeout(timer)
    }
    const json: unknown = await res.json().catch(() => null)
    if (!res.ok) {
      const parsed = ApiErrorBody.safeParse(json)
      if (parsed.success) throw new ApiFailure(parsed.data.error.code, res.status, parsed.data.error.lens)
      throw new ApiFailure('http_error', res.status, 'Server error. Nothing changed.')
    }
    const parsed = schema.safeParse(json)
    if (!parsed.success) throw new ApiFailure('bad_response', res.status, 'Server error. Nothing changed.')
    return parsed.data
  }

  /** GET /healthz with its own timeout: the cold-start probe (D44). */
  health = (timeoutMs: number) => this.req('GET', '/healthz', HealthRes, undefined, timeoutMs)
  pairStart = () => this.req('POST', '/v1/pair/start', PairStartRes)
  pairStatus = (pairId: string) =>
    this.req('GET', `/v1/pair/status?pairId=${encodeURIComponent(pairId)}`, PairStatusRes)
  demoSession = () => this.req('POST', '/v1/demo/session', DemoSessionRes)
  demoAdvance = (days: number) => this.req('POST', '/v1/demo/advance', DemoAdvanceRes, { days })
  demoInjectEmail = (m: { from: string; subject: string; snippet: string }) =>
    this.req('POST', '/v1/demo/inject-email', OkRes, m)
  demoReset = () => this.req('POST', '/v1/demo/reset', OkRes)
  demoReceiptLink = () => this.req('GET', '/v1/demo/receipt-link', DemoReceiptLinkRes)
  /** Home waits longer: its first call after a quiet period may open Google connections (D54). */
  home = () => this.req('GET', '/v1/home', HomeRes, undefined, 15_000)
  person = (id: string) => this.req('GET', `/v1/people/${encodeURIComponent(id)}`, PersonRes)
  recentPeople = () => this.req('GET', '/v1/people/recent', RecentPeopleRes)
  startSession = (counterpartHint?: string) =>
    this.req('POST', '/v1/sessions', SessionStartRes, counterpartHint ? { counterpartHint } : {})
  review = (sessionId: string) =>
    this.req('GET', `/v1/sessions/${encodeURIComponent(sessionId)}/review`, ReviewRes)
  commit = (sessionId: string, decisions: CommitDecision[]) =>
    this.req(
      'POST',
      `/v1/sessions/${encodeURIComponent(sessionId)}/commit`,
      SessionCommitRes,
      { decisions },
      20_000,
    )
  discard = (sessionId: string) =>
    this.req('POST', `/v1/sessions/${encodeURIComponent(sessionId)}/discard`, OkRes)
  note = (pcm: Uint8Array) => this.req('POST', '/v1/notes', ReviewRes, pcm, 30_000)
  closePrepare = (promiseId: string, fileId?: string | null) =>
    this.req(
      'POST',
      `/v1/promises/${encodeURIComponent(promiseId)}/close/prepare`,
      ClosePrepareRes,
      { fileId: fileId ?? null },
      25_000,
    )
  closeSend = (promiseId: string, draftId: string) =>
    this.req(
      'POST',
      `/v1/promises/${encodeURIComponent(promiseId)}/close/send`,
      CloseSendRes,
      { draftId },
      15_000,
    )
  /** D49 Nudge: prepare (draft) and send; cancel is closeCancel. */
  nudgePrepare = (promiseId: string) =>
    this.req('POST', `/v1/promises/${encodeURIComponent(promiseId)}/nudge/prepare`, ClosePrepareRes, {}, 25_000)
  nudgeSend = (promiseId: string, draftId: string) =>
    this.req('POST', `/v1/promises/${encodeURIComponent(promiseId)}/nudge/send`, NudgeSendRes, { draftId }, 15_000)
  /** D49: accept or decline a counterpart's fix to your side of a receipt. */
  decideFix = (itemId: string, accept: boolean) =>
    this.req('POST', `/v1/receipt-items/${encodeURIComponent(itemId)}/${accept ? 'accept' : 'decline'}`, ReceiptDecisionRes, {})
  closeCancel = (promiseId: string, draftId: string) =>
    this.req('POST', `/v1/promises/${encodeURIComponent(promiseId)}/close/cancel`, OkRes, { draftId })
  ask = (question: string, personId?: string) =>
    this.req('POST', '/v1/ask', AskRes, { question, personId }, 20_000)
  askAudio = (pcm: Uint8Array, personId?: string) =>
    this.req(
      'POST',
      `/v1/ask/audio${personId ? `?personId=${encodeURIComponent(personId)}` : ''}`,
      AskRes,
      pcm,
      30_000,
    )
  verifyRun = () => this.req('POST', '/v1/verify/run', VerifyRunRes, undefined, 30_000)
  unlink = () => this.req('POST', '/v1/unlink', OkRes)
}
