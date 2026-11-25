import type { PersonRes, PromiseView } from '@handshake/shared'
import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import { ApiFailure } from '../net/api.ts'
import type { View } from '../ui/layout.ts'
import { firstName } from '../ui/format.ts'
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
  ) {
    super(app)
  }

  private items(): PromiseView[] {
    return this.data ? [...this.data.youOwe.slice(0, 2), ...this.data.theyOwe.slice(0, 2)] : []
  }

  view(): View {
    const d = this.data
    if (!d) return { header: ['PERSON'], body: [this.error ?? 'Loading...'], footer: '2x: back' }
    const header = [firstName(d.person.displayName).toUpperCase(), d.person.company ?? '', `kept ${d.kept}/${d.total}`]
    const sel = this.items()[this.cursor.index]
    const line = (p: PromiseView) => `${p === sel ? '> ' : '  '}${p.object}${p.dueLabel ? ` - ${p.dueLabel}` : ' - pending'}`
    const body = ['YOU OWE', ...(d.youOwe.length ? d.youOwe.slice(0, 2).map(line) : ['  nothing open'])]
    body.push('THEY OWE', ...(d.theyOwe.length ? d.theyOwe.slice(0, 2).map(line) : ['  nothing open']))
    return { header, body, footer: 'Tap: act | Hold: ask | 2x: back' }
  }

  override async onEnter(): Promise<void> {
    try {
      this.data = await this.app.api.person(this.personId)
      this.cursor.set(this.items().length, this.cursor.index)
    } catch (e) {
      this.error = e instanceof ApiFailure ? e.lens : 'Could not load. Try again.'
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
      } else if (p) {
        this.app.showStatus(`${firstName(p.personName)} owes: ${p.object}\nPending. Gmail is checked every 5 min.`)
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

