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
@font-face{font-family:Inter;src:url(/media/fonts/inter-latin-wght.woff2) format("woff2");font-weight:100 900;font-display:swap}
:root{color-scheme:dark;--ink:#101312;--bg:#0b0d0c;--panel:#151917;--panel2:#1b201d;--line:#262d29;--text:#eef1ee;--dim:#8f9893;--lime:#c8f55a;--lens:#3cfa44}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(1200px 600px at 30% -10%,#1a2116 0%,transparent 60%),var(--bg);color:var(--text);font:15px/1.55 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:-.005em;min-height:100vh}
a{color:inherit}
.top{position:sticky;top:0;z-index:5;background:rgba(16,19,18,.86);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.top-in{max-width:1280px;margin:0 auto;padding:12px 24px;display:flex;align-items:center;gap:16px}
.logo{display:flex;align-items:center}.logo img{height:30px;width:auto;display:block}
.tag{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--lime);border:1px solid rgba(200,245,90,.35);background:rgba(200,245,90,.08);border-radius:999px;padding:3px 10px}
.nav{margin-left:auto;display:flex;gap:6px;align-items:center}
.nav a{font-size:14px;color:var(--dim);text-decoration:none;padding:7px 12px;border-radius:999px}
.nav a:hover{color:var(--text);background:var(--panel2)}
.nav a.cta{background:var(--lime);color:var(--ink);font-weight:700}
.nav a.cta:hover{background:#d6fb76;color:var(--ink)}
.wrap{max-width:1280px;margin:0 auto;padding:28px 24px 40px;display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:28px}
@media (max-width:980px){.wrap{grid-template-columns:1fr;padding:18px 14px 32px}.nav a:not(.cta){display:none}.tag{display:none}.top-in{padding:10px 14px}.intro h1{font-size:23px}}
.nav a.cta{white-space:nowrap}
.intro h1{font-size:26px;line-height:1.2;letter-spacing:-.025em;margin:0 0 6px}
.intro h1 span{color:var(--lime)}
.intro p{color:var(--dim);margin:0 0 18px;max-width:820px;font-size:15px}
.glasses{position:relative;background:linear-gradient(160deg,#1d2320,#111413 60%);border:1px solid var(--line);border-radius:30px;padding:20px;box-shadow:0 30px 80px -30px #000,inset 0 1px 0 rgba(255,255,255,.04)}
.glasses::before{content:"";position:absolute;inset:-1px;border-radius:30px;padding:1px;background:linear-gradient(140deg,rgba(200,245,90,.35),transparent 40%);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none}
#lens{display:block;width:100%;aspect-ratio:2/1;border-radius:16px;background:#000;box-shadow:0 0 0 1px #000,0 0 60px -10px rgba(60,250,68,.18)}
.lens-meta{display:flex;justify-content:space-between;gap:10px;margin-top:12px;font-size:12px;color:var(--dim);letter-spacing:.02em}
.lens-meta b{color:var(--text);font-weight:600}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#4a524d;margin-right:6px;vertical-align:1px}
.dot.on{background:#ff5a52;box-shadow:0 0 0 4px rgba(255,90,82,.18);animation:blink 1.4s infinite}
@keyframes blink{50%{opacity:.45}}
.stepcard{margin-bottom:16px;background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:18px 20px}
.prog{height:4px;border-radius:4px;background:var(--panel2);overflow:hidden;margin-bottom:14px}
.prog i{display:block;height:100%;width:0;background:var(--lime);border-radius:4px;transition:width .45s ease}
.cap{min-height:64px}
.cap b{display:block;font-size:19px;letter-spacing:-.015em;color:#fff;margin-bottom:4px}
.cap .say{display:inline-block;margin:6px 0 8px;padding:8px 14px;border-radius:14px 14px 14px 4px;background:var(--panel2);border:1px solid var(--line);font-style:italic;color:#dfe5e0}
.cap .why{color:var(--dim);font-size:14.5px}
.trust{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.trust span{font-size:12.5px;color:var(--dim);border:1px solid var(--line);border-radius:999px;padding:5px 12px;background:rgba(255,255,255,.015)}
.trust span::before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--lime);margin-right:7px;vertical-align:1px}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:22px;padding:18px;align-self:start;position:sticky;top:76px}
@media (max-width:980px){.panel{position:static}}
.panel h2{font-size:11.5px;text-transform:uppercase;letter-spacing:.1em;color:var(--dim);margin:18px 0 10px;font-weight:700}
.panel h2:first-of-type{margin-top:16px}
.modes{display:flex;gap:4px;padding:4px;background:var(--bg);border:1px solid var(--line);border-radius:14px}
.modes button{flex:1;border:0;background:transparent;color:var(--dim);border-radius:10px;padding:9px 8px;font-weight:600}
.modes button.on{background:var(--panel2);color:var(--text);box-shadow:0 1px 0 rgba(255,255,255,.05)}
.modes button:hover{background:var(--panel2)}
.pad{display:grid;grid-template-columns:1fr 1fr;gap:8px}
button{font:inherit;color:var(--text);background:var(--panel2);border:1px solid var(--line);border-radius:12px;padding:11px 10px;cursor:pointer;touch-action:manipulation;user-select:none;transition:background .15s,border-color .15s,transform .05s;display:flex;align-items:center;justify-content:center;gap:8px}
button:hover{border-color:#36403a;background:#212723}
button:active{transform:translateY(1px)}
.pad button.on,.pad button:active{background:var(--lime);color:var(--ink);border-color:var(--lime)}
button.want{border-color:var(--lime);box-shadow:0 0 0 3px rgba(200,245,90,.22);animation:pulse 1.3s infinite}
@keyframes pulse{50%{box-shadow:0 0 0 7px rgba(200,245,90,0)}}
kbd{font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--dim);border:1px solid var(--line);border-bottom-width:2px;border-radius:5px;padding:3px 5px}
button.want kbd,button.on kbd{color:inherit;border-color:currentColor}
.wide{grid-column:1/-1}
ol{list-style:none;padding:0;margin:0;counter-reset:s;font-size:13.5px}
ol li{counter-increment:s;position:relative;padding:6px 0 6px 34px;color:var(--dim);line-height:1.35}
ol li::before{content:counter(s);position:absolute;left:0;top:4px;width:22px;height:22px;border-radius:50%;border:1px solid var(--line);display:grid;place-items:center;font-size:11px;font-weight:700;color:var(--dim)}
ol li.ok{color:#b9c2bc}ol li.ok::before{content:"\\2713";background:var(--lime);border-color:var(--lime);color:var(--ink)}
ol li.cur{color:#fff;font-weight:600}ol li.cur::before{border-color:var(--lime);color:var(--lime);box-shadow:0 0 0 3px rgba(200,245,90,.15)}
.keys,.note{color:var(--dim);font-size:12px;margin:10px 0 0}
select{width:100%;font:inherit;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:12px;padding:10px}
#reset{width:100%;margin-top:14px;background:transparent;color:var(--dim)}
#reset:hover{color:var(--text)}
footer{max-width:1280px;margin:0 auto;padding:0 24px 40px;color:var(--dim);font-size:13px;display:flex;gap:10px;flex-wrap:wrap;align-items:center}
footer img{height:18px;opacity:.85}
`

/** `getApp` returns the running app once started (the demo controls call its API with its own token). */
export function mountPreview(bridge: MockBridge, getApp: () => App | null): void {
  const root = document.querySelector<HTMLDivElement>('#app')
  if (!root) return
  document.title = 'Handshake - live demo'
  for (const [rel, href, type] of [
    ['icon', '/media/brand/favicon.svg', 'image/svg+xml'],
    ['apple-touch-icon', '/media/brand/apple-touch-icon.png', ''],
  ] as const) {
    const l = document.createElement('link')
    l.rel = rel
    l.href = href
    if (type) l.type = type
    document.head.append(l)
  }
  const style = document.createElement('style')
  style.textContent = CSS
  document.head.append(style)
  root.innerHTML = `
    <header class="top"><div class="top-in">
      <a class="logo" href="/" aria-label="Handshake home"><img src="/media/brand/handshake-horizontal-lime.svg" alt="Handshake" width="122" height="30"></a>
      <span class="tag">Live demo</span>
      <nav class="nav"><a href="/">How it works</a><a href="/privacy">Privacy</a><a class="cta" href="/link">Link your glasses</a></nav>
    </div></header>
    <div class="wrap">
      <main>
        <div class="intro">
          <h1>An agreement between two people, <span>caught as you talk.</span></h1>
          <p>Others are assistants for you. Handshake is an agreement between two people: what you say out loud gets booked, tracked, confirmed by both sides, and verified. This is the real app and server on an Even Realities G2 lens, with sample data and a scripted conversation.</p>
        </div>
        <section class="stepcard">
          <div class="prog" aria-hidden="true"><i id="prog"></i></div>
          <div class="cap" id="cap" aria-live="polite"><b>Guided demo</b><div class="why">Press the highlighted gesture. Each step says why the moment matters.</div></div>
        </section>
        <div class="glasses"><canvas id="lens" width="${W * 2}" height="${H * 2}" aria-label="Glasses display"></canvas>
          <div class="lens-meta"><span><span class="dot" id="rec-dot"></span><b>Right lens</b> · 576 × 288, firmware text widths</span><span id="mic">Mic off</span></div>
        </div>
        <div class="trust"><span>Listens only when you start it</span><span>No audio stored</span><span>Nothing sent without a hold</span><span>Both sides see what was captured</span><span>Sample data: every lens header says DEMO</span></div>
        <pre id="lens-text" aria-live="polite" style="position:absolute;left:-9999px">lens</pre>
      </main>
      <aside class="panel">
        <div class="modes"><button id="m-guided" class="on">Guided demo</button><button id="m-free">Free mode</button></div>
        <h2>Gestures</h2>
        <div class="pad">
          <button data-g="tap" title="Enter">Tap <kbd>Enter</kbd></button>
          <button data-g="double" title="Backspace">Double tap <kbd>⌫</kbd></button>
          <button data-g="up" title="Arrow up">Swipe up <kbd>↑</kbd></button>
          <button data-g="down" title="Arrow down">Swipe down <kbd>↓</kbd></button>
          <button data-g="hold" class="wide" title="Hold Space">Press and hold <kbd>Space</kbd></button>
        </div>
        <div id="guide"><h2>Steps</h2><ol id="steps"></ol></div>
        <div id="free" hidden>
          <h2>Demo controls</h2>
          <div class="pad"><button data-act="later" class="wide">Two days later</button><button data-act="intro" class="wide">Omar sends the intro email</button></div>
        </div>
        <h2>Menu (tap, then hold)</h2>
        <select id="menu" aria-label="Contextual menu"><option value="">Choose a menu item...</option></select>
        <button id="reset" class="wide">Reset demo</button>
        <p class="keys">Keys: Enter tap · Backspace double tap · arrows swipe · hold Space · 1-6 menu</p>
      </aside>
    </div>
    <footer><img src="/media/brand/handshake-symbol-white.svg" alt="" width="18" height="18"><span>Handshake for Even Realities G2 · Track 04: AI Assistants &amp; Work · Google Calendar, Gmail, Drive</span></footer>`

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
      micEl.textContent = bridge.micOn ? 'Listening: the scripted conversation is playing' : 'Mic off'
    document.querySelector('#rec-dot')?.classList.toggle('on', bridge.micOn)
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
  const progEl = document.querySelector<HTMLElement>('#prog')
  const show = () => {
    if (progEl) progEl.style.width = `${Math.round((Math.min(step, GUIDE.length) / GUIDE.length) * 100)}%`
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
    capEl.innerHTML = `<b>${step + 1}/${GUIDE.length}. ${s.say}</b>${s.caption ? `<div class="say">${s.caption}</div>` : ''}<div class="why">${s.why}</div>`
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
