/** The widget half of `swipe-past-fields.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */
import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'

import { spinRow } from '../widgets/common/preference-rows.ts'
import { controllersOf } from './controllers.ts'
import { swipePastFields } from './swipe-past-fields.ts'

export { hasDisplay } from '../widgets/editor/pixel-probe.ts'

type Awake = { before: number; down: number; after: number }

/** How a finger that lands on a field ends, and what that leaves: GTK's own listeners awake, the field open, what is selected. */
export function finger(on: 'text' | 'number', ends: 'released' | 'cancel', before = 0) {
  Adw.init()
  const row =
    on === 'text'
      ? new Adw.EntryRow({ title: 'Name', text: 'Fox' })
      : spinRow('Speed', 6, { min: 0, max: 99, step: 1 }, () => {})
  const list = new Gtk.ListBox()
  list.append(new Gtk.ListBoxRow({ child: new Gtk.Button() }))
  list.append(row)
  const window = new Gtk.Window({ child: new Gtk.ScrolledWindow({ child: list }) })
  const own = controllersOf(window, Gtk.GestureClick)
  swipePastFields(window)
  const gesture = controllersOf(window, Gtk.GestureClick).find((each) => !own.includes(each))
  window.present()
  settle()

  const text = descendants(row).find((each): each is Gtk.Text => each instanceof Gtk.Text)
  // No frame is drawn everywhere, so the window is told what is under the finger.
  Object.defineProperty(window, 'pick', { value: () => text })
  const awake = () =>
    text
      ? controllersOf(text, Gtk.Gesture).filter((each) => each.propagationPhase !== Gtk.PropagationPhase.NONE).length
      : -1
  const listeners: Awake = { before: awake(), down: 0, after: 0 }
  const [x, y] = text ? placeOfLetter(text, before, window) : [5, 5]
  gesture?.emit('pressed', 1, x, y)
  listeners.down = awake()
  if (ends === 'released') gesture?.emit('released', 1, x, y)
  else gesture?.emit('cancel', null)
  listeners.after = awake()
  settle()
  const result = {
    heardBefore: listeners.before > 0,
    heardWhileDown: listeners.down,
    allBack: listeners.after === listeners.before,
    // Not `has_focus`: headless the window never becomes the active one.
    open: window.get_focus() === text,
    selected: text?.get_selection_bounds()[0] ?? false,
    /** Where the next letter goes. */
    cursor: text?.get_position() ?? -1,
  }
  window.set_focus(null)
  window.destroy()
  return result
}

/** The place just before letter `position` of `text`, on `window`. */
function placeOfLetter(text: Gtk.Text, position: number, window: Gtk.Widget): [number, number] {
  const [strong] = text.compute_cursor_extents(position)
  const [, at] = text.compute_point(window, new Graphene.Point({ x: (strong?.get_x() ?? 0) + 1, y: 5 }))
  return [at.x, at.y]
}

/** What a number of 6 is after a finger on its + that ends like this, after `ms` on it. */
export async function fingerOnPlus(ends: 'released' | 'cancel', ms = 0): Promise<{ down: number; after: number }> {
  Adw.init()
  const row = spinRow('Speed', 6, { min: 0, max: 99, step: 1 }, () => {})
  const list = new Gtk.ListBox()
  list.append(row)
  const window = new Gtk.Window({ child: new Gtk.ScrolledWindow({ child: list }) })
  const own = controllersOf(window, Gtk.GestureClick)
  swipePastFields(window)
  const gesture = controllersOf(window, Gtk.GestureClick).find((each) => !own.includes(each))
  window.present()
  settle()
  const plus = descendants(row).find((each) => each instanceof Gtk.Button && each.has_css_class('up'))
  Object.defineProperty(window, 'pick', { value: () => plus })
  gesture?.emit('pressed', 1, 5, 5)
  if (ms > 0) await new Promise<void>((done) => setTimeout(done, ms))
  const down = row.get_value()
  if (ends === 'released') gesture?.emit('released', 1, 5, 5)
  else gesture?.emit('cancel', null)
  const after = row.get_value()
  window.destroy()
  return { down, after }
}

/** How many listeners of ours a dialog has while the window shows it, and after it was closed. */
export function dialogListeners(): { open: number; closed: number } {
  Adw.init()
  const window = new Adw.ApplicationWindow({ content: new Gtk.Label() })
  swipePastFields(window)
  const dialog = new Adw.Dialog({ child: new Gtk.Label() })
  const own = controllersOf(dialog, Gtk.GestureClick).length
  const count = () => controllersOf(dialog, Gtk.GestureClick).length - own
  window.present()
  dialog.present(window)
  const open = count()
  dialog.force_close()
  const closed = count()
  window.destroy()
  return { open, closed }
}

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function descendants(root: Gtk.Widget): Gtk.Widget[] {
  const all = [root]
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) all.push(...descendants(child))
  return all
}
