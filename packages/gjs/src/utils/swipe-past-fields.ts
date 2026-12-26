import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'

import { controllersOf } from './controllers.ts'
import { SignalScope } from './signal-scope.ts'

/**
 * Let a swipe that begins on a text or number field scroll the page, in the
 * whole `window`. GTK's fields take a finger the moment it comes down, so the
 * page never moves and the keyboard comes up instead. Here a field is quiet
 * until the finger lifts, and only a tap opens it. One that somebody types in
 * already keeps the finger, to put the cursor somewhere else. The − and + of a
 * number are the same: they take their step when the finger lifts, and go on
 * stepping under one that rests.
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
  let step: Stepping | null = null
  const lifted = () => {
    step?.stop()
    step = null
    speakAgain?.()
    speakAgain = null
    touched = null
  }
  signals.connect(finger, 'pressed', (_gesture, _count: number, x: number, y: number) => {
    lifted()
    const button = stepButtonAt(window, x, y)
    if (button) {
      speakAgain = hush(button.widget, button.spin)
      // It rests, so it is no swipe: the page is not to go away under it.
      step = new Stepping(button, () => finger.set_state(Gtk.EventSequenceState.CLAIMED))
      return
    }
    const field = closedFieldAt(window, x, y)
    if (!field) return
    touched = field.text
    speakAgain = hush(field.text, field.outer)
  })
  signals.connect(finger, 'released', (_gesture, _count: number, x: number, y: number) => {
    const text = touched
    step?.tap()
    // The list around the field would answer the tap too, and select everything.
    if (text || step) finger.set_state(Gtk.EventSequenceState.CLAIMED)
    lifted()
    if (!text) return
    // Before the field opens: it may scroll then.
    const position = positionAt(text, window, x, y)
    // With everything selected, the next key would replace it all.
    text.grab_focus_without_selecting()
    text.set_position(position)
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

interface StepButton {
  readonly widget: Gtk.Widget
  readonly spin: Gtk.SpinButton
  readonly way: Gtk.SpinType
}

/** The − or + of a number at a place where a page scrolls. */
function stepButtonAt(window: Gtk.Widget, x: number, y: number): StepButton | null {
  let widget: Gtk.Widget | null = window.pick(x, y, Gtk.PickFlags.DEFAULT)
  while (widget && !(widget.get_parent() instanceof Gtk.SpinButton)) widget = widget.get_parent()
  if (!(widget instanceof Gtk.Button) || !widget.get_ancestor(Gtk.ScrolledWindow.$gtype)) return null
  const spin = widget.get_parent() as Gtk.SpinButton
  return { widget, spin, way: widget.has_css_class('up') ? Gtk.SpinType.STEP_FORWARD : Gtk.SpinType.STEP_BACKWARD }
}

/** As long as a button of GTK waits, and as fast as one goes on. */
const REST_MS = 500
const REPEAT_MS = 80

/** A finger on − or +. */
class Stepping {
  private _timer: number
  private _repeats = false

  constructor(
    private readonly _button: StepButton,
    onRest: () => void,
  ) {
    this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REST_MS, () => {
      this._repeats = true
      onRest()
      this._step()
      this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REPEAT_MS, () => {
        this._step()
        return GLib.SOURCE_CONTINUE
      })
      return GLib.SOURCE_REMOVE
    })
  }

  /** Lifted before it rested. */
  tap(): void {
    if (!this._repeats) this._step()
  }

  stop(): void {
    if (this._timer) GLib.source_remove(this._timer)
    this._timer = 0
  }

  private _step(): void {
    this._button.spin.spin(this._button.way, 0)
  }
}

function textOf(field: Gtk.Widget): Gtk.Text | null {
  if (field instanceof Gtk.Text) return field
  // A number row hands on to its spin button, and that to its text.
  const inner = (field as Adw.EntryRow | Adw.SpinRow | Gtk.SpinButton).get_delegate()
  return inner ? textOf(inner as unknown as Gtk.Widget) : null
}

/** Between which letters of `text` a finger on `window` is; the end (`-1`) where nobody can say. */
function positionAt(text: Gtk.Text, window: Gtk.Widget, x: number, y: number): number {
  const [ok, at] = window.compute_point(text, new Graphene.Point({ x, y }))
  if (!ok) return -1
  // Every place is looked at: in a language from right to left they do not go up.
  const places = Array.from({ length: text.get_text_length() + 1 }, (_, position) => {
    const [strong] = text.compute_cursor_extents(position)
    return Math.abs((strong?.get_x() ?? 0) - at.x)
  })
  return places.lastIndexOf(Math.min(...places))
}

/**
 * Take the finger from everything between `inner` and its row. Returns what
 * gives it back. Who listens on the row before what is in it does, only listens.
 */
function hush(inner: Gtk.Widget, outer: Gtk.Widget): () => void {
  const quiet: [Gtk.Gesture, Gtk.PropagationPhase][] = []
  for (let at: Gtk.Widget | null = inner; at; at = at === outer ? null : at.get_parent()) {
    for (const gesture of controllersOf(at, Gtk.Gesture)) {
      if (at !== inner && gesture.get_propagation_phase() === Gtk.PropagationPhase.CAPTURE) continue
      quiet.push([gesture, gesture.get_propagation_phase()])
      gesture.set_propagation_phase(Gtk.PropagationPhase.NONE)
    }
  }
  return () => {
    for (const [gesture, phase] of quiet) gesture.set_propagation_phase(phase)
  }
}
