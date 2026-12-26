import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

import { signalsOf } from './discard.ts'

const MODIFIERS =
  Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.ALT_MASK | Gdk.ModifierType.SHIFT_MASK | Gdk.ModifierType.SUPER_MASK

const STEPS: ReadonlyMap<number, readonly [dx: number, dy: number]> = new Map([
  [Gdk.KEY_Left, [-1, 0]],
  [Gdk.KEY_KP_Left, [-1, 0]],
  [Gdk.KEY_Right, [1, 0]],
  [Gdk.KEY_KP_Right, [1, 0]],
  [Gdk.KEY_Up, [0, -1]],
  [Gdk.KEY_KP_Up, [0, -1]],
  [Gdk.KEY_Down, [0, 1]],
  [Gdk.KEY_KP_Down, [0, 1]],
])

function onKey(widget: Gtk.Widget, take: (keyval: number, held: number) => boolean): void {
  const keys = new Gtk.EventControllerKey()
  signalsOf(widget).connect(
    keys,
    'key-pressed',
    (_k: unknown, keyval: number, _code: number, state: Gdk.ModifierType) => take(keyval, state & MODIFIERS),
  )
  widget.add_controller(keys)
}

/** Whether a key asks for the menu of what has the focus: the menu key, or Shift+F10. */
export function isMenuKey(keyval: number, held: number): boolean {
  return (keyval === Gdk.KEY_Menu && !held) || (keyval === Gdk.KEY_F10 && held === Gdk.ModifierType.SHIFT_MASK)
}

/** The menu key and Shift+F10 do on `widget` what a right click does. */
export function onMenuKey(widget: Gtk.Widget, open: () => void): void {
  onKey(widget, (keyval, held) => {
    if (!isMenuKey(keyval, held)) return false
    open()
    return true
  })
}

/**
 * The arrows on `widget` while `modifier` is held (0 for none), for what a mouse
 * drags. `move` answers whether it had a use for the step; else the key goes on.
 */
export function onArrows(
  widget: Gtk.Widget,
  modifier: Gdk.ModifierType | 0,
  move: (dx: number, dy: number) => boolean,
): void {
  onKey(widget, (keyval, held) => {
    const step = STEPS.get(keyval)
    return !!step && held === modifier && move(...step)
  })
}
