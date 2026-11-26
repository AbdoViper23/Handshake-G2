import type { ReceiptNews } from '@handshake/shared'
import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import { ApiFailure } from '../net/api.ts'
import { firstName, MODE, RECEIPT } from '../ui/copy.ts'
import { wrap } from '../ui/fit.ts'
import { COLOR, TEXT_W, type View } from '../ui/layout.ts'
import { Screen } from './base.ts'
import { StatusScreen, ToastScreen } from './status.ts'

/**
 * D49: the counterpart fixed one of your promises (or the meeting) on their receipt page. The ledger changes only
 * when you tap to accept here; 2x keeps yours. Either way the lens says what happened.
 */
export class FixScreen extends Screen {
  readonly name = 'status' as const
  private busy = false

  constructor(
    app: App,
    private readonly news: ReceiptNews,
  ) {
    super(app)
  }

  view(): View {
    const n = this.news
    const first = firstName(n.personName)
    return {
      header: [MODE.change],
      blocks: [
        { lines: [this.busy ? RECEIPT.deciding : RECEIPT.acceptTitle(first)] },
        { lines: wrap(RECEIPT.was(n.was ?? ''), 2, TEXT_W), color: COLOR.secondary },
        { lines: wrap(RECEIPT.now(n.fix ?? ''), 2, TEXT_W), frame: true, capture: true },
        { lines: [RECEIPT.ledgerNote], color: COLOR.hint },
      ],
      footer: this.busy ? RECEIPT.workingFooter : RECEIPT.acceptFooter,
    }
  }

  override async onInput(i: Input): Promise<void> {
    if (this.busy || (i.type !== 'tap' && i.type !== 'double')) return
    this.busy = true
    await this.app.render()
    const accept = i.type === 'tap'
    try {
      const r = await this.app.api.decideFix(this.news.id, accept)
      this.app.replace(this, new ToastScreen(this.app, [accept ? MODE.updated : MODE.noChange], [r.text], () => this.app.goHome(), 2500))
    } catch (e) {
      this.app.replace(this, new StatusScreen(this.app, e instanceof ApiFailure ? e.lens : 'Not changed. Try again.'))
    }
  }
}
