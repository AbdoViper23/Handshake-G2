import type { HomeRes, PromiseView, ReceiptNews } from '@handshake/shared'
import type { Input } from '../input.ts'
import { ApiFailure } from '../net/api.ts'
import { firstName, HOME, keptParts, MODE, newsLine, personAlts, promiseParts } from '../ui/copy.ts'
import { firstFit, fitKeepTail, fitWords } from '../ui/fit.ts'
import { COLOR, CURSOR, INDENT, TEXT_W, type Block, type View } from '../ui/layout.ts'
import { Cursor, Screen, type HoldResult } from './base.ts'

const REFRESH_MS = 60_000
const SOON_MIN = 60

type Item = { kind: 'promise'; p: PromiseView } | { kind: 'listen' } | { kind: 'fix'; n: ReceiptNews }

/** S1 HOME (root). Variant A when a meeting is on or soon (its loops first), else variant B. Cached data first. */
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
    // D49: a fix to your side waits for your tap, so it is the first thing to choose (one loop fewer then).
    const fix = (this.data?.receiptNews ?? []).find(n => n.needsAccept)
    const head: Item[] = fix ? [{ kind: 'fix', n: fix }] : []
    const loops = (this.data?.loops ?? []).slice(0, fix ? 2 : 3).map(p => ({ kind: 'promise' as const, p }))
    const listen: Item = { kind: 'listen' }
    return this.data?.nextMeeting ? [...head, ...loops, listen] : [...head, listen, ...loops]
  }

  /** "Now with Omar (Acme)", "Omar (Acme) in 10 min", "Omar (Acme) at 4:30 PM". */
  private meetingTitle(d: HomeRes): string {
    const nm = d.nextMeeting
    if (!nm) return d.loops.length > 0 || d.recentlyKept.length > 0 ? HOME.noMeeting : HOME.allClear
    const whos = nm.person ? personAlts(nm.person) : [nm.title]
    const min = Math.round((Date.parse(nm.startAt) - Date.parse(d.now)) / 60_000)
    const make = (who: string) =>
      nm.inProgress || min <= 0
        ? HOME.now(who)
        : min <= SOON_MIN
          ? HOME.inMin(who, min)
          : HOME.at(who, nm.startLabel)
    return firstFit(whos.map(make), TEXT_W)
  }

  private line(it: Item, selected: boolean): string {
    const prefix = selected ? CURSOR : INDENT
    if (it.kind === 'listen') return `${prefix}${HOME.listen}`
    if (it.kind === 'fix') return fitWords(`${prefix}${newsLine(it.n)}`, TEXT_W)
    const { head, tail } = promiseParts(it.p, this.data?.nextMeeting?.person?.id ?? null)
    return fitKeepTail(`${prefix}${head}`, tail, TEXT_W)
  }

  private context(d: HomeRes): string[] {
    const out: string[] = []
    // D49: "Omar confirmed the agreement" / "Omar changed: intro next week" (one already on the list is not repeated).
    const news = (d.receiptNews ?? []).find(n => !n.needsAccept)
    if (news) out.push(newsLine(news))
    const kept = d.recentlyKept[0]
    if (kept) {
      const { head, tail } = keptParts(kept)
      out.push(fitKeepTail(head, tail, TEXT_W))
    }
    const nm = d.nextMeeting
    if (nm) {
      if (nm.person && d.loops.length > 0)
        out.push(HOME.openWith(d.loops.length, firstName(nm.person.displayName)))
    } else if (
      d.loops.length === 0 &&
      d.recentlyKept.length === 0 &&
      d.counts.dueToday + d.counts.owedToYou === 0
    ) {
      out.push(HOME.emptyDetail, HOME.emptyHint)
    } else {
      out.push(
        HOME.counts(d.counts.dueToday, d.counts.owedToYou, d.counts.keptThisWeek, d.counts.totalThisWeek),
      )
    }
    if (this.offline) out.unshift(HOME.offline)
    return out.slice(0, 2).map(l => fitWords(l, TEXT_W))
  }

  view(): View {
    const d = this.data
    const items = this.items()
    this.cursor.set(items.length, this.cursor.index)
    const header = [MODE.app, ...(this.offline ? [MODE.offline] : []), d?.nowLabel ?? '']
    const list = items.map((it, i) => this.line(it, i === this.cursor.index))
    const title = this.app.starting ? HOME.starting : d ? this.meetingTitle(d) : HOME.loading
    const blocks: Block[] = [{ lines: [title] }, { lines: list, capture: true, rows: 4 }]
    if (d) blocks.push({ lines: this.context(d), color: COLOR.secondary, rows: 2 })
    else if (this.offline) blocks.push({ lines: [HOME.offline], color: COLOR.secondary, rows: 2 })
    const sel = items[this.cursor.index]
    const tap =
      !sel || sel.kind === 'listen'
        ? 'listen'
        : sel.kind === 'fix'
          ? 'review'
          : sel.p.direction === 'user_owes'
            ? 'follow up'
            : 'details'
    return { header, blocks, footer: HOME.footer(tap, items.length) }
  }

  private selected(): Item | undefined {
    return this.items()[this.cursor.index]
  }

  override async onEnter(): Promise<void> {
    await this.refresh(true)
    if (this.timer === null) this.timer = this.app.env.setInterval(() => void this.refresh(), REFRESH_MS)
  }

  override onExit(): void {
    if (this.timer !== null) this.app.env.clearInterval(this.timer)
    this.timer = null
  }

  /** `announce`: the app just opened or came back, so a promise the verifier closed gets its Kept toast (D47). */
  async refresh(announce = false): Promise<void> {
    if (!this.app.token) return
    try {
      const h = await this.app.api.home()
      this.app.lastHome = h
      this.app.demo = h.demo
      this.offline = false
      await this.app.store.setLastHome(h)
      if (announce && this.app.top() === this && (await this.app.announceKept(h))) return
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
      if (it.kind === 'fix') {
        const { FixScreen } = await import('./fix.ts')
        this.app.push(new FixScreen(this.app, it.n))
        return
      }
      if (it.p.direction === 'user_owes') {
        const { CloseScreen } = await import('./close.ts')
        this.app.push(new CloseScreen(this.app, it.p))
      } else {
        const { PersonScreen } = await import('./person.ts')
        this.app.push(new PersonScreen(this.app, it.p.personId, it.p.personName))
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
