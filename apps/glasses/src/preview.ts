import type { MockBridge } from './bridge/mock.ts'

/** Minimal preview: shows the three containers as text. The full canvas preview (S3) lives in /preview. */
export function mountPreview(bridge: MockBridge): void {
  const el = document.querySelector<HTMLDivElement>('#app')
  if (!el) return
  el.style.cssText = 'font: 15px monospace; white-space: pre; background: #000; color: #3cfa44; padding: 12px'
  bridge.onChange = () => {
    const b = bridge.page?.boxes ?? []
    el.textContent = b.map(x => x.content).join('\n────────\n')
  }
  window.addEventListener('keydown', e => {
    if (e.key === 'ArrowUp') bridge.up()
    else if (e.key === 'ArrowDown') bridge.down()
    else if (e.key === 'Enter') bridge.tap()
    else if (e.key === 'Backspace') bridge.double()
  })
}
