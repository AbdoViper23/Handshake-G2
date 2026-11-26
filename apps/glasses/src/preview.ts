import { getTextWidth } from '@evenrealities/pretext'
import type { App } from './app.ts'
import type { MockBridge } from './bridge/mock.ts'

// Browser preview (/preview): the real app logic and server on a MockBridge, drawn like the lens.
// 576 x 288 at 2x, green on black, glyphs placed with the firmware's LVGL advance widths so lines break and
// end exactly where they do on the glasses. Controls: on-screen buttons (touch and mouse) and keys
// (Enter tap, Backspace double tap, arrows swipe, hold Space = long press, 1-6 menu).
// While the app has the mic on, silent 100 ms PCM frames are sent: the scripted demo conversation needs no mic.

const W = 576
const H = 288
const LINE_H = 27
const BRIGHT = [0.22, 0.38, 0.58, 0.8, 1] // textColor 0-4
const FONT = '19px "Roboto Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif'

function draw(ctx: CanvasRenderingContext2D, bridge: MockBridge): void {
  ctx.setTransform(2, 0, 0, 2, 0, 0)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)
  ctx.font = FONT
  ctx.textBaseline = 'alphabetic'
  for (const b of bridge.page?.boxes ?? []) {
    if (b.border && b.border.width > 0) {
      ctx.strokeStyle = `rgba(60, 250, 68, ${Math.min(1, b.border.color / 10)})`
      ctx.lineWidth = b.border.width
      const i = b.border.width / 2
      ctx.beginPath()
      ctx.roundRect(b.x + i, b.y + i, b.w - 2 * i, b.h - 2 * i, b.border.radius)
      ctx.stroke()
    }
    ctx.fillStyle = `rgba(60, 250, 68, ${BRIGHT[Math.max(0, Math.min(4, b.color))] ?? 1})`
    const inset = b.padding + (b.border?.width ?? 0)
    b.content.split('\n').forEach((line, r) => {
      const y = b.y + inset + r * LINE_H + 20
      if (y > b.y + b.h) return
      let x = b.x + inset
      // Runs of text are drawn with the system font, squeezed or stretched to their exact LVGL width;
      // the firmware's shape glyphs are drawn as shapes. Line ends and breaks match the lens.
      for (const run of line.match(/[▶■□━─]|[^▶■□━─]+/gu) ?? []) {
        const lv = getTextWidth(run) // LVGL width with kerning
        if (run === '▶') {
          ctx.beginPath()
          ctx.moveTo(x + 1, y - 17)
          ctx.lineTo(x + 15, y - 9)
          ctx.lineTo(x + 1, y - 1)
          ctx.fill()
        } else if (run === '■') ctx.fillRect(x + 1, y - 15, 14, 14)
        else if (run === '□') {
          ctx.strokeStyle = ctx.fillStyle
          ctx.lineWidth = 1.5
          ctx.strokeRect(x + 1.5, y - 14.5, 13, 13)
        } else if (run === '━' || run === '─') ctx.fillRect(x, y - 9, lv + 0.5, run === '━' ? 3 : 1)
        else {
          const sys = ctx.measureText(run).width
          ctx.save()
          ctx.translate(x, y)
          ctx.scale(sys > 0 ? lv / sys : 1, 1)
          ctx.fillText(run, 0, 0)
          ctx.restore()
        }
        x += lv
      }
    })
  }
}

// ---------- guided demo (docs/13 conversation) ----------

type Gesture = 'tap' | 'double' | 'up' | 'down' | 'hold'
interface Step {
  say: string
  why: string
  gesture?: Gesture
  /** Runs instead of waiting for a gesture (demo clock, injected email). */
  auto?: (app: App) => Promise<void>
  caption?: string
  /** Step passes when the lens shows this. */
  until: string
}

