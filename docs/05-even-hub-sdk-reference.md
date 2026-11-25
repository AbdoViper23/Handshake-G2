# 05 - Even Hub SDK Reference (verified facts)

Collected from hub.evenrealities.com docs in November 2026. The SDK `.d.ts` files in `node_modules/@evenrealities/even_hub_sdk` are the final authority. Items marked VERIFY were not confirmed in the docs.

## Verified on 2026-11-25 (SDK 0.0.16 `.d.ts`, simulator 0.9.5)

- `borderRadius` is spelled correctly in 0.0.16 (`TextContainerProperty`, `ListContainerProperty`).
- `textColor` (0-4, default 4) exists on `TextContainerProperty` (create/rebuild) and on `TextContainerUpgrade` (omit to keep).
- Event type field: `eventType` on `Text_ItemEvent`, `List_ItemEvent` and `Sys_ItemEvent`. CLICK (0) arrives as `undefined`. In the simulator a tap arrives as `sysEvent: { eventSource: 1 }` with no `eventType`, so the normalizer reads every envelope (`apps/glasses/src/input.ts`).
- `Sys_ItemEvent.eventSource`: 1 right temple, 2 R1 ring, 3 left temple. Also `ABNORMAL_EXIT_EVENT` (6), `SYSTEM_EXIT_EVENT` (7), `IMU_DATA_REPORT` (8).
- `AudioEvent` has `speakerRole` (`'self' | 'other' | 'unknown'`, "app algorithm result, not a firmware identity assertion") and `direction` (`number | null`). Used only as a hint (D22).
- List container: `listObject: ListContainerProperty[]` with `itemContainer: { itemCount, itemWidth, isItemSelectBorderEn, itemName: string[] }`. We still use text containers (D8).
- Events 4/5: the `.d.ts` does not document them; the `handle-input` skill says app foreground/background on `sysEvent`. Docs say they also fire around the contextual menu, so we never use them for resume (D15). Not yet observed on hardware (HUMAN_TODO).
- `min_app_version` is derived by `evenhub pack` from the SDK version; do not author it.
- Line height is a fixed 27 px (`@evenrealities/pretext`). With `paddingLength: 4`: header 40 px and footer 44 px hold 1 line, the 204 px body holds 7. Lines are fitted in pixels with `pxTruncate` (`apps/glasses/src/ui/fit.ts`).
- The simulator runs on this Linux machine with `--automation-port 9898` (screenshots and input work; GBM warnings in the log are harmless).

## Packages and tools

| Package | Install | Use |
|---|---|---|
| `@evenrealities/even_hub_sdk` | project dependency | Bridge to glasses |
| `@evenrealities/evenhub-cli` | `npm install -g @evenrealities/evenhub-cli` | `evenhub qr`, `evenhub pack`, upload, testers |
| `@evenrealities/evenhub-simulator` | `npm install -g @evenrealities/evenhub-simulator` | Desktop simulator (Node + LVGL window, not a browser tool) |

Templates: https://github.com/even-realities/evenhub-templates (`minimal`, `asr`, `image`, `text-heavy`).
```
npx degit even-realities/evenhub-templates/asr apps/glasses
```
Use the `asr` template as the starting point for `apps/glasses` (audio capture + mic UI states). Record this in the README as pre-existing template code.

Claude Code plugin (install inside Claude Code):
```
/plugin marketplace add even-realities/everything-evenhub
/plugin install everything-evenhub
```
Skills: `quickstart`, `template`, `build-and-deploy`, `glasses-ui`, `handle-input`, `device-features`, `background-state`, `test-with-simulator`, `simulator-automation`, `font-measurement`, `sdk-reference`, `cli-reference`, `design-guidelines`.

## Hardware

- Display: 576 x 288 px per eye, monochrome green, 4-bit (16 levels). Black pixels are off (transparent).
- Audio in: 4-mic array, single mono stream, PCM 16 kHz. No speaker. No camera on glasses.
- Input: temple touchpads and R1 ring: press, double press, swipe up, swipe down, long press and release.
- Phone link: BLE 5.2. All app logic runs in the phone WebView; glasses only render containers and emit input.

## Bridge init

```ts
import {
  waitForEvenAppBridge,
  AudioInputSource,
  OsEventTypeList,
  TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk'

const bridge = await waitForEvenAppBridge()
```
Call before any other SDK call.

## Page and containers

Limits per page: max 4 image containers and 8 other containers. Exactly one container has `isEventCapture: 1`. Containers may overlap.

Shared properties: `xPosition` (0-576), `yPosition` (0-288), `width`, `height`, `containerID` (unique number), `containerName` (unique, max 16 chars), `isEventCapture` (0/1), `zOrderIndex` (SDK 0.0.12+, all-or-nothing).

Text and list border properties: `borderWidth` 0-5, `borderColor` 0-15, `borderRdaius` 0-10 (VERIFY spelling in `.d.ts`; the docs mention a protobuf typo), `paddingLength` 0-32. No background fill.

