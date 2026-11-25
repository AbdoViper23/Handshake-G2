import type { Bridge, TextBox } from '../bridge/types.ts'

// Dev-only render lab (?gallery=lab): glyph and border candidates, checked in the simulator before use.
const box = (id: number, y: number, h: number, content: string, extra: Partial<TextBox> = {}): TextBox => ({
  id,
  name: `l${id}`,
  x: 0,
  y,
  w: 576,
  h,
  capture: id === 1,
  content,
  color: 4,
  padding: 4,
  ...extra,
})

export const LAB: TextBox[][] = [
  [
    box(1, 0, 34, 'Cursor: > Book 4:00 PM | ▶ Book 4:00 PM | ► Book'),
    box(2, 34, 34, 'Checks: [x] [ ] | ■ □ | ● ○ | ✓ ✔ | ★ ☆'),
    box(3, 68, 34, 'Bars: ━━━━━━━━──────── █▇▆▅▄▃▂▁ ▓▒░'),
    box(4, 102, 34, 'Punct: · • — – … ’ “quoted” ← → ↑ ↓ ▲ ▼ ◀'),
    box(5, 136, 34, 'Rec: ● REC 02:14 | ○ REC | ◉ REC | REC 02:14', { color: 3 }),
    box(6, 170, 34, 'Brightness 2: Tap choose | Swipe move | 2x back', { color: 2 }),
    box(7, 204, 34, 'Brightness 1: hint text at level one', { color: 1 }),
    box(8, 238, 50, 'Brightness 0: level zero'.concat(''), { color: 0 }),
  ],
  [
    box(1, 0, 34, 'DEMO | CONFLICT | REC 02:14', { color: 3, padding: 3 }),
    box(2, 34, 33, 'Tue 3:00 PM clashes with Sara', { padding: 3 }),
    box(3, 67, 33, 'Sara - Acme sync 2:30-3:30', { color: 3, padding: 3 }),
    box(4, 102, 120, '▶ Book 4:00 PM\n   Book 5:00 PM\n   Book 3:00 anyway, note to Sara\n   Keep Sara', {
      x: 2,
      w: 572,
      padding: 4,
      border: { width: 2, color: 8, radius: 6 },
    }),
    box(5, 254, 34, 'Tap choose | Swipe move | 2x later', { color: 2, padding: 3 }),
  ],
  [
    box(1, 0, 34, 'Border width 1 color 15 radius 0', { padding: 3 }),
    box(2, 36, 50, 'width 1, color 5, radius 4', { border: { width: 1, color: 5, radius: 4 }, padding: 6 }),
    box(3, 90, 50, 'width 2, color 10, radius 8', { border: { width: 2, color: 10, radius: 8 }, padding: 6 }),
    box(4, 144, 50, 'width 3, color 15, radius 10', {
      border: { width: 3, color: 15, radius: 10 },
      padding: 6,
    }),
    box(5, 198, 88, '■ Meeting Tue 4:00 PM + invite\n□ Omar owes: intro to Sara ?', {
      border: { width: 2, color: 6, radius: 6 },
      padding: 6,
    }),
  ],
]

export async function runLab(bridge: Bridge): Promise<void> {
  let i = 0
  const show = async (first: boolean) => {
    const page = { boxes: LAB[i]!, menu: [] }
    if (first) await bridge.createStartUpPage(page)
    else await bridge.rebuildPage(page)
    console.info(`GALLERY ${i + 1}/${LAB.length} lab-${i + 1}`)
  }
  bridge.onEvent(() => {
    i = (i + 1) % LAB.length
    void show(false)
  })
  await show(true)
}
