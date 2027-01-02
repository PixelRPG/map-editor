// The game in a GTK window for `look-on.mjs` and `play-along.mjs`, which bundle this for GJS and drive it with the words they have for a
// page (`answer.mjs`): the widget the maker plays in, without anything of the maker around it.
import '@gjsify/webrtc/register'
import { ResizeMapCommand, StoragePlayerOptions } from '@pixelrpg/engine'
import * as line from '@pixelrpg/engine/line'
import { Engine } from '@pixelrpg/gjs'
import Adw from 'gi://Adw?version=1'
import GLib from 'gi://GLib?version=2.0'
import Gtk from 'gi://Gtk?version=4.0'
import { answerStdin } from './answer.mjs'
import { handsOn } from './window-hands.mjs'

Adw.init()
const loop = new GLib.MainLoop(null, false)
const widget = new Engine()

Object.assign(globalThis, {
  line,
  ...handsOn(() => widget),
  /** As the dialog of the maker does it. */
  resizeMap(bounds) {
    const { pixelrpg } = globalThis
    return pixelrpg.executeCommand(ResizeMapCommand.of(pixelrpg.excalibur.currentScene.mapResource, bounds))
  },
  /** `sounds`: the folder of the engine. They play, and nobody at this machine hears them. */
  async open(project, width, height, sounds) {
    const options = new StoragePlayerOptions()
    options.set({ muted: true })
    widget.setPlayerOptions(options)
    widget.setSoundAssetRoot(sounds)
    const window = new Gtk.Window({ child: widget, defaultWidth: width, defaultHeight: height, decorated: false })
    window.present()
    await widget.initialize()
    await widget.loadProject(project, { playsAtOnce: true })
    globalThis.pixelrpg = widget.excalibur
    return globalThis.pixelrpg.openGame()
  },
})
answerStdin(() => loop.quit())
loop.run()
