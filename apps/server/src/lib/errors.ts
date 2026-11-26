import { AI_LIMIT } from '../ai/llm.ts'

/** Typed error with an HTTP status and a short lens-safe fallback line (CLAUDE.md conventions). */
export class AppError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
    readonly lens: string,
  ) {
    super(message)
  }
}

export const Errors = {
  unauthorized: () => new AppError('unauthorized', 401, 'Missing or invalid device token', 'Not linked. Relink your account.'),
  forbidden: (what: string) => new AppError('forbidden', 403, `Not allowed: ${what}`, 'Not allowed.'),
  notFound: (what: string) => new AppError('not_found', 404, `${what} not found`, 'Not found.'),
  badRequest: (msg: string) => new AppError('bad_request', 400, msg, 'Something went wrong. Try again.'),
  rateLimited: () => new AppError('rate_limited', 429, 'Too many attempts', 'Too many tries. Wait a minute.'),
  googleExpired: (linkLabel: string) =>
    new AppError('google_expired', 401, 'Google refresh token invalid', `Google link expired. Relink at ${linkLabel}`),
  calendarDown: () => new AppError('calendar_unavailable', 502, 'Calendar request failed', 'Could not reach calendar. Not booked.'),
  gmailDown: () => new AppError('gmail_unavailable', 502, 'Gmail request failed', 'Could not reach Gmail. Not sent.'),
  driveDown: () => new AppError('drive_unavailable', 502, 'Drive request failed', 'Could not reach Drive.'),
  aiDown: () => new AppError('ai_unavailable', 502, 'Claude request failed', 'AI is busy. Nothing was saved.'),
  aiLimited: () => new AppError('ai_rate_limited', 429, 'LLM provider rate limit', AI_LIMIT.ask),
  sttDown: () => new AppError('stt_unavailable', 502, 'Transcription failed', 'Transcription failed. Not saved.'),
  notConfigured: (what: string) => new AppError('not_configured', 503, `${what} is not configured`, `${what} not set up on server.`),
}

/** Runs `fn` with a timeout. Rejects with `onTimeout()` when it expires. */
export async function withTimeout<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>, onTimeout: () => Error): Promise<T> {
  const ctrl = new AbortController()
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort()
      reject(onTimeout())
    }, ms)
  })
  try {
    return await Promise.race([fn(ctrl.signal), timeout])
  } finally {
    clearTimeout(timer)
  }
}
