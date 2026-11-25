// Thin typed surface over the Even Hub SDK. RealBridge wraps the SDK; MockBridge implements the same interface
// for tests and the browser preview.

export interface TextBox {
  id: number
  name: string
  x: number
  y: number
  w: number
  h: number
  capture: boolean
  content: string
  /** Text brightness 0-4 (SDK textColor). */
  color: number
  padding: number
  /** Frame (SDK borderWidth 0-5, borderColor 0-15, borderRadius 0-10). Omitted = no border. */
  border?: { width: number; color: number; radius: number }
}

export interface MenuItem {
  id: number
  name: string
}

export interface PageSpec {
  boxes: TextBox[]
  menu: MenuItem[]
}

/** Event envelope shape from the SDK (EvenHubEvent), reduced to the fields we use. */
export interface RawEvent {
  textEvent?: { eventType?: number; containerName?: string }
  listEvent?: { eventType?: number }
  sysEvent?: { eventType?: number; eventSource?: number }
  audioEvent?: { audioPcm: Uint8Array; speakerRole?: string }
  menuItemClickEvent?: { itemID?: number }
}

export interface Bridge {
  /** Once at startup. 0 = success (SDK StartUpPageCreateResult). */
  createStartUpPage(page: PageSpec): Promise<number>
  /** Full page switch. Re-sends the menu (omitting it clears the menu). */
  rebuildPage(page: PageSpec): Promise<boolean>
  /** Flicker-free in-place text update. id and name must match the container exactly. */
  upgradeText(id: number, name: string, content: string, color?: number): Promise<boolean>
  /** Glasses mic on/off. Source is always the glasses mic. */
  audioControl(on: boolean): Promise<boolean>
  /** 1 = system confirm dialog (root exit contract). */
  shutDown(mode: 0 | 1): Promise<boolean>
  onEvent(cb: (e: RawEvent) => void): () => void
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
}

// OsEventTypeList values (SDK 0.0.16 .d.ts).
export const Ev = {
  CLICK: 0,
  SCROLL_TOP: 1,
  SCROLL_BOTTOM: 2,
  DOUBLE_CLICK: 3,
  FOREGROUND_ENTER: 4,
  FOREGROUND_EXIT: 5,
  ABNORMAL_EXIT: 6,
  SYSTEM_EXIT: 7,
  IMU_DATA: 8,
  LONG_PRESS: 9,
  LONG_PRESS_RELEASE: 10,
} as const
