import type { Person, ReviewItem } from '@handshake/shared'
import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import { HOLD_CONFIRM_MS } from '../input.ts'
import { withCursor, type View } from '../ui/layout.ts'
import { firstName, personLabel } from '../ui/format.ts'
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

  constructor(
    app: App,
    private readonly sessionId: string,
    private readonly counterpart: Person | null,
    items: ReviewItem[],
    notice: string | null = null,
  ) {
    super(app)
    this.error = notice
    this.rows = items.slice(0, 5).map(item => ({ item, keep: item.keep, direction: item.kind === 'promise' ? item.direction : null }))
    this.cursor.set(this.rows.length)
  }

  private label(r: Row): string {
    const box = r.keep ? '[x]' : '[ ]'
    const q = r.item.uncertain ? '?' : ''
    const it = r.item
    if (it.kind === 'meeting') return `${box} Meet ${it.startLabel}${it.sendInvite ? ' (send invite)' : ''}${q}`
    if (it.kind === 'reschedule_draft') return `${box} Note to ${firstName(it.toName)}: reschedule${q}`
    const who = r.direction === 'user_owes' ? 'You owe' : `${firstName(this.counterpart?.displayName ?? 'They')} owes`
    return `${box} ${who}: ${it.object}${it.dueLabel ? ` by ${it.dueLabel}` : ''}${q}`
  }

  view(): View {
    const header = ['REVIEW', personLabel(this.counterpart), `${this.rows.length} items`]
    if (this.rows.length === 0) return { header: ['REVIEW'], body: ['Nothing caught in this session.'], footer: 'Tap: home' }
    const body = withCursor(
      this.rows.map(r => this.label(r)),
      this.cursor.index,
    )
    if (this.saving) body.push('Saving...')
    else if (this.error) body.push(this.error)
    return { header, body, footer: 'Tap: toggle | Hold: save all | 2x: back' }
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

  override async onHoldEnd(r: HoldResult): Promise<void> {
    if (this.saving || r.cancelled || r.durationMs < HOLD_CONFIRM_MS || this.rows.length === 0) return
    this.saving = true
    this.error = null
    await this.app.render()
    try {
      const res = await this.app.api.commit(
        this.sessionId,
        this.rows.map(row => ({ id: row.item.id, keep: row.keep, ...(row.direction ? { direction: row.direction } : {}) })),
      )
      if (res.failed > 0) {
        // Stay on Review with only what is still pending, so "Try again" is real (P5/6 review).
        const left = await this.app.api.review(this.sessionId).catch(() => null)
        if (left && left.items.length > 0) {
          this.app.replace(this, new ReviewScreen(this.app, this.sessionId, this.counterpart, left.items, res.toast))
          return
        }
      }
      await this.app.store.setPendingReview(null)
      this.app.replace(this, new ToastScreen(this.app, ['SAVED'], [res.toast], () => this.app.goHome()))
    } catch (e) {
      this.saving = false
      this.error = e instanceof Error && 'lens' in e ? String((e as { lens: string }).lens) : 'Not saved. Try again.'
      await this.app.render()
    }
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

