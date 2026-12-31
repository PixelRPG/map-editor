/** The widget half of `typing-place.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'
import { discardWhenClosed, disposeLastFocus, keepOutOfFields, rememberLastFocus } from '@pixelrpg/gjs'

import { keepTypingPlace } from './typing-place.ts'

export { hasDisplay } from './display.probe.ts'

const UPRIGHT = { width: 360, height: 640, low: 340 }
const ON_ITS_SIDE = { width: 640, height: 360, low: 180 }
export const PHONES = { upright: UPRIGHT, 'on its side': ON_ITS_SIDE }
export type Phone = keyof typeof PHONES

const frames = (widget: Gtk.Widget, count: number) =>
  new Promise<void>((done) => {
    let left = count
    widget.add_tick_callback(() => {
      left -= 1
      if (left > 0) return true
      done()
      return false
    })
  })

/** A page as the maker has them: a long list in a navigation view, below the breakpoint of a low window. */
async function page(phone: Phone, backWithinMs?: number) {
  Adw.init()
  const { width, height, low } = PHONES[phone]
  const list = new Gtk.ListBox()
  const rows = Array.from({ length: 12 }, (_, i) => new Adw.EntryRow({ title: `Row ${i}`, text: 'Hello' }))
  for (const row of rows) list.append(row)
  const words = new Gtk.TextView({ heightRequest: 400 })
  words.buffer.set_text(Array.from({ length: 12 }, (_, i) => `Line ${i}`).join('\n'), -1)
  const both = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, marginTop: 40 })
  both.append(list)
  both.append(words)
  const view = new Adw.ToolbarView({ content: new Gtk.ScrolledWindow({ child: both, vexpand: true }) })
  const header = new Adw.HeaderBar()
  const button = new Gtk.Button({ label: 'Find' })
  header.pack_end(button)
  view.add_top_bar(header)
  const navigation = new Adw.NavigationView()
  navigation.push(new Adw.NavigationPage({ title: 'Page', child: view }))
  const bin = new Adw.BreakpointBin({ widthRequest: 1, heightRequest: 1, child: navigation })
  bin.add_breakpoint(Adw.Breakpoint.new(Adw.BreakpointCondition.parse('max-height: 479px')))
  const window = new Adw.ApplicationWindow({
    widthRequest: 360,
    heightRequest: 150,
    defaultWidth: width,
    defaultHeight: height,
    content: bin,
  })
  keepTypingPlace(window, backWithinMs)
  // As the window of the maker does.
  keepOutOfFields(window)
  rememberLastFocus(window)
  window.present()
  await until(() => window.get_height() === height)
  await frames(window, 3)
  return {
    window,
    rows,
    words,
    button,
    keyboardUp: async () => {
      window.set_default_size(width, low)
      await until(() => window.get_height() === low)
      // Enough for the page to be hidden, shown and scrolled: each takes a frame.
      await frames(window, 8)
    },
  }
}

const textOf = (row: Adw.EntryRow) => row.get_delegate() as unknown as Gtk.Text

/** Somebody has the cursor behind the second letter of the last row as the keyboard comes. */
export async function typeInRow(phone: Phone) {
  const { window, rows, keyboardUp } = await page(phone)
  try {
    const row = rows[rows.length - 1]
    const text = textOf(row)
    text.grab_focus_without_selecting()
    text.set_position(2)
    await frames(window, 3)
    await keyboardUp()
    const [, { origin, size }] = row.compute_bounds(window)
    return {
      isTyping: window.get_focus() === text,
      cursor: text.get_position(),
      marked: text.get_selection_bounds()[0],
      isInSight: origin.y >= 0 && origin.y + size.height <= window.get_height(),
    }
  } finally {
    window.destroy()
  }
}

