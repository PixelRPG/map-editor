// The game in a GTK window for `look-on.mjs`, which bundles this for GJS and drives it with the words it has for a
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

Object.assign(globalThis, {
  line,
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
