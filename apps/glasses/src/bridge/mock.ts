import { Ev, type Bridge, type PageSpec, type RawEvent } from './types.ts'

export interface MockCall {
  op: 'create' | 'rebuild' | 'upgrade' | 'audio' | 'shutdown'
  arg: unknown
}

/** In-memory bridge with the same interface as RealBridge. Records every call; tests and /preview drive input. */
export class MockBridge implements Bridge {
  readonly calls: MockCall[] = []
  page: PageSpec | null = null
  micOn = false
  readonly storage = new Map<string, string>()
  private readonly listeners = new Set<(e: RawEvent) => void>()
  /** Called after every visual change (used by the /preview canvas renderer). */
  onChange: (() => void) | null = null

  async createStartUpPage(page: PageSpec): Promise<number> {
    if (this.page) return 1 // SDK: createStartUpPageContainer is called once
    this.calls.push({ op: 'create', arg: structuredClone(page) })
    this.page = structuredClone(page)
    this.onChange?.()
    return 0
  }

  async rebuildPage(page: PageSpec): Promise<boolean> {
    this.calls.push({ op: 'rebuild', arg: structuredClone(page) })
    this.page = structuredClone(page)
    this.onChange?.()
    return true
  }

  async upgradeText(id: number, name: string, content: string, color?: number): Promise<boolean> {
    this.calls.push({ op: 'upgrade', arg: { id, name, content, color } })
    const box = this.page?.boxes.find(b => b.id === id && b.name === name)
    if (!box) return false // SDK: mismatched id/name silently does nothing
    box.content = content
    if (color !== undefined) box.color = color
    this.onChange?.()
    return true
  }

  async audioControl(on: boolean): Promise<boolean> {
    this.calls.push({ op: 'audio', arg: on })
    this.micOn = on
    return true
  }

  async shutDown(mode: 0 | 1): Promise<boolean> {
    this.calls.push({ op: 'shutdown', arg: mode })
    return true
  }

  onEvent(cb: (e: RawEvent) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  async getItem(key: string): Promise<string | null> {
    return this.storage.get(key) ?? null
  }

  async setItem(key: string, value: string): Promise<void> {
    this.storage.set(key, value)
  }

  // ---- test / preview helpers ----

  emit(e: RawEvent): void {
    for (const l of [...this.listeners]) l(e)
  }
  /** CLICK arrives with eventType undefined (protobuf omits zero values). */
  tap(): void {
    this.emit({ textEvent: { containerName: 'body' } })
  }
  double(): void {
    this.emit({ textEvent: { eventType: Ev.DOUBLE_CLICK } })
  }
  up(): void {
    this.emit({ textEvent: { eventType: Ev.SCROLL_TOP } })
  }
  down(): void {
    this.emit({ textEvent: { eventType: Ev.SCROLL_BOTTOM } })
  }
  holdStart(): void {
    this.emit({ sysEvent: { eventType: Ev.LONG_PRESS } })
  }
  holdEnd(): void {
    this.emit({ sysEvent: { eventType: Ev.LONG_PRESS_RELEASE } })
  }
  menu(itemID: number): void {
    this.emit({ menuItemClickEvent: { itemID } })
  }
  audio(pcm: Uint8Array): void {
    this.emit({ audioEvent: { audioPcm: pcm } })
  }

  /** 'hdr' and 'ftr' are those lines; 'body' is every content container top to bottom (the whole lens body). */
  text(name: 'hdr' | 'body' | 'ftr'): string {
    const boxes = this.page?.boxes ?? []
    if (name !== 'body') return boxes.find(b => b.name === name)?.content ?? ''
    return boxes
      .filter(b => b.name !== 'hdr' && b.name !== 'ftr')
      .sort((a, b) => a.y - b.y)
      .map(b => b.content)
      .join('\n')
  }
  /** One container by name ('body' is the input container only). */
  box(name: string): string {
    return this.page?.boxes.find(b => b.name === name)?.content ?? ''
  }
  menuIds(): number[] {
    return this.page?.menu.map(m => m.id) ?? []
  }
}
