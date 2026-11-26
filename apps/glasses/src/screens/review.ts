import type { Person, ReviewItem, SessionCommitRes } from '@handshake/shared'
import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import { HOLD_CONFIRM_MS } from '../input.ts'
import { firstName, MODE, personAlts, REVIEW, reviewLabel } from '../ui/copy.ts'
import { fitKeepTail, fitWords } from '../ui/fit.ts'
import { COLOR, CURSOR, FRAME_W, INDENT, TEXT_W, type View } from '../ui/layout.ts'
import { MENU } from '../ui/menu.ts'
import { Cursor, Screen, type HoldResult } from './base.ts'
import { ToastScreen } from './status.ts'

interface Row {
  item: ReviewItem
  keep: boolean
  direction: 'user_owes' | 'counterpart_owes' | null
}

/** S5 REVIEW: tap toggles keep/drop, swipe moves, menu "Flip owner" flips direction, hold >= 600 ms saves. */
export class ReviewScreen extends Screen {
  readonly name = 'review' as const
  private readonly rows: Row[]
  private cursor = new Cursor()
  private saving = false
  private error: string | null = null
  private holding = false

  constructor(
    app: App,
    private readonly sessionId: string,
    private readonly counterpart: Person | null,
    items: ReviewItem[],
    notice: string | null = null,
    /** Quick Note: what was heard, shown under the list. */
    private readonly heard: string | null = null,
  ) {
    super(app)
    this.error = notice
    // At most 5 items, plus the receipt row (D49), which is always last.
    const receipt = items.find(i => i.kind === 'receipt')
    this.rows = [...items.filter(i => i.kind !== 'receipt').slice(0, 5), ...(receipt ? [receipt] : [])]
      .map(item => ({ item, keep: item.keep, direction: item.kind === 'promise' ? item.direction : null }))
    this.cursor.set(this.rows.length)
  }

  private line(r: Row, selected: boolean): string {
    const { head, tail } = reviewLabel(r.item, r.direction, this.counterpart)
    return fitKeepTail(`${selected ? CURSOR : INDENT}${REVIEW.check(r.keep)}${head}`, tail, FRAME_W)
  }

  private context(): string {
    if (this.heard) return fitWords(REVIEW.heard(this.heard), TEXT_W)
    const sel = this.rows[this.cursor.index]
    if (sel?.direction && sel.item.uncertain) return REVIEW.flipHint
    const receipt = this.rows.find(r => r.item.kind === 'receipt' && r.keep)?.item
    const receiptLine = receipt?.kind === 'receipt' ? fitWords(REVIEW.receiptOn(firstName(receipt.toName)), TEXT_W) : null
    const invites = this.rows.filter(r => r.keep && r.item.kind === 'meeting' && r.item.sendInvite).length
    if (sel?.item.kind === 'receipt' && receiptLine) return receiptLine
    if (invites > 0) return REVIEW.invites(invites, this.counterpart ? firstName(this.counterpart.displayName) : null)
    return receiptLine ?? REVIEW.nothingSent
  }

  view(): View {
    const header = [MODE.review, personAlts(this.counterpart)]
    if (this.rows.length === 0) {
      return {
        header: [MODE.review],
        blocks: [
          { lines: [REVIEW.emptyTitle] },
          { lines: [REVIEW.emptyDetail], color: COLOR.secondary, capture: true },
        ],
        footer: REVIEW.emptyFooter,
      }
    }
    // "Save k of n?" counts what goes into the ledger; the receipt row is how it is shared.
    const things = this.rows.filter(r => r.item.kind !== 'receipt')
    const kept = things.filter(r => r.keep).length
    const title = this.saving
      ? REVIEW.saving(kept)
      : this.holding
        ? REVIEW.release
        : (this.error ?? REVIEW.ask(kept, things.length))
    return {
      header,
      blocks: [
        { lines: [fitWords(title, TEXT_W)] },
        { lines: this.rows.map((r, i) => this.line(r, i === this.cursor.index)), frame: true },
        // Five items plus the receipt row fill the lens: the row says what saving does, so the hint goes.
        ...(this.rows.length > 5 ? [] : [{ lines: [this.context()], color: COLOR.secondary }]),
      ],
      footer: this.saving ? REVIEW.savingFooter : this.error ? REVIEW.retryFooter : REVIEW.footer,
    }
  }

  override async onInput(i: Input): Promise<void> {
    if (this.saving) return
    if (this.rows.length === 0) {
      if (i.type === 'tap' || i.type === 'double') await this.discard()
      return
    }
    const row = this.rows[this.cursor.index]
    if (i.type === 'up') this.cursor.up()
    else if (i.type === 'down') this.cursor.down()
    else if (i.type === 'tap' && row) row.keep = !row.keep
    else if (i.type === 'double') return this.app.back()
    else return
    await this.app.render()
  }

  override onMenu(itemId: number): boolean {
    if (itemId !== MENU.flipOwner.id) return false
    const row = this.rows[this.cursor.index]
    if (row?.direction) {
      row.direction = row.direction === 'user_owes' ? 'counterpart_owes' : 'user_owes'
      void this.app.render()
    }
    return true
  }

  /** Hold progress (400 ms in): the title says what letting go will do. */
  override async onHoldArmed(): Promise<void> {
    if (this.saving || this.rows.length === 0) return
    this.holding = true
    await this.app.render()
  }

  override async onHoldEnd(r: HoldResult): Promise<void> {
    if (this.holding) {
      this.holding = false
      if (r.cancelled || r.durationMs < HOLD_CONFIRM_MS) await this.app.render()
    }
    if (this.saving || r.cancelled || r.durationMs < HOLD_CONFIRM_MS || this.rows.length === 0) return
    this.saving = true
    this.error = null
    await this.app.render()
    try {
      const res = await this.app.api.commit(
        this.sessionId,
        this.rows.map(row => ({
          id: row.item.id,
          keep: row.keep,
          ...(row.direction ? { direction: row.direction } : {}),
        })),
      )
      if (res.failed > 0) {
        // Stay on Review with only what is still pending, so "Try again" is real (P5/6 review).
        const left = await this.app.api.review(this.sessionId).catch(() => null)
        if (left && left.items.length > 0) {
          this.app.replace(
            this,
            new ReviewScreen(this.app, this.sessionId, this.counterpart, left.items, res.toast),
          )
          return
        }
      }
      await this.app.store.setPendingReview(null)
      this.app.replace(
        this,
        new ToastScreen(
          this.app,
          [MODE.saved],
          [res.toast, this.savedDetail(res)],
          () => this.app.goHome(),
          2500,
          REVIEW.savedFooter,
        ),
      )
    } catch (e) {
      this.saving = false
      this.error =
        e instanceof Error && 'lens' in e ? String((e as { lens: string }).lens) : 'Not saved. Try again.'
      await this.app.render()
    }
  }

  /** The outbound writes the save just made, so the user sees them (invites, drafts). */
  private savedDetail(res: SessionCommitRes): string {
    const first = this.counterpart ? firstName(this.counterpart.displayName) : null
    return [
      res.invitesSent > 0 ? REVIEW.savedInvite(first, res.invitesSent) : '',
      res.draftsCreated > 0 ? REVIEW.savedDraft : '',
    ]
      .filter(Boolean)
      .join('. ')
  }

  private async discard(): Promise<void> {
    try {
      await this.app.api.discard(this.sessionId)
    } catch {
      // nothing to save either way
    }
    await this.app.store.setPendingReview(null)
    this.app.goHome()
  }
}
