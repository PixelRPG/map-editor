/** The widget half of `last-focus.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'
import { discard, discardWhenClosed } from './discard.ts'
import { disposeLastFocus, rememberLastFocus } from './last-focus.ts'
import { countAlive, onScreen, turn } from './live-count.probe.ts'

export { hasDisplay } from '../widgets/editor/pixel-probe.ts'

const WIDE = 800
const NARROW = 400

const FIELDS = {
  button: () => new Gtk.Button({ label: 'Go' }),
  entry: () => new Gtk.Entry(),
  row: () => new Adw.EntryRow({ title: 'Name' }),
  number: () => new Adw.SpinRow({ title: 'Speed', adjustment: new Gtk.Adjustment({ upper: 9, stepIncrement: 1 }) }),
  text: () => new Gtk.TextView(),
} as const

export type Field = keyof typeof FIELDS

/** What happened to the widget with the focus while the spec still holds it, which the garbage collector may do as well. */
export interface Fate {
  /** How often it was disposed. */
  disposed: number
  /** Whether that was inside what is thrown away, while it was still whole. */
  whileWhole: boolean
  /** Whether the widget around it still counts it as its child. */
  isInPlace: boolean
}

export interface Way {
  /** The window does not become narrow while the dialog is open. */
  staysWide?: boolean
  /** Before the dialog closes, `field` moves somewhere else. */
  movesOut?: boolean
  /** The row around `field` is taken out of its list while the dialog is open, or as it closes. */
  thrownAway?: 'before' | 'as it closes'
  /** The dialog is one that opens again. */
  isKept?: boolean
}

export function inDialog(field: Field, { staysWide, movesOut, thrownAway, isKept }: Way = {}): Promise<Fate> {
  return inWindow(async (window) => {
    const widget = FIELDS[field]()
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
    const list = new Gtk.Box()
    const row = thrownAway ? new Adw.Bin({ child: widget }) : widget
    list.append(row)
    box.append(list)
    const dialog = new Adw.Dialog({ child: box, contentWidth: 600, widthRequest: 200, heightRequest: 200 })
    dialog.add_breakpoint(narrow())
    // The window of the app remembers for those as well.
    if (isKept) rememberLastFocus(window)
    else discardWhenClosed(dialog)
    dialog.present(window)
    const fate = await focused(widget, window)
    if (!staysWide) await becomeNarrow(window, dialog)
    if (movesOut) {
      list.remove(widget)
      window.set_content(widget)
    }
    if (thrownAway === 'before') list.remove(row)
    if (thrownAway === 'as it closes') dialog.connect('closed', () => list.remove(row))
    const parts = fate.watch(() => dialog.get_child() === box)
    dialog.force_close()
    await until(() => !dialog.get_mapped())
    // For those that prove that nothing happens: the idle after the dialog is gone comes at once.
    await turn(60)
    const answer = parts()
    // What stayed would write into freed memory here as well.
    if (movesOut) {
      window.set_content(null)
      list.append(widget)
    }
    disposeLastFocus(dialog)
    return answer
  })
}

/** What is around the field had the focus at a switch as well, and first. How often either was disposed. */
export function inWhatHadTheFocus(field: Field): Promise<{ around: number; field: number }> {
  return inWindow(async (window) => {
    const widget = FIELDS[field]()
    const box = new Gtk.Box({ focusable: true })
    box.append(widget)
    const dialog = discardWhenClosed(
      new Adw.Dialog({ child: box, contentWidth: 600, widthRequest: 200, heightRequest: 200 }),
    )
    dialog.add_breakpoint(narrow())
    dialog.present(window)
    const around = await focused(box, window)
    await becomeNarrow(window, dialog)
    await until(() => widget.get_mapped())
    const inside = await focused(widget, window)
    window.set_default_size(WIDE, 500)
    await until(() => dialog.get_current_breakpoint() === null)
    const fates = [around, inside].map((fate) => fate.watch(() => true))
    dialog.force_close()
    await until(() => !dialog.get_mapped())
    await turn(60)
    const [first, second] = fates.map((fate) => fate().disposed)
    return { around: first, field: second }
  })
}

