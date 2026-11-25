import type { Input } from '../input.ts'
import { MODE, ONBOARD } from '../ui/copy.ts'
import { wrap } from '../ui/fit.ts'
import { COLOR, TEXT_W, type View } from '../ui/layout.ts'
import { Screen } from './base.ts'

/** First run (after pairing or entering demo mode): 3 cards, tap = next, double tap = skip. Shown once. */
export class OnboardingScreen extends Screen {
  readonly name = 'onboarding' as const
  private card = 0

  view(): View {
    const n = ONBOARD.count
    const header = [MODE.welcome, `${this.card + 1} of ${n}`]
    const footer = ONBOARD.footer(this.card === n - 1)
    const text = (title: string, body: string): View => ({
      header,
      blocks: [{ lines: [title] }, { lines: wrap(body, 4, TEXT_W), color: COLOR.secondary, rows: 4 }],
      footer,
    })
    if (this.card === 0) return text(ONBOARD.intro.title, ONBOARD.intro.body)
    if (this.card === 1)
      return {
        header,
        blocks: [{ lines: [ONBOARD.gestures.title] }, { lines: ONBOARD.gestures.lines, frame: true }],
        footer,
      }
    return text(ONBOARD.tryIt.title, this.app.demo ? ONBOARD.tryIt.demo : ONBOARD.tryIt.live)
  }

  override async onInput(i: Input): Promise<void> {
    if (i.type === 'double') return this.done()
    if (i.type !== 'tap') return
    if (this.card < ONBOARD.count - 1) {
      this.card++
      await this.app.render()
    } else await this.done()
  }

  private async done(): Promise<void> {
    await this.app.store.setOnboarded(true)
    this.app.back()
  }
}