### createStartUpPageContainer (once at startup)
```ts
const res = await bridge.createStartUpPageContainer({
  containerTotalNum: 3,
  textObject: [ /* TextContainerProperty */ ],
  imageObject: [],
  menuObject: { menuItems: [{ itemName: 'Start session', itemID: 1 }] },
})
// result codes: 0 success, 1 invalid parameters, 2 oversize, 3 out of memory
```
Must run before `audioControl(true, AudioInputSource.Glasses)`.

### rebuildPageContainer (screen switch)
Same shape. Returns boolean. Replaces the whole page; brief flicker; omitting `menuObject` clears the menu. Text limit 1,000 characters per container.

### textContainerUpgrade (in-place, flicker-free)
```ts
await bridge.textContainerUpgrade(new TextContainerUpgrade({
  containerID: 2,
  containerName: 'body',
  content: 'Updated text',
  textColor: 4, // optional, 0-4, SDK 0.0.14+
}))
```
`containerID` and `containerName` must match exactly or the call silently does nothing. Optional `contentOffset`, `contentLength`. Text limit 2,000 characters.

### Text container behavior
- Left and top aligned. No font size, bold, italic, alignment.
- Wraps at container width. `\n` is a line break.
- If content overflows and the container captures events, firmware scrolls it.
- Full screen holds roughly 400-500 characters.
- `textColor` 0-4 (default 4 on create/rebuild). Level 0 may be nearly invisible.

### List container
Up to 20 items, 64 characters each, native scroll and highlight, no per-item styling, no in-place update (rebuild to change). The exact `listObject` key and fields: VERIFY in `.d.ts`. We use text containers with a `> ` cursor instead, for full control.

### Image container
Max 288 x 144 px, greyscale 4-bit, starts empty, populate with `updateImageRawData`. Sends paced at 100 ms, no concurrent sends (await each), full-screen refresh about 800 ms. Accepts `number[]`, `Uint8Array`, `ArrayBuffer` or base64. Results: `success`, `imageException`, `imageSizeInvalid`, `imageToGray4Failed`, `sendFailed`.

### Fonts and glyphs
Single LVGL firmware font, no monospace, unsupported characters dropped silently.
Reliable: `━ ─ █▇▆▅▄▃▂▁ ▲△▶▷▼▽◀◁ ●○ ■□ ★☆ ╭╮╯╰ │─` and the box-drawing set.

## Events

All input, audio, IMU and menu events arrive through one callback:
```ts
const unsubscribe = bridge.onEvenHubEvent(event => {
  event.textEvent           // input on a capturing text container
  event.listEvent           // input on a capturing list container
  event.sysEvent            // long press, IMU, system
  event.audioEvent          // microphone PCM
  event.menuItemClickEvent  // contextual menu selection { itemID }
})
```

`OsEventTypeList`:
| Name | Value | Notes |
|---|---|---|
| CLICK_EVENT | 0 | Sometimes reported as `undefined`. Treat both as tap. |
| SCROLL_TOP_EVENT | 1 | Swipe up, or scroll reaches top |
| SCROLL_BOTTOM_EVENT | 2 | Swipe down, or scroll reaches bottom |
| DOUBLE_CLICK_EVENT | 3 | Double press |
| FOREGROUND_ENTER_EVENT | 4 | Sent when the contextual menu opens (and on foreground enter - VERIFY). Never used for resume (D15). |
| FOREGROUND_EXIT_EVENT | 5 | Sent when the menu overlay closes (and on foreground exit - VERIFY). Never used for resume (D15). |
| LONG_PRESS_EVENT | 9 | Press start, on `sysEvent`, SDK 0.0.14+, Even app 2.2.9+ |
| LONG_PRESS_RELEASE_EVENT | 10 | Press end, on `sysEvent` |

Exact field holding the event type inside `textEvent`: VERIFY in `.d.ts` (expected `eventType`). Handlers for 4/5 must be idempotent.

## Contextual menu

```ts
menuObject: { menuItems: [ { itemName: 'Start session', itemID: 1 }, ... ] }
```
Max 10 items, `itemName` max 32 UTF-8 bytes, `itemID` non-zero unique uint32. Opened by the user with tap then long press. Selections arrive as `menuItemClickEvent.itemID` regardless of capture container. Re-send on every rebuild. Do not add an exit item; the system adds Display off, Brightness and Close.

## Audio

```ts
await bridge.audioControl(true, AudioInputSource.Glasses) // or AudioInputSource.Phone
await bridge.audioControl(false)

bridge.onEvenHubEvent(e => {
  const a = e.audioEvent
  if (!a) return
  // a.source, a.audioPcm: Uint8Array, PCM 16 kHz, s16le, mono; about 100 ms (3,200 bytes) per event
})
```
- Capture runs only while `audioControl(true)` is active and permission is granted, and only while the app is in the foreground.
- Permission names: `g2-microphone` (glasses), `phone-microphone` (phone).
- Pass the source on every start call. Glasses source requires the startup page to exist.
- `speakerRole` (self/other) and `direction` fields were added to `AudioEvent` in SDK 0.0.14 per the changelog; they are algorithm-based, not guaranteed, and return `unknown` for the phone mic. VERIFY presence in `.d.ts`. Use as a hint only.

