import type { LiveServerMsg, Person } from '@handshake/shared'
import type { Input } from '../input.ts'
import { COLOR, type View } from '../ui/layout.ts'
import { withCursor } from '../ui/layout.ts'
import { clock, personLabel, plural } from '../ui/format.ts'
import { Cursor, Screen } from './base.ts'

/** S2 LIVE: REC timer, transcript tail, counters. Tap ends the session. "Who?" picker when no counterpart. */
export class LiveScreen extends Screen {
  readonly name = 'live' as const
  private timer: unknown = null
  private recent: Person[] = []
  private picker = new Cursor()

  view(): View {
    const live = this.app.live
    if (!live) return { header: ['REC'], body: ['Session ended.'], footer: 'Tap: home' }
    const header = [`REC ${clock(this.app.env.now() - live.startedAt)}`, personLabel(live.counterpart)]
    if (live.ending) return { header, body: ['Finishing...', 'Building your review.'], footer: '' }
    const body: string[] = []
    if (!live.counterpart && this.recent.length > 0) {
      body.push('Who are you with?')
      body.push(...withCursor(this.recent.map(p => personLabel(p)).slice(0, 4), this.picker.index))
      return { header, body, footer: 'Tap: pick | Swipe: next | Menu: end' }
    }
    body.push(live.tail ? `...${live.tail.slice(-60)}` : 'Listening...')
    body.push(`Caught: ${plural(live.counts.meetings, 'meeting')} - ${plural(live.counts.promises, 'promise')}`)
    if (live.status) body.push(live.status)
    return { header, body, footer: 'Tap: end session', bodyColor: COLOR.primary }
  }

  override async onEnter(): Promise<void> {
    if (this.timer === null) this.timer = this.app.env.setInterval(() => void this.app.render(), 1000)
    if (this.app.live && !this.app.live.counterpart) {
      try {
        this.recent = (await this.app.api.recentPeople()).people.slice(0, 4)
        this.picker.set(this.recent.length)
        await this.app.render()
      } catch {
        this.recent = []
      }
    }
  }

  override onExit(): void {
    if (this.timer !== null) this.app.env.clearInterval(this.timer)
    this.timer = null
  }

  override onLive(_msg: LiveServerMsg): void {}

  override async onInput(i: Input): Promise<void> {
    const live = this.app.live
    if (!live) {
      if (i.type === 'tap') this.app.goHome()
      return
    }
    if (!live.counterpart && this.recent.length > 0) {
      if (i.type === 'up') this.picker.up()
      else if (i.type === 'down') this.picker.down()
      else if (i.type === 'tap') {
        const p = this.recent[this.picker.index]
        if (p) live.setCounterpart(p)
      } else return
      await this.app.render()
      return
    }
    // Double tap is ignored here: going "back" would hide a running recording (REC must stay visible).
    if (i.type === 'tap') live.end()
  }
}
