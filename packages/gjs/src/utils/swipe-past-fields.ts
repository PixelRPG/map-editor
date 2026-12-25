import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { controllersOf } from './controllers.ts'
import { SignalScope } from './signal-scope.ts'

/**
 * Let a swipe that begins on a text or number field scroll the page, in the
 * whole `window`. GTK's fields take a finger the moment it comes down, so the
 * page never moves and the keyboard comes up instead. Here a field is quiet
 * until the finger lifts, and only a tap opens it. One that somebody types in
 * already keeps the finger, to put the cursor somewhere else.
 *
 * An open dialog keeps every finger to itself, and the window around it hears
 * nothing: so each dialog the window shows gets the same.
 */
export function swipePastFields(window: Gtk.Widget): void {
  listen(window)
  if (!(window instanceof Adw.ApplicationWindow)) return
  let stop: (() => void) | null = null
  window.connect('notify::visible-dialog', () => {
    stop?.()
    const dialog = window.get_visible_dialog()
    stop = dialog && listen(dialog)
  })
}

/** Listen on `window`, or on a dialog in it. Returns what ends it. */
function listen(window: Gtk.Widget): () => void {
  const signals = new SignalScope()
  const finger = new Gtk.GestureClick({ touchOnly: true, propagationPhase: Gtk.PropagationPhase.CAPTURE })
  let speakAgain: (() => void) | null = null
  let touched: Gtk.Text | null = null
  const lifted = () => {
    speakAgain?.()
    speakAgain = null
    touched = null
  }
  signals.connect(finger, 'pressed', (_gesture, _count: number, x: number, y: number) => {
    lifted()
    const field = closedFieldAt(window, x, y)
    if (!field) return
    touched = field.text
    speakAgain = hush(field)
  })
  signals.connect(finger, 'released', () => {
    const text = touched
    // The list around the field would answer the tap too, and select everything.
    if (text) finger.set_state(Gtk.EventSequenceState.CLAIMED)
    lifted()
    if (!text) return
    // With everything selected, the next key would replace it all.
    text.grab_focus_without_selecting()
    text.set_position(-1)
  })
  // After `released`, which GTK sends from its own answer to `end`.
  const last = finger.connect_after('end', lifted)
  // The page took the finger: it scrolls.
  signals.connect(finger, 'cancel', lifted)
  window.add_controller(finger)
  return () => {
    lifted()
    signals.disconnectAll()
    finger.disconnect(last)
    window.remove_controller(finger)
  }
}

interface Field {
  readonly text: Gtk.Text
  /** What the finger may be on: the row around the text, or the text alone. */
  readonly outer: Gtk.Widget
}

/** The field at a place where a page scrolls, unless it is open or the finger is on a button in it. */
function closedFieldAt(window: Gtk.Widget, x: number, y: number): Field | null {
  let outer: Gtk.Widget | null = null
  for (let at = window.pick(x, y, Gtk.PickFlags.DEFAULT); at; at = at.get_parent()) {
    if (at instanceof Gtk.Button && !outer) return null
    if (at instanceof Adw.EntryRow || at instanceof Adw.SpinRow || (at instanceof Gtk.Text && !outer)) outer = at
    if (outer && at instanceof Gtk.ScrolledWindow) {
      const text = textOf(outer)
      return text && !text.has_focus ? { text, outer } : null
    }
  }
  return null
}

function textOf(field: Gtk.Widget): Gtk.Text | null {
  if (field instanceof Gtk.Text) return field
  // A number row hands on to its spin button, and that to its text.
  const inner = (field as Adw.EntryRow | Adw.SpinRow | Gtk.SpinButton).get_delegate()
  return inner ? textOf(inner as unknown as Gtk.Widget) : null
}

/**
 * Take the finger from everything between the text and its row. Returns what
 * gives it back. Who listens on the row before its text does, only listens.
 */
function hush({ text, outer }: Field): () => void {
  const quiet: [Gtk.Gesture, Gtk.PropagationPhase][] = []
  for (let at: Gtk.Widget | null = text; at; at = at === outer ? null : at.get_parent()) {
    for (const gesture of controllersOf(at, Gtk.Gesture)) {
      if (at !== text && gesture.get_propagation_phase() === Gtk.PropagationPhase.CAPTURE) continue
      quiet.push([gesture, gesture.get_propagation_phase()])
      gesture.set_propagation_phase(Gtk.PropagationPhase.NONE)
    }
  }
  return () => {
    for (const [gesture, phase] of quiet) gesture.set_propagation_phase(phase)
  }
}
