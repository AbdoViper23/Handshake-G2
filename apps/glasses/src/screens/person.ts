import type { PersonRes, PromiseView } from '@handshake/shared'
import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import { ApiFailure } from '../net/api.ts'
import { firstName, keptParts, MODE, newsLine, PERSON, personAlts, promiseParts } from '../ui/copy.ts'
import { firstFit, fitKeepTail, fitWords } from '../ui/fit.ts'
import { COLOR, CURSOR, FRAME_W, INDENT, TEXT_W, type View } from '../ui/layout.ts'
import { Cursor, Screen } from './base.ts'

/** S6 PERSON: what you owe them and what they owe you, with your keep rate. Hold asks a question (S11). */
export class PersonScreen extends Screen {
  readonly name = 'person' as const
  private data: PersonRes | null = null
  private error: string | null = null
  private cursor = new Cursor()

  constructor(
    app: App,
    private readonly personId: string,
    /** Known name (from the promise that was tapped) so the title is right while loading. */
    private readonly knownName: string | null = null,
  ) {
    super(app)
  }

  private items(): PromiseView[] {
    return this.data ? [...this.data.youOwe.slice(0, 2), ...this.data.theyOwe.slice(0, 2)] : []
  }

  view(): View {
    const d = this.data
    const name = d ? personAlts(d.person) : this.knownName ? [firstName(this.knownName)] : [PERSON.loading]
    const title = firstFit(name, TEXT_W)
    if (!d) {
      const blocks: View['blocks'] = [
        { lines: [title] },
        { lines: [this.error ?? PERSON.loading], color: COLOR.secondary, capture: true },
      ]
      if (this.error) blocks.push({ lines: [PERSON.errorDetail], color: COLOR.secondary })
      return { header: [MODE.person], blocks, footer: PERSON.footer(null, 0, !this.error) }
    }
    const items = this.items()
    const first = firstName(d.person.displayName)
    const lines = items.map((p, i) => {
      const { head, tail } = promiseParts(p, d.person.id)
      return fitKeepTail(
        `${i === this.cursor.index ? CURSOR : INDENT}${head}`,
        tail || (p.direction === 'counterpart_owes' ? (p.canNudge ? PERSON.nudgeTail : PERSON.waiting) : ''),
        FRAME_W,
      )
    })
    const sel = items[this.cursor.index]
    return {
      header: [MODE.person],
      blocks: [
        { lines: [title] },
        lines.length ? { lines, frame: true } : { lines: [PERSON.nothingWith(first)], capture: true },
        { lines: [...this.keptLine(d), PERSON.keptRate(d.kept, d.total, first)], color: COLOR.secondary, rows: 2 },
      ],
      footer: PERSON.footer(
        sel ? (sel.direction === 'user_owes' ? 'follow up' : sel.canNudge ? 'nudge' : 'details') : null,
        items.length,
      ),
    }
  }

  /** The latest kept promise with its evidence (D47): "Kept: Acme pricing | your email, Nov 18". */
  private keptLine(d: PersonRes): string[] {
    // D49: a receipt answer from them comes first ("Omar confirmed the agreement").
    const news = d.receiptNews?.[0]
    if (news) return [fitWords(newsLine(news), TEXT_W)]
    const k = d.keptItems?.[0]
    if (!k) return []
    const { head, tail } = keptParts(k)
    return [fitKeepTail(head, tail, TEXT_W)]
  }

  override async onEnter(): Promise<void> {
    try {
      this.data = await this.app.api.person(this.personId)
      this.cursor.set(this.items().length, this.cursor.index)
      this.error = null
    } catch (e) {
      this.error = e instanceof ApiFailure ? e.lens : 'Could not load.'
    }
    if (this.app.top() === this) await this.app.render()
  }

  override async onInput(i: Input): Promise<void> {
    if (i.type === 'double') return this.app.back()
    if (i.type === 'up') this.cursor.up()
    else if (i.type === 'down') this.cursor.down()
    else if (i.type === 'tap') {
      const p = this.items()[this.cursor.index]
      if (p?.direction === 'user_owes') {
        const { CloseScreen } = await import('./close.ts')
        this.app.push(new CloseScreen(this.app, p))
      } else if (p?.canNudge) {
        // D49: a late promise they owe: a polite reminder in the same thread, hold + 2 s undo like Close.
        const { CloseScreen } = await import('./close.ts')
        this.app.push(new CloseScreen(this.app, p, 'nudge'))
      } else if (p) {
        const msg = PERSON.pending(firstName(p.personName), p.object)
        this.app.showStatus(`${msg.title}\n${msg.detail}`, MODE.waiting)
      }
      return
    } else return
    await this.app.render()
  }

  override async onHoldArmed(): Promise<void> {
    const { AskScreen } = await import('./ask.ts')
    this.app.push(new AskScreen(this.app, this.personId))
  }
}
