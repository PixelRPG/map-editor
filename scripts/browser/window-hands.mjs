// The keys, the finger and the frames of a game in a GTK window, for a process that is driven from outside (`answer.mjs`).
import GLib from 'gi://GLib?version=2.0'

const canvas = () => globalThis.pixelrpg.excalibur.canvas

/** As `@gjsify/event-bridge` hands on what GTK hears: nobody can press a key of a window from outside. */
const key = (type) => (code) => {
  const init = { code, key: code.replace(/^Key/, ''), bubbles: true, cancelable: true }
  for (const target of [canvas(), globalThis.__gjsify_globalEventTarget])
    target.dispatchEvent(new KeyboardEvent(type, init))
  return true
}
let finger = [0, 0]
const touch =
  (type, button, buttons) =>
  (x = finger[0], y = finger[1]) => {
    finger = [x, y]
    const at = { clientX: x, clientY: y, offsetX: x, offsetY: y, screenX: x, screenY: y }
    const init = { pointerId: 2, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true }
    canvas().dispatchEvent(new PointerEvent(type, { ...init, ...at, button, buttons }))
    return true
  }

/** For a game that rests and draws nothing. */
const REST_MS = 100
/** `requestAnimationFrame` of a GTK window keeps one callback only: ours would take the place of the game's, which then stands still. */
function nextFrame(done) {
  const { excalibur } = globalThis.pixelrpg
  const go = () => {
    clearTimeout(timer)
    excalibur.off('postframe', go)
    done()
  }
  const timer = setTimeout(go, REST_MS)
  excalibur.on('postframe', go)
}

/** The words `devices.mjs` has for a page, for the game that `widgetNow` says. */
export const handsOn = (widgetNow) => ({
  nextFrame,
  keyDown: key('keydown'),
  keyUp: key('keyup'),
  fingerDown: touch('pointerdown', 0, 1),
  fingerMove: touch('pointermove', -1, 1),
  fingerUp: touch('pointerup', 0, 0),
  async picture() {
    const png = await widgetNow().captureCanvasPng()
    return png && GLib.base64_encode(png)
  },
})