/** A row of a list has the focus itself and is thrown away while its dialog is open. How often it was disposed. */
export function inRowThrownAway(): Promise<number> {
  return inWindow(async (window) => {
    const row = new Gtk.ListBoxRow({ child: new Gtk.Label({ label: 'Row' }) })
    const list = new Gtk.ListBox()
    list.append(row)
    const dialog = discardWhenClosed(
      new Adw.Dialog({ child: list, contentWidth: 600, widthRequest: 200, heightRequest: 200 }),
    )
    dialog.add_breakpoint(narrow())
    dialog.present(window)
    const fate = await focused(row, window)
    await becomeNarrow(window, dialog)
    const parts = fate.watch(() => true)
    discard(list, row)
    dialog.force_close()
    await until(() => !dialog.get_mapped())
    await turn(60)
    return parts().disposed
  })
}

/** What had the focus in a page of the window is thrown away long before the window closes. */
export function inPageOfWindow(): Promise<number> {
  return inWindow(async () => {
    const button = new Gtk.Button({ label: 'Go' })
    const box = new Gtk.Box()
    box.append(button)
    const window = new Adw.Window({ content: box, defaultWidth: WIDE, defaultHeight: 500, widthRequest: 200 })
    window.add_breakpoint(narrow())
    rememberLastFocus(window)
    window.present()
    const fate = await focused(button, window)
    await becomeNarrow(window, window)
    const parts = fate.watch(() => true)
    discard(box, button)
    window.set_visible(false)
    disposeLastFocus(window)
    window.destroy()
    return parts().disposed
  })
}

/** The same for a whole window that is closed. */
export function inClosedWindow(field: Field): Promise<Fate> {
  return inWindow(async () => {
    const widget = FIELDS[field]()
    const box = new Gtk.Box()
    box.append(widget)
    const window = new Adw.Window({ content: box, defaultWidth: WIDE, defaultHeight: 500, widthRequest: 200 })
    window.add_breakpoint(narrow())
    rememberLastFocus(window)
    window.present()
    const fate = await focused(widget, window)
    await becomeNarrow(window, window)
    const parts = fate.watch(() => window.get_content() === box)
    window.set_visible(false)
    disposeLastFocus(window)
    window.destroy()
    return parts()
  })
}

/** Fields that stay although they were taken out of an open dialog, which had them in mind. */
export function fieldsAlive(): Promise<number> {
  return inWindow(async (window) => {
    const box = new Gtk.Box()
    const dialog = discardWhenClosed(
      new Adw.Dialog({ child: box, contentWidth: 600, widthRequest: 200, heightRequest: 200 }),
    )
    dialog.add_breakpoint(narrow())
    dialog.present(window)
    const alive = await countAlive(3, async () => {
      window.set_default_size(WIDE, 500)
      await until(() => dialog.get_current_breakpoint() === null)
      const entry = new Gtk.Entry()
      box.append(entry)
      await focused(entry, window)
      await becomeNarrow(window, dialog)
      // Shown again, or the dialog holds what had the focus itself.
      await until(() => entry.get_mapped())
      const other = new Gtk.Button()
      box.append(other)
      dialog.set_focus(other)
      await turn(60)
      box.remove(entry)
      return entry
    })
    dialog.force_close()
    return alive
  })
}

function narrow(): Adw.Breakpoint {
  return new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 500sp') })
}

async function becomeNarrow(window: Adw.Window, part: Adw.Dialog | Adw.Window): Promise<void> {
  window.set_default_size(NARROW, 500)
  await until(() => part.get_current_breakpoint() !== null)
}

async function focused(widget: Gtk.Widget, window: Adw.Window) {
  await onScreen(widget)
  widget.grab_focus()
  await until(() => window.get_focus() === widget || !!window.get_focus()?.is_ancestor(widget))
  // A text field gives the focus to the text in it.
  const focus = window.get_focus() as Gtk.Widget
  const children = (focus.get_parent() as Gtk.Widget).observe_children()
  const before = children.get_n_items()
  let disposed = 0
  let whileWhole = false
  return {
    watch: (isWhole: () => boolean) => {
      focus.connect('destroy', () => {
        disposed++
        whileWhole = isWhole()
      })
      return (): Fate => ({ disposed, whileWhole, isInPlace: children.get_n_items() === before })
    },
  }
}

async function inWindow<T>(run: (window: Adw.Window) => Promise<T>): Promise<T> {
  Adw.init()
  const settings = Gtk.Settings.get_default() as Gtk.Settings
  const moves = settings.gtk_enable_animations
  settings.gtk_enable_animations = false
  const window = new Adw.Window({ content: new Adw.Bin(), defaultWidth: WIDE, defaultHeight: 500, widthRequest: 200 })
  window.present()
  try {
    await onScreen(window)
    return await run(window)
  } finally {
    window.destroy()
    settings.gtk_enable_animations = moves
  }
}
