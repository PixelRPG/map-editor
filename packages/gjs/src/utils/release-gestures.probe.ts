/** The widget half of `release-gestures.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */
import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { Engine } from '../widgets/engine/engine.ts'
import { countAlive } from './live-count.probe.ts'
import { releaseGestures } from './release-gestures.ts'

export { hasDisplay } from '../widgets/editor/pixel-probe.ts'

const ROUNDS = 10

/** How many of ten thrown away widgets stayed whose gesture uses the widget. */
export function widgetsAlive(): Promise<number> {
  return countAlive(ROUNDS, () => {
    const widget = new Gtk.Box()
    const click = new Gtk.GestureClick()
    click.connect('pressed', () => widget.queue_draw())
    widget.add_controller(click)
    releaseGestures(widget)
    return widget
  })
}

/** How many of ten engine widgets stayed after leaving the editor, with the canvas and its gestures made. */
export function enginesAlive(): Promise<number> {
  Adw.init()
  const holder = new Adw.Bin()
  return countAlive(ROUNDS, () => {
    const engine = new Engine()
    holder.set_child(engine)
    void engine.initialize()
    engine.dispose()
    holder.set_child(null)
    return engine
  })
}