export const GUIDE: Step[] = [
  {
    say: 'Tap to try the demo',
    why: 'No account needed: sample data, and every screen says DEMO.',
    gesture: 'tap',
    until: 'WELCOME',
  },
  {
    say: 'Double tap to skip the tips',
    why: 'First run teaches the five gestures once. You can read them or skip.',
    gesture: 'double',
    until: 'DEMO | HANDSHAKE',
  },
  {
    say: 'Tap Start listening',
    why: 'Recording only starts when you ask, REC stays visible, audio is never stored.',
    gesture: 'tap',
    until: 'REC',
  },
  {
    say: 'Listen: Omar proposes a time',
    why: 'A date was heard, so Handshake checks your calendar right away.',
    caption: 'Omar: "Can we follow up next week, Tuesday at three?"',
    until: 'clashes with Sara',
  },
  {
    say: 'Listen: you both settle on four',
    why: 'Zero-touch: you are busy with Sara at 3:00, and when you both agree on a free time it books itself. No invite goes out yet, and a tap within 6 s undoes it.',
    caption: 'You: "Actually four is better, let\'s do four."  Omar: "Four works for me."',
    until: 'Heard: 4:00 PM agreed',
  },
  {
    say: 'Keep talking: promises are caught both ways',
    why: 'Who owes what is acknowledged quietly, without taking over the lens.',
    caption: 'You: "I\'ll send you the deck by Thursday."  Omar: "I\'ll introduce you to Sara."',
    until: '2 promises caught',
  },
  {
    say: 'Tap to stop and review',
    why: 'Everything caught is listed, checked by default when confident.',
    gesture: 'tap',
    until: 'Save 3 of 3?',
  },
  {
    say: 'Hold to save',
    why: 'Nothing is written or sent without a hold. Saving sends the invite to Omar, sets a reminder, and emails Omar a receipt of what you agreed.',
    gesture: 'hold',
    until: 'SAVED',
  },
  {
    say: 'Omar opens his receipt and confirms',
    why: 'Saving emailed Omar a receipt in your thread. He confirms on a page with no account, so you both hold the same list.',
    caption: 'Omar taps "Confirm all" on his receipt page (simulated click).',
    auto: async app => {
      // The same click Omar makes: POST /r/<token>/confirm on the link from his email (demo world).
      const { url } = await app.api.demoReceiptLink()
      await fetch(`${new URL(url).pathname}/confirm`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: '' })
      app.goHome()
    },
    until: 'Omar confirmed the agreement',
  },
  {
    say: 'Two days later, before you meet Omar again',
    why: 'Right before the next meeting, only the open loops between you two.',
    auto: async app => {
      await app.api.demoAdvance(2)
      app.goHome()
    },
    until: 'Omar (Acme) in ',
  },
  {
    say: 'Tap to close the loop: send the deck',
    why: 'The real email, the real recipient and the right Drive file.',
    gesture: 'tap',
    until: 'File: Acme_deck_v3',
  },
  {
    say: 'Hold to send',
    why: 'Sending needs a hold, then you get 2 seconds to undo.',
    gesture: 'hold',
    until: 'SENT',
  },
  { say: 'Tap to go home', why: 'Promise kept, with evidence.', gesture: 'tap', until: 'HANDSHAKE' },
  {
    say: 'Omar sends the intro email',
    why: 'Auto-verify: Gmail shows Omar kept his promise, so it closes by itself.',
    auto: async app => {
      await app.api.demoInjectEmail({
        from: 'omar@acme.example',
        subject: 'Intro: Karim <> Sara',
        snippet: 'Karim, meet Sara, who runs ops at Acme. Sara, Karim is the founder I mentioned...',
      })
      await app.api.verifyRun()
      app.goHome()
    },
    caption: 'Omar: "Karim, meet Sara, who runs ops at Acme..."',
    until: 'DEMO | KEPT',
  },
  {
    say: 'Back on Home: kept, with its proof',
    why: 'The first time you open the app after a promise is kept, it tells you once, and Home shows where the proof is.',
    until: 'Kept: intro to Sara |',
  },
]

