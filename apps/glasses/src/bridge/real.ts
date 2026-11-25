import {
  AudioInputSource,
  CreateStartUpPageContainer,
  type EvenAppBridge,
  MenuContainerProperty,
  MenuItemProperty,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk'
import type { Bridge, PageSpec, RawEvent } from './types.ts'

function textObjects(page: PageSpec): TextContainerProperty[] {
  return page.boxes.map(
    b =>
      new TextContainerProperty({
        xPosition: b.x,
        yPosition: b.y,
        width: b.w,
        height: b.h,
        borderWidth: b.border?.width ?? 0,
        ...(b.border ? { borderColor: b.border.color, borderRadius: b.border.radius } : {}),
        paddingLength: b.padding,
        containerID: b.id,
        containerName: b.name,
        isEventCapture: b.capture ? 1 : 0,
        content: b.content,
        textColor: b.color,
      }),
  )
}

function menuObject(page: PageSpec): MenuContainerProperty {
  return new MenuContainerProperty({
    menuItems: page.menu.map(m => new MenuItemProperty({ itemName: m.name, itemID: m.id })),
  })
}

/** Bridge over the real Even Hub SDK (only used inside the Even Realities app WebView). */
export class RealBridge implements Bridge {
  constructor(private readonly sdk: EvenAppBridge) {}

  async createStartUpPage(page: PageSpec): Promise<number> {
    const res = await this.sdk.createStartUpPageContainer(
      new CreateStartUpPageContainer({
        containerTotalNum: page.boxes.length,
        textObject: textObjects(page),
        menuObject: menuObject(page),
      }),
    )
    return Number(res)
  }

  rebuildPage(page: PageSpec): Promise<boolean> {
    return this.sdk.rebuildPageContainer(
      new RebuildPageContainer({
        containerTotalNum: page.boxes.length,
        textObject: textObjects(page),
        menuObject: menuObject(page),
      }),
    )
  }

  upgradeText(id: number, name: string, content: string, color?: number): Promise<boolean> {
    return this.sdk.textContainerUpgrade(
      new TextContainerUpgrade({
        containerID: id,
        containerName: name,
        content,
        ...(color === undefined ? {} : { textColor: color }),
      }),
    )
  }

  audioControl(on: boolean): Promise<boolean> {
    return on ? this.sdk.audioControl(true, AudioInputSource.Glasses) : this.sdk.audioControl(false)
  }

  shutDown(mode: 0 | 1): Promise<boolean> {
    return this.sdk.shutDownPageContainer(mode)
  }

  onEvent(cb: (e: RawEvent) => void): () => void {
    return this.sdk.onEvenHubEvent(e => cb(e as RawEvent))
  }

  async getItem(key: string): Promise<string | null> {
    const v = await this.sdk.getLocalStorage(key)
    if (v) return v
    try {
      return globalThis.localStorage?.getItem(key) ?? null
    } catch {
      return null
    }
  }

  async setItem(key: string, value: string): Promise<void> {
    await this.sdk.setLocalStorage(key, value)
    try {
      globalThis.localStorage?.setItem(key, value) // mirror (docs/04)
    } catch {
      // storage can be unavailable; the SDK copy is the source of truth
    }
  }
}