/** The same in a long text, on its last line. */
export async function typeInText(phone: Phone) {
  const { window, words, keyboardUp } = await page(phone)
  try {
    words.buffer.place_cursor(words.buffer.get_end_iter())
    words.grab_focus()
    await frames(window, 3)
    await keyboardUp()
    const line = words.get_iter_location(words.buffer.get_end_iter())
    const [, y] = words.buffer_to_window_coords(Gtk.TextWindowType.WIDGET, line.x, line.y)
    const [, { origin }] = words.compute_bounds(window)
    return {
      isTyping: window.get_focus() === words,
      isInSight: origin.y + y >= 0 && origin.y + y + line.height <= window.get_height(),
    }
  } finally {
    window.destroy()
  }
}

/** Somebody typed and went on to a button before the window gets low. */
export async function wentOnToButton() {
  const { window, rows, button, keyboardUp } = await page('upright')
  try {
    textOf(rows[0]).grab_focus()
    await frames(window, 3)
    button.grab_focus()
    await frames(window, 3)
    await keyboardUp()
    return window.get_focus() === button
  } finally {
    window.destroy()
  }
}

/** What ends the wait for a field that is gone. */
export type Ending = 'a press' | 'a key' | 'the timeout'
/**
 * How the field goes: its dialog closes and the focus goes back to a button; there is none to go
 * back to; or the whole window closes.
 */
export type Going = 'to a button' | 'to nobody' | 'with the window'
const SHORT_WAIT_MS = 300

/**
 * Somebody types in a dialog, the keyboard comes, and the dialog closes, which disposes the field.
 * Answers what GLib and GJS complain about until the wait for the field is over, and who has the focus then.
 */
export async function closeWhileTyping(going: Going, ending: Ending) {
  const { window, button, keyboardUp } = await page('upright', ending === 'the timeout' ? SHORT_WAIT_MS : undefined)
  const { complaints, stop } = hearComplaints()
  try {
    if (going === 'to nobody') window.set_focus(null)
    else button.grab_focus()
    await frames(window, 3)
    const row = new Adw.EntryRow({ title: 'Name', text: 'Hello' })
    const list = new Gtk.ListBox()
    list.append(row)
    const dialog = discardWhenClosed(
      new Adw.Dialog({ child: list, contentWidth: 300, widthRequest: 200, heightRequest: 100 }),
    )
    dialog.add_breakpoint(Adw.Breakpoint.new(Adw.BreakpointCondition.parse('max-height: 400px')))
    dialog.present(window)
    await until(() => row.get_mapped())
    const text = textOf(row)
    let isDisposed = false
    text.connect('destroy', () => {
      isDisposed = true
    })
    text.grab_focus()
    await frames(window, 3)
    await keyboardUp()
    if (going === 'with the window') {
      window.set_visible(false)
      disposeLastFocus(window)
    } else dialog.close()
    await until(() => isDisposed)
    if (ending === 'the timeout') await pause(2 * SHORT_WAIT_MS)
    else {
      go(window, ending)
      await pause(50)
    }
    const isOnButton = window.get_focus() === button
    // They go on: what followed the focus until now lets go of the field at the latest here.
    window.set_focus(isOnButton ? null : button)
    await pause(50)
    return { complaints, isOnButton }
  } finally {
    stop()
    window.destroy()
  }
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

function go(window: Gtk.Window, how: 'a press' | 'a key'): void {
  const controllers = window.observe_controllers()
  for (let i = 0; i < controllers.get_n_items(); i++) {
    const controller = controllers.get_item(i)
    if (how === 'a press' && controller instanceof Gtk.GestureClick) controller.emit('pressed', 1, 0, 0)
    if (how === 'a key' && controller instanceof Gtk.EventControllerKey) controller.emit('key-pressed', 0, 0, 0)
  }
}

function hearComplaints() {
  const complaints: string[] = []
  const ids = ['Gjs', 'GLib-GObject', 'GLib', 'Gtk'].map((domain) => {
    const levels = GLib.LogLevelFlags.LEVEL_CRITICAL | GLib.LogLevelFlags.LEVEL_WARNING
    return [
      domain,
      GLib.log_set_handler(domain, levels, (_domain, _level, message) => complaints.push(message)),
    ] as const
  })
  const stop = () => {
    for (const [domain, id] of ids) GLib.log_remove_handler(domain, id)
  }
  return { complaints, stop }
}
