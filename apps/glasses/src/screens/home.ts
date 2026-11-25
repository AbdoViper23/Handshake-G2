import type { HomeRes, PromiseView } from '@handshake/shared'
import type { Input } from '../input.ts'
import { ApiFailure, OFFLINE_LENS } from '../net/api.ts'
import type { View } from '../ui/layout.ts'
import { withCursor } from '../ui/layout.ts'
import { firstName, personLabel, promiseLine } from '../ui/format.ts'
import { Cursor, Screen, type HoldResult } from './base.ts'

const REFRESH_MS = 60_000

type Item = { kind: 'promise'; p: PromiseView } | { kind: 'listen' }

/** S1 HOME (root). Variant A when a meeting starts within 60 min, else variant B. Renders cached data first. */
export class HomeScreen extends Screen {
  readonly name = 'home' as const
  private cursor = new Cursor()
  private offline = false
  private timer: unknown = null

  private get data(): HomeRes | null {
    return this.app.lastHome
  }

  /** Variant A: open loops first, then "Start listening". Variant B: "Start listening" first (docs/03 S1). */
  private items(): Item[] {
    const loops = (this.data?.loops ?? []).slice(0, 3).map(p => ({ kind: 'promise' as const, p }))
    const listen: Item = { kind: 'listen' }
    return this.data?.nextMeeting ? [...loops, listen] : [listen, ...loops]
  }

  view(): View {
    const d = this.data
    const items = this.items()
    this.cursor.set(items.length, this.cursor.index)
    const lines = withCursor(
      items.map(it => (it.kind === 'listen' ? 'Start listening' : promiseLine(it.p))),
      this.cursor.index,
    )
    const body: string[] = []
    const kept = (d?.recentlyKept ?? []).slice(0, 1).map(k => `${firstName(k.personName)} kept: ${k.object}`)
    if (d?.nextMeeting) {
      const nm = d.nextMeeting
      const who = nm.person ? personLabel(nm.person) : nm.title
      body.push(`${nm.inProgress ? 'NOW' : 'NEXT'} ${nm.startLabel} - ${who}`, ...lines, ...kept)
      if (d.counts.openLoopsToday > 0) body.push(`${d.counts.openLoopsToday} open loops today`)
    } else {
      body.push(...lines, ...kept)
      if (d) {
        body.push(`Due today: ${d.counts.dueToday} - Owed to you: ${d.counts.owedToYou}`)
        body.push(`Kept this week: ${d.counts.keptThisWeek}/${d.counts.totalThisWeek}`)
      }
    }
    if (this.offline) body.push(OFFLINE_LENS)
    const footer = d?.nextMeeting ? 'Tap: open | Hold: note | 2x: exit' : 'Tap: listen | Hold: note | 2x: exit'
    return { header: ['HANDSHAKE', d?.nowLabel ?? ''], body, footer }
  }

  private selected(): Item | undefined {
    return this.items()[this.cursor.index]
  }

  override async onEnter(): Promise<void> {
    await this.refresh()
    if (this.timer === null) this.timer = this.app.env.setInterval(() => void this.refresh(), REFRESH_MS)
  }

  override onExit(): void {
    if (this.timer !== null) this.app.env.clearInterval(this.timer)
    this.timer = null
  }

  async refresh(): Promise<void> {
    if (!this.app.token) return
    try {
      const h = await this.app.api.home()
      this.app.lastHome = h
      this.app.demo = h.demo
      this.offline = false
      await this.app.store.setLastHome(h)
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 401) {
        await this.app.unlink()
        return
      }
      this.offline = true
    }
    if (this.app.top() === this) await this.app.render()
  }

  override async onInput(i: Input): Promise<void> {
    if (i.type === 'up') this.cursor.up()
    else if (i.type === 'down') this.cursor.down()
    else if (i.type === 'tap') {
      const it = this.selected()
      if (!it) return
      if (it.kind === 'listen') return this.app.startSession()
      if (it.p.direction === 'user_owes') {
        const { CloseScreen } = await import('./close.ts')
        this.app.push(new CloseScreen(this.app, it.p))
      } else {
        const { PersonScreen } = await import('./person.ts')
        this.app.push(new PersonScreen(this.app, it.p.personId))
      }
      return
    } else return
    await this.app.render()
  }

  override async onHoldArmed(): Promise<void> {
    const { NoteScreen } = await import('./note.ts')
    this.app.push(new NoteScreen(this.app, { viaMenu: false }))
  }

  override onHoldEnd(_r: HoldResult): void {}
}
