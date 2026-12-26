/** The widget half of `new-thing-place.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

import { openGame } from './names.probe.ts'

export { hasDisplay } from './display.probe.ts'

const MAP = 'kokiri-forest'

function press(widget: Gtk.Widget | null | undefined, label: string): boolean {
  if (!widget) return false
  if (widget instanceof Gtk.Button) {
    const words = (at: Gtk.Widget | null): boolean => {
      if (!at) return false
      if (at instanceof Gtk.Label && at.label === label) return true
      for (let child = at.get_first_child(); child; child = child.get_next_sibling()) if (words(child)) return true
      return false
    }
    if (words(widget)) {
      widget.emit('clicked')
      return true
    }
  }
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling())
    if (press(child, label)) return true
  return false
}

/** The view must not change: going to another one starts at once with the dialog. */
const SETTLED_MS = 300
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** The view one is in after "New thing" on the map was opened, closed, opened again and answered. */
export async function placesOfNewThing() {
  const { window, parts, act, close } = await openGame()
  const { _router: router } = parts as unknown as { _router: { currentView: string | null } }
  act('open-scene-by-id', MAP)
  await until(() => router.currentView === 'map')
  const start = router.currentView
  const dialog = () => window.get_visible_dialog()
  act('new-thing')
  await until(() => dialog() !== null)
  await pause(SETTLED_MS)
  const above = [dialog()?.title, router.currentView]
  dialog()?.force_close()
  await until(() => dialog() === null)
  await pause(SETTLED_MS)
  const closed = router.currentView
  act('new-thing')
  await until(() => press(dialog(), 'Sign'))
  await until(() => press(dialog(), 'Create'))
  await until(() => router.currentView !== 'map')
  const made = router.currentView
  close()
  return { start, above, closed, made }
}
