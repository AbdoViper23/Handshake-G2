import type { LiveServerMsg, Person } from '@handshake/shared'
import type { Input } from '../input.ts'
import { CAUGHT_MS } from '../live-controller.ts'
import { LIVE, MODE, personAlts, rec } from '../ui/copy.ts'
import { fitWords, tailWords } from '../ui/fit.ts'
import { COLOR, TEXT_W, withCursor, type View } from '../ui/layout.ts'
import { clock } from '../ui/format.ts'
import { Cursor, Screen } from './base.ts'

/**
 * S2 LIVE: REC timer (1 Hz), one status line (listening, checking calendar, caught, reconnecting), the last words
 * heard (dim) and what has been caught. Tap ends the session. "Who?" picker when there is no counterpart.
 */
export class LiveScreen extends Screen {
  readonly name = 'live' as const
  private timer: unknown = null
  private recent: Person[] = []
  private picker = new Cursor()

  private pickerItems(): string[] {
    return [...this.recent.map(p => personAlts(p)[0]!), LIVE.someoneElse]
  }

  view(): View {
    const live = this.app.live
    if (!live) return { header: [MODE.app], blocks: [{ lines: [LIVE.ended] }], footer: LIVE.endedFooter }
    const who = personAlts(live.counterpart)
    if (live.ending) {
      return {
        header: [MODE.saving, who],
        blocks: [{ lines: [LIVE.endingTitle] }, { lines: [LIVE.endingDetail], color: COLOR.secondary }],
        footer: LIVE.endingFooter,
      }
    }
    const header = [rec(clock(this.app.env.now() - live.startedAt)), who]
    if (!live.counterpart && this.recent.length > 0) {
      return {
        header,
        blocks: [
          { lines: [LIVE.whoTitle] },
          { lines: withCursor(this.pickerItems(), this.picker.index), frame: true },
        ],
        footer: LIVE.whoFooter,
      }
    }
    const caught =
      live.caught && this.app.env.now() - live.caught.at < CAUGHT_MS ? LIVE.caught(live.caught.text) : null
    const status = live.status ?? live.checking ?? caught ?? LIVE.listening
    const heard = live.tail ? tailWords(`"${live.tail}"`, 2, TEXT_W) : [LIVE.hint]
    const counts = LIVE.counts(live.counts.meetings, live.counts.promises)
    return {
      header,
      blocks: [
        { lines: [fitWords(status, TEXT_W)], color: COLOR.primary },
        { lines: heard, color: COLOR.secondary, rows: 2, capture: true },
        { lines: [counts ? `${counts} caught` : LIVE.nothingYet], color: COLOR.secondary },
      ],
      footer: LIVE.footer,
    }
  }

  override async onEnter(): Promise<void> {
    // 1 Hz: only the header (REC timer) and an expiring "Caught" line change, so these are in-place upgrades.
    if (this.timer === null) this.timer = this.app.env.setInterval(() => void this.app.render(), 1000)
    if (this.app.live && !this.app.live.counterpart) {
      try {
        this.recent = (await this.app.api.recentPeople()).people.slice(0, 4)
        this.picker.set(this.recent.length + 1)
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
        else this.recent = [] // "Someone else": keep listening without a name
      } else return
      await this.app.render()
      return
    }
    // Double tap is ignored here: going "back" would hide a running recording (REC must stay visible).
    if (i.type === 'tap') live.end()
  }
}