const CSS = `
:root{color-scheme:dark}
body{margin:0;background:#0d0f0d;color:#d6d9d6;font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
.wrap{max-width:1240px;margin:0 auto;padding:20px;display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:24px}
@media (max-width:900px){.wrap{grid-template-columns:1fr;padding:12px}}
h1{font-size:20px;margin:0}
.sub{color:#8d948d;margin:2px 0 14px}
.badge{display:inline-block;background:#fef991;color:#111;font-weight:700;font-size:12px;letter-spacing:.06em;border-radius:6px;padding:2px 8px;margin-left:8px;vertical-align:2px}
.glasses{background:linear-gradient(#1b1e1b,#121412);border:1px solid #2a2e2a;border-radius:28px;padding:18px;box-shadow:0 10px 40px #0008}
#lens{display:block;width:100%;aspect-ratio:2/1;border-radius:14px;background:#000;image-rendering:auto}
.cap{min-height:52px;margin-top:14px;padding:10px 14px;border-left:3px solid #3cfa44;background:#151815;border-radius:8px}
.cap b{color:#fff}.cap .why{color:#9aa39a;font-size:14px}
.panel{background:#151815;border:1px solid #252925;border-radius:16px;padding:16px;align-self:start}
.panel h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:#8d948d;margin:0 0 10px}
.pad{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px}
button{font:inherit;color:#e9ece9;background:#222722;border:1px solid #353b35;border-radius:10px;padding:10px 8px;cursor:pointer;touch-action:manipulation;user-select:none}
button:hover{background:#2a302a}button:active,button.on{background:#3cfa44;color:#062b08;border-color:#3cfa44}
button.want{outline:2px solid #fef991;outline-offset:2px;animation:pulse 1.2s infinite}
@keyframes pulse{50%{outline-color:transparent}}
.wide{grid-column:1/-1}
.modes{display:flex;gap:6px;margin-bottom:12px}.modes button{flex:1}
ol{padding-left:20px;margin:8px 0;color:#8d948d;font-size:13px}ol li.ok{color:#3cfa44}ol li.cur{color:#fff;font-weight:600}
.keys,.note{color:#7d857d;font-size:12px}
select{width:100%;font:inherit;background:#222722;color:#e9ece9;border:1px solid #353b35;border-radius:10px;padding:8px}
`