## Device, user, storage

```ts
const info = await bridge.getDeviceInfo()   // model, serial, battery, wearing, charging, in-case
bridge.onDeviceStatusChanged(s => { /* battery, wearing, charging */ })
const user = await bridge.getUserInfo()     // uid, name, avatar, country
await bridge.setLocalStorage('key', 'value')
const v = await bridge.getLocalStorage('key')
```
`localStorage` (web) also persists across suspension, kill and updates; cleared on uninstall. Storage is sandboxed per `package_id`.

Not exposed: direct Bluetooth, arbitrary pixel drawing, audio output, text alignment, fonts, background colors, programmatic scroll, animations, glasses camera, phone calendar or contacts, other apps' notifications.

## Exit

- Root page double tap must call `bridge.shutDownPageContainer(1)` (system confirm dialog). Mode 0 on root, silent exit or a custom exit dialog are rejected.
- After exit, the WebView must close; other apps must launch without restart.

## Lifecycle and background

- Plugins are foreground-only. No push notifications from the plugin.
- iOS WKWebView: generally keeps running when backgrounded; state survives.
- Android Chromium: may be suspended under memory pressure: WebSocket dropped, `audioControl` capture stops, in-memory state may be lost.
- Patterns: persist eagerly, treat resume as cold start, reconnect sockets, re-arm mic with the same source, render cached data first.
- Our resume signals: `document.visibilitychange`, WebSocket close, cold boot. Not events 4/5 (D15).

## Networking

`app.json`:
```json
"permissions": [
  { "name": "network", "desc": "Connects to the Handshake server for calendar, email and transcription.",
    "whitelist": ["<origin of VITE_API_BASE_URL>"] },
  { "name": "g2-microphone", "desc": "Listens only while you start a session or hold to record a note." }
]
```
- The whitelist is generated by `scripts/write-app-json.ts` from `VITE_API_BASE_URL` (D17). Do not edit it by hand.
- One entry per full origin. No wildcards or bare hostnames. HTTPS in production; `http://` only for LAN dev.
- Whitelist is not a CORS bypass. The server must return `Access-Control-Allow-Origin` and answer `OPTIONS` preflight for JSON bodies and the `Authorization` header.
- WebSockets follow the same whitelist. Use `wss://` on the same origin.
- If `curl` works and the WebView fails, it is CORS.

## app.json schema

| Field | Rule |
|---|---|
| `package_id` | reverse domain, lowercase letters and digits only, no hyphens. Ours: `app.hshk.handshake` |
| `edition` | must be `"202601"` |
| `name` | max 20 chars, must not contain "Even". Ours: `Handshake` |
| `version` | `x.y.z`, no `v` prefix |
| `min_sdk_version` | e.g. `"0.0.16"` (match installed SDK) |
| `entrypoint` | `index.html` (relative to build folder) |
| `permissions` | only what we use: `network`, `g2-microphone` (add `phone-microphone` only if implemented) |
| `supported_languages` | `["en"]` |

Pack:
```
pnpm --filter glasses build
evenhub pack apps/glasses/app.json apps/glasses/dist -o handshake.ehpk
```

## Testing tools

Simulator:
```
evenhub-simulator http://localhost:5173
RUST_LOG=debug evenhub-simulator http://localhost:5173
evenhub-simulator --list-audio-input-devices
evenhub-simulator --aid <device> http://localhost:5173
evenhub-simulator http://localhost:5173 --automation-port 9898
```
Automation API (port 9898): `GET /api/ping`, `GET /api/screenshot/glasses` (576x288 PNG), `GET /api/screenshot/webview`, `GET /api/console[?since_id=N]`, `DELETE /api/console`, `POST /api/input {"action":"up|down|click|double_click|long_press|long_press_release|context_menu"}`. Wait about 4 s after launch before sending input.

Simulator limits: not pixel-perfect, list focus may differ, no status events, hardcoded user/device profile, menu slot behavior must be checked on hardware.

Device (sideload, needs Developer Mode in the Even app):
```
npm run dev          # vite with host: true
evenhub qr --url "http://<lan-ip>:5173"
```
If HMR stalls, set `server: { host: true, hmr: { host: '<lan-ip>' } }` in `vite.config.ts`. Corporate Wi-Fi isolation: use a phone hotspot or Tailscale.

## QA rejection reasons to avoid

Name containing "Even", wrong `edition`, `v` in version, unused permissions, black screen on first run, setup prompt repeating every launch, CORS failures, spinner or crash with phone locked or after 2 minutes idle, core flow not usable with glasses and ring input alone, root exit violations, lingering WebView. Privacy policy must cover every permission and name backend domains.
