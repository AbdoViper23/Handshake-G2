import type { LiveSession } from './session.ts'

const KEEP_ENDED_MS = 10 * 60_000

/** In-memory live sessions (one server instance, docs/04). Ended sessions stay briefly so a reconnect gets the review. */
export class LiveRegistry {
  private readonly sessions = new Map<string, LiveSession>()

  add(s: LiveSession): void {
    this.sessions.set(s.id, s)
  }

  get(id: string): LiveSession | undefined {
    return this.sessions.get(id)
  }

  /** Called when a session ended; removes it after a while. */
  retire(s: LiveSession): void {
    setTimeout(() => {
      if (this.sessions.get(s.id) === s) {
        s.dispose()
        this.sessions.delete(s.id)
      }
    }, KEEP_ENDED_MS).unref()
  }

  remove(id: string): void {
    this.sessions.get(id)?.dispose()
    this.sessions.delete(id)
  }

  forUser(userId: string): LiveSession[] {
    return [...this.sessions.values()].filter(s => s.user.id === userId)
  }

  disposeAll(): void {
    for (const s of this.sessions.values()) s.dispose()
    this.sessions.clear()
  }
}
