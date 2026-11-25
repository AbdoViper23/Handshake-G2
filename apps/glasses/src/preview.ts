import type { App } from './app.ts'
import type { MockBridge } from './bridge/mock.ts'

// Browser preview (S3): the real app logic on a MockBridge, drawn on a 576 x 288 green-on-black canvas.
// Keyboard: arrows = swipe, Enter = tap, Backspace = double tap, Space held = long press, 1-6 = menu items.
// While the app has the mic on, silent 100 ms PCM frames are sent: demo mode's scripted conversation needs no microphone.

const W = 576
const H = 288
const LINE_H = 27
const GREEN = [0, 0.35, 0.55, 0.78, 1] // textColor 0-4 brightness
const FONT = '21px "Helvetica Neue", Helvetica, Arial, sans-serif'

function draw(ctx: CanvasRenderingContext2D, bridge: MockBridge): void {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)
  ctx.font = FONT
  ctx.textBaseline = 'top'
  for (const b of bridge.page?.boxes ?? []) {
    const a = GREEN[Math.max(0, Math.min(4, b.color))] ?? 1
    ctx.fillStyle = `rgba(60, 250, 68, ${a})`
    b.content.split('\n').forEach((line, i) => {
      const y = b.y + b.padding + i * LINE_H
      if (y + LINE_H <= b.y + b.h + 2) ctx.fillText(line, b.x + b.padding, y + 3, b.w - 2 * b.padding)
    })
  }
}

/** `getApp` returns the running app once started (the demo buttons call its API with its own token). */
export function mountPreview(bridge: MockBridge, getApp: () => App | null): void {
  const app = document.querySelector<HTMLDivElement>('#app')
  if (!app) return
  document.title = 'Handshake preview'
  app.innerHTML = `
    <main style="font:15px/1.5 system-ui,sans-serif;color:#ddd;background:#141414;min-height:100vh;padding:20px;box-sizing:border-box">
      <h1 style="font-size:20px;margin:0 0 4px">Handshake on G2 (browser preview)</h1>
      <p style="margin:0 0 12px;color:#9a9a9a">Real app logic and server, mock glasses. Demo mode uses sample data and a scripted conversation.</p>
      <canvas id="lens" width="${W}" height="${H}" style="width:min(100%,${W * 2}px);image-rendering:pixelated;border-radius:10px;border:1px solid #2c2c2c;background:#000"></canvas>
      <p id="keys" style="color:#bdbdbd">Enter = tap · Backspace = double tap · ↑/↓ = swipe · hold Space = long press · 1-6 = menu
        <span id="menu" style="color:#7d7d7d"></span></p>
      <p id="mic" style="color:#7d7d7d">Mic off</p>
      <p id="demo" style="display:flex;gap:8px;flex-wrap:wrap">
        <button data-act="later">Two days later</button>
        <button data-act="intro">Omar sends the intro email</button>
        <button data-act="reset">Reset demo</button>
        <span id="demo-status" style="color:#7d7d7d"></span>
      </p>
      <pre id="lens-text" aria-live="polite" style="position:absolute;left:-9999px">lens</pre>
    </main>`
  const canvas = document.querySelector<HTMLCanvasElement>('#lens')
  const ctx = canvas?.getContext('2d')
  const menuEl = document.querySelector<HTMLSpanElement>('#menu')
  const micEl = document.querySelector<HTMLParagraphElement>('#mic')
  const textEl = document.querySelector<HTMLPreElement>('#lens-text')
  if (!ctx) return
  bridge.onChange = () => {
    draw(ctx, bridge)
    // Screen readers and automated checks read the lens text here.
    if (textEl) textEl.textContent = (bridge.page?.boxes ?? []).map(b => b.content).join('\n')
    if (menuEl)
      menuEl.textContent = ` (menu: ${(bridge.page?.menu ?? []).map(m => `${m.id} ${m.name}`).join(', ')})`
  }

  let frames: ReturnType<typeof setInterval> | null = null
  setInterval(() => {
    if (bridge.micOn && !frames) frames = setInterval(() => bridge.audio(new Uint8Array(3200)), 100)
    if (!bridge.micOn && frames) {
      clearInterval(frames)
      frames = null
    }
    if (micEl)
      micEl.textContent = bridge.micOn ? '● Mic on (silent frames drive the scripted demo)' : 'Mic off'
  }, 200)

  // Demo controls (docs/13 demo-only endpoints): advance the demo clock, inject Omar's email, reset the seed.
  const status = document.querySelector<HTMLSpanElement>('#demo-status')
  for (const b of document.querySelectorAll<HTMLButtonElement>('#demo button')) {
    b.addEventListener('click', async () => {
      const app = getApp()
      if (!app?.demo) {
        if (status) status.textContent = 'Enter demo mode first (Enter on the setup screen).'
        return
      }
      try {
        if (b.dataset.act === 'later') await app.api.demoAdvance(2)
        else if (b.dataset.act === 'intro') {
          await app.api.demoInjectEmail({
            from: 'omar@acme.example',
            subject: 'Intro: Karim <> Sara',
            snippet: 'Karim, meet Sara, who runs ops at Acme. Sara, Karim is the founder I mentioned...',
          })
          await app.api.verifyRun()
        } else await app.api.demoReset()
        if (status) status.textContent = 'Done.'
        app.goHome()
      } catch {
        if (status) status.textContent = 'Server not reachable.'
      }
    })
  }

  let holding = false
  window.addEventListener('keydown', e => {
    if (e.repeat) return
    if (e.key === 'ArrowUp') bridge.up()
    else if (e.key === 'ArrowDown') bridge.down()
    else if (e.key === 'Enter') bridge.tap()
    else if (e.key === 'Backspace') bridge.double()
    else if (e.key === ' ' && !holding) {
      holding = true
      bridge.holdStart()
    } else if (/^[1-6]$/.test(e.key)) bridge.menu(Number(e.key))
    else return
    e.preventDefault()
  })
  window.addEventListener('keyup', e => {
    if (e.key === ' ' && holding) {
      holding = false
      bridge.holdEnd()
      e.preventDefault()
    }
  })
}
