import type { MenuItem } from '../bridge/types.ts'

// Contextual menu (docs/03): re-sent on every rebuild, so each screen gets its own items. No exit item.
export const MENU = {
  startSession: { id: 1, name: 'Start session' },
  endSession: { id: 2, name: 'End session' },
  quickNote: { id: 3, name: 'Quick note' },
  demoToggle: { id: 4, name: 'Demo mode on/off' },
  unlink: { id: 5, name: 'Unlink account' },
  flipOwner: { id: 6, name: 'Flip owner' },
  zeroTouch: { id: 7, name: 'Zero-touch on/off' },
} as const

export type ScreenName =
  | 'pair'
  | 'home'
  | 'live'
  | 'conflict'
  | 'slot_ok'
  | 'toast'
  | 'review'
  | 'person'
  | 'close'
  | 'undo'
  | 'note'
  | 'receipt'
  | 'ask'
  | 'status'
  | 'onboarding'

/** `liveSession`: a live session is running (its screens, toasts or statuses). Undo/Close get no navigation items. */
export function menuFor(screen: ScreenName, liveSession = false): MenuItem[] {
  const live = liveSession || screen === 'live' || screen === 'conflict' || screen === 'slot_ok'
  const items: MenuItem[] = []
  if (screen === 'undo') return [MENU.demoToggle, MENU.unlink]
  if (!live) items.push(MENU.startSession)
  if (live) items.push(MENU.endSession)
  if (!live && screen !== 'note') items.push(MENU.quickNote)
  items.push(MENU.zeroTouch, MENU.demoToggle, MENU.unlink)
  if (screen === 'review') items.push(MENU.flipOwner)
  return items
}
