import type Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { SignalScope, scrollRectAlong } from '@pixelrpg/gjs'

/** So soon after it went a widget is back, if only the window was laid out anew: a slow phone may take a second or two. */
const BACK_WITHIN_MS = 5000

type Field = Gtk.Text | Gtk.TextView

/**
 * Whoever types goes on typing, and sees it, when the keyboard of a phone comes
 * up. That takes half of the window away, and GTK looks after neither:
 *
 * - It scrolls to a field as the field gets the focus, which is before the
 *   keyboard is there. So the field is brought back into sight with each change
 *   of the room around it.
 * - A window that gets low passes a breakpoint, for which libadwaita hides the
 *   whole page for a moment. After it the focus is on some button, and the
 *   keyboard goes down again: nobody could ever type. Or it is in a field nobody
 *   asked for, and the keyboard comes up. So it goes back to where it was.
 */
export function keepTypingPlace(window: Adw.ApplicationWindow, backWithinMs = BACK_WITHIN_MS): void {
  let place: Gtk.Widget | null = null
  let isLooking = false
  /** Of the place itself, of the room around it, and of the one that went off the screen with the focus on it. */
  const itself = new SignalScope()
  const around = new SignalScope()
  const lost = new SignalScope()

  const reveal = () => {
    const field = place
    if (isLooking || !isField(field)) return
    isLooking = true
    // The room has changed, and the frame that lays the page out in it is still running.
    field.add_tick_callback(() => {
      isLooking = false
      if (window.get_focus() === field) showWhereOneTypes(field)
      return GLib.SOURCE_REMOVE
    })
  }

  /** Not before the field is shown: a dialog may get its focus first and be put together after that. */
  const watchRoom = () => {
    around.disconnectAll()
    if (!isField(place)) return
    for (let up = place.get_parent(); up; up = up.get_parent()) {
      if (up instanceof Gtk.Viewport && up.vadjustment) around.connect(up.vadjustment, 'notify::page-size', reveal)
    }
  }

  const waitFor = (gone: Gtk.Widget) => {
    lost.disconnectAll()
    // `disposeLastFocus` takes what a closed dialog had in mind: the last moment at which GJS lets us touch it.
    lost.connect(gone, 'destroy', () => lost.disconnectAll())
    lost.connectUntil(gone, 'map', () => {
      // libadwaita gives the focus away right after this.
      const idle = GLib.idle_add(GLib.PRIORITY_HIGH_IDLE, () => {
        lost.disconnectAll()
        if (gone.get_mapped() && window.get_focus() !== gone) focusAgain(gone)
        reveal()
        return GLib.SOURCE_REMOVE
      })
      lost.onEnd(() => endSource(idle))
      return true
    })
    // What is closed for good is not held on to.
    const timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, backWithinMs, () => {
      lost.disconnectAll()
      return GLib.SOURCE_REMOVE
    })
    lost.onEnd(() => endSource(timeout))
  }

  const follow = (next: Gtk.Widget | null) => {
    itself.disconnectAll()
    place = next
    isLooking = false
    watchRoom()
  }

  window.connect('notify::focus-widget', () => {
    const focus = window.get_focus()
    if (focus === place) return
    follow(focus)
    if (!focus) return
    itself.connect(focus, 'unmap', () => waitFor(focus))
    itself.connect(focus, 'map', watchRoom)
    itself.connect(focus, 'destroy', () => follow(null))
  })
  // They went on themselves, and what they do now counts.
  const press = new Gtk.GestureClick({ button: 0, propagationPhase: Gtk.PropagationPhase.CAPTURE })
  press.connect('pressed', () => lost.disconnectAll())
  window.add_controller(press)
  const keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
  keys.connect('key-pressed', () => {
    lost.disconnectAll()
    return false
  })
  window.add_controller(keys)
}

/** A source that has run is gone already. */
function endSource(id: number): void {
  if (GLib.MainContext.default().find_source_by_id(id)) GLib.source_remove(id)
}

function isField(widget: Gtk.Widget | null): widget is Field {
  return (widget instanceof Gtk.Text || widget instanceof Gtk.TextView) && widget.editable
}

/** Not `grab_focus`, which marks the whole text, and the next letter would replace it. */
function focusAgain(field: Gtk.Widget): void {
  if (!(field instanceof Gtk.Text)) {
    field.grab_focus()
    return
  }
  const [isMarked, from, to] = field.get_selection_bounds()
  const at = field.get_position()
  field.grab_focus_without_selecting()
  if (isMarked) field.select_region(at === from ? to : from, at)
  else field.set_position(at)
}

/** The row of the field with its title; of a long text the line with the cursor. */
function showWhereOneTypes(field: Field): void {
  if (field instanceof Gtk.TextView) {
    const { buffer } = field
    const line = field.get_iter_location(buffer.get_iter_at_mark(buffer.get_insert()))
    const [x, y] = field.buffer_to_window_coords(Gtk.TextWindowType.WIDGET, line.x, line.y)
    scrollRectAlong(field, { x, y, width: line.width, height: line.height })
    return
  }
  const row = field.get_ancestor(Gtk.ListBoxRow.$gtype) ?? field
  scrollRectAlong(row, { x: 0, y: 0, width: row.get_width(), height: row.get_height() })
}