/** `getApp` returns the running app once started (the demo controls call its API with its own token). */
export function mountPreview(bridge: MockBridge, getApp: () => App | null): void {
  const root = document.querySelector<HTMLDivElement>('#app')
  if (!root) return
  document.title = 'Handshake - lens preview'
  const style = document.createElement('style')
  style.textContent = CSS
  document.head.append(style)
  root.innerHTML = `
    <div class="wrap">
      <main>
        <h1>Handshake on Even G2 <span class="badge">DEMO DATA</span></h1>
        <p class="sub"><b>Others are assistants for you. Handshake is an agreement between two people: what you say out loud gets booked, tracked, confirmed by both sides, and verified.</b><br>The real app and server with sample data and a scripted conversation. The lens is shown at 2x with the firmware's text widths and line breaks; the font itself is an approximation.</p>
        <div class="glasses"><canvas id="lens" width="${W * 2}" height="${H * 2}" aria-label="Glasses display"></canvas></div>
        <div class="cap" id="cap" aria-live="polite"><b>Guided demo</b><div class="why">Press the highlighted gesture. Each step says why the moment matters.</div></div>
        <pre id="lens-text" aria-live="polite" style="position:absolute;left:-9999px">lens</pre>
      </main>
      <aside class="panel">
        <div class="modes"><button id="m-guided" class="on">Guided demo</button><button id="m-free">Free mode</button></div>
        <h2>Gestures</h2>
        <div class="pad">
          <button data-g="tap" title="Enter">Tap</button>
          <button data-g="double" title="Backspace">Double tap</button>
          <button data-g="up" title="Arrow up">Swipe up</button>
          <button data-g="down" title="Arrow down">Swipe down</button>
          <button data-g="hold" class="wide" title="Hold Space">Hold (press and hold)</button>
        </div>
        <h2>Menu (tap, then hold)</h2>
        <select id="menu" aria-label="Contextual menu"><option value="">Choose a menu item...</option></select>
        <div id="guide"><h2 style="margin-top:14px">Steps</h2><ol id="steps"></ol></div>
        <div id="free" hidden>
          <h2 style="margin-top:14px">Demo controls</h2>
          <div class="pad"><button data-act="later" class="wide">Two days later</button><button data-act="intro" class="wide">Omar sends the intro email</button></div>
        </div>
        <button id="reset" class="wide" style="width:100%;margin-top:6px">Reset demo</button>
        <p class="keys">Keys: Enter tap, Backspace double tap, arrows swipe, hold Space, 1-6 menu.</p>
        <p class="note" id="mic">Mic off</p>
      </aside>
    </div>`

  const canvas = document.querySelector<HTMLCanvasElement>('#lens')
  const ctx = canvas?.getContext('2d')
  const textEl = document.querySelector<HTMLPreElement>('#lens-text')
  const menuEl = document.querySelector<HTMLSelectElement>('#menu')
  const micEl = document.querySelector<HTMLParagraphElement>('#mic')
  const capEl = document.querySelector<HTMLDivElement>('#cap')
  const stepsEl = document.querySelector<HTMLOListElement>('#steps')
  if (!ctx || !textEl || !menuEl || !capEl || !stepsEl) return

  let menuKey = ''
  const lensText = () => (bridge.page?.boxes ?? []).map(b => b.content).join('\n')
  bridge.onChange = () => {
    draw(ctx, bridge)
    textEl.textContent = lensText() // screen readers and automated checks read the lens here
    const items = bridge.page?.menu ?? []
    const key = items.map(m => m.id).join(',')
    if (key !== menuKey) {
      menuKey = key
      menuEl.innerHTML =
        '<option value="">Choose a menu item...</option>' +
        items.map(m => `<option value="${m.id}">${m.name}</option>`).join('')
    }
    void advance()
  }
  menuEl.addEventListener('change', () => {
    if (menuEl.value) bridge.menu(Number(menuEl.value))
    menuEl.value = ''
  })

  // Silent mic frames drive the scripted conversation.
  let frames: ReturnType<typeof setInterval> | null = null
  setInterval(() => {
    if (bridge.micOn && !frames) frames = setInterval(() => bridge.audio(new Uint8Array(3200)), 100)
    if (!bridge.micOn && frames) {
      clearInterval(frames)
      frames = null
    }
    if (micEl)
      micEl.textContent = bridge.micOn ? 'Mic on: silent frames play the scripted conversation' : 'Mic off'
  }, 200)

  // ---------- gestures (buttons + keys) ----------
  const buttons = new Map(
    [...document.querySelectorAll<HTMLButtonElement>('[data-g]')].map(b => [b.dataset.g as Gesture, b]),
  )
  let holding = false
  const holdStart = () => {
    if (holding) return
    holding = true
    buttons.get('hold')?.classList.add('on')
    bridge.holdStart()
  }
  const holdEnd = () => {
    if (!holding) return
    holding = false
    buttons.get('hold')?.classList.remove('on')
    bridge.holdEnd()
  }
  const fire = (g: Exclude<Gesture, 'hold'>) =>
    ({
      tap: () => bridge.tap(),
      double: () => bridge.double(),
      up: () => bridge.up(),
      down: () => bridge.down(),
    })[g]()
  for (const [g, b] of buttons) {
    if (g === 'hold') {
      b.addEventListener('pointerdown', e => {
        e.preventDefault()
        b.setPointerCapture(e.pointerId)
        holdStart()
      })
      b.addEventListener('pointerup', holdEnd)
      b.addEventListener('pointercancel', holdEnd)
    } else b.addEventListener('click', () => fire(g))
  }
  window.addEventListener('keydown', e => {
    if (e.repeat || (e.target as HTMLElement).tagName === 'SELECT') return
    if (e.key === 'ArrowUp') bridge.up()
    else if (e.key === 'ArrowDown') bridge.down()
    else if (e.key === 'Enter') bridge.tap()
    else if (e.key === 'Backspace') bridge.double()
    else if (e.key === ' ') holdStart()
    else if (/^[1-6]$/.test(e.key)) bridge.menu(Number(e.key))
    else return
    e.preventDefault()
  })
  window.addEventListener('keyup', e => {
    if (e.key === ' ' && holding) {
      holdEnd()
      e.preventDefault()
    }
  })

  // ---------- guided and free modes ----------
  let guided = true
  let step = 0
  let running = false
  stepsEl.innerHTML = GUIDE.map((s, i) => `<li data-i="${i}">${s.say}</li>`).join('')
  const show = () => {
    for (const b of buttons.values()) b.classList.remove('want')
    stepsEl.querySelectorAll('li').forEach((li, i) => {
      li.className = i < step ? 'ok' : i === step && guided ? 'cur' : ''
      li.dataset.status = i < step ? 'passed' : 'pending'
    })
    if (!guided) {
      capEl.innerHTML =
        '<b>Free mode</b><div class="why">Use the gestures and demo controls in any order.</div>'
      return
    }
    const s = GUIDE[step]
    if (!s) {
      capEl.innerHTML =
        '<b>Demo complete.</b><div class="why">Reset to run it again, or switch to free mode.</div>'
      capEl.dataset.done = '1'
      return
    }
    if (s.gesture) buttons.get(s.gesture)?.classList.add('want')
    capEl.innerHTML = `<b>${step + 1}/${GUIDE.length}. ${s.say}</b>${s.caption ? `<div>${s.caption}</div>` : ''}<div class="why">${s.why}</div>`
  }
  const advance = async () => {
    if (!guided || running) return
    running = true
    try {
      for (;;) {
        const s = GUIDE[step]
        if (!s) break
        if (lensText().includes(s.until)) {
          step++
          continue
        }
        if (s.auto) {
          const app = getApp()
          if (app?.demo && document.querySelector('#cap')?.getAttribute('data-ran') !== String(step)) {
            capEl.setAttribute('data-ran', String(step))
            show()
            await s.auto(app).catch(() => undefined)
          }
        }
        break
      }
    } finally {
      running = false
      show()
    }
  }
  const setMode = (g: boolean) => {
    guided = g
    document.querySelector('#m-guided')?.classList.toggle('on', g)
    document.querySelector('#m-free')?.classList.toggle('on', !g)
    document.querySelector<HTMLElement>('#guide')!.hidden = !g
    document.querySelector<HTMLElement>('#free')!.hidden = g
    show()
    void advance()
  }
  document.querySelector('#m-guided')?.addEventListener('click', () => setMode(true))
  document.querySelector('#m-free')?.addEventListener('click', () => setMode(false))
  setInterval(() => void advance(), 500)

  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-act]')) {
    b.addEventListener('click', async () => {
      const app = getApp()
      if (!app?.demo) {
        capEl.innerHTML = '<b>Enter demo mode first</b><div class="why">Tap on the setup screen.</div>'
        return
      }
      if (b.dataset.act === 'later') await app.api.demoAdvance(2).catch(() => undefined)
      else {
        await app.api
          .demoInjectEmail({
            from: 'omar@acme.example',
            subject: 'Intro: Karim <> Sara',
            snippet: 'Karim, meet Sara, who runs ops at Acme. Sara, Karim is the founder I mentioned...',
          })
          .catch(() => undefined)
        await app.api.verifyRun().catch(() => undefined)
      }
      app.goHome()
    })
  }
  document.querySelector('#reset')?.addEventListener('click', async () => {
    const app = getApp()
    if (app?.demo) await app.api.demoReset().catch(() => undefined)
    location.reload() // fresh lens state; the server gives each demo visitor a fresh seed (D28)
  })
  show()
}
