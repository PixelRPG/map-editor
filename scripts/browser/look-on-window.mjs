// The game in a GTK window for `look-on.mjs` and `play-along.mjs`, which bundle this for GJS and drive it with the words they have for a
// page (`answer.mjs`): the widget the maker plays in, without anything of the maker around it.
import '@gjsify/webrtc/register'
import * as line from '@pixelrpg/engine/line'
import { Engine } from '@pixelrpg/gjs'
import Adw from 'gi://Adw?version=1'
import GLib from 'gi://GLib?version=2.0'
import Gtk from 'gi://Gtk?version=4.0'
import { answerStdin } from './answer.mjs'

Adw.init()
const loop = new GLib.MainLoop(null, false)
const widget = new Engine()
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

Object.assign(globalThis, {
  line,
  nextFrame,
  keyDown: key('keydown'),
  keyUp: key('keyup'),
  fingerDown: touch('pointerdown', 0, 1),
  fingerMove: touch('pointermove', -1, 1),
  fingerUp: touch('pointerup', 0, 0),
  async open(project, width, height) {
    const window = new Gtk.Window({ child: widget, defaultWidth: width, defaultHeight: height, decorated: false })
    window.present()
    await widget.initialize()
    await widget.loadProject(project, { playsAtOnce: true })
    globalThis.pixelrpg = widget.excalibur
    return globalThis.pixelrpg.openGame()
  },
  async picture() {
    const png = await widget.captureCanvasPng()
    return png && GLib.base64_encode(png)
  },
})
answerStdin(() => loop.quit())
loop.run()
