import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { MapCursorAsk } from '@pixelrpg/engine'

import { isMenuKey } from '../../utils/row-keys.ts'
import { SignalScope } from '../../utils/signal-scope.ts'
import { ARROW_KEYS, leaveByTab, TAB_KEYS } from './run-focus.ts'

/** The tile cursor of the open map, and words for what is on a tile. */
export interface MapCursorHost {
  /** `Engine.mapCursor`: the tile it is on afterwards, `null` while it is hidden. */
  mapCursor(ask: MapCursorAsk): { x: number; y: number } | null
  /** What lies there, as short as it can be said. */
  words(at: { x: number; y: number }): string
}

const STEPS: ReadonlyMap<number, readonly [number, number]> = new Map([
  [Gdk.KEY_Left, [-1, 0]],
  [Gdk.KEY_KP_Left, [-1, 0]],
  [Gdk.KEY_Right, [1, 0]],
  [Gdk.KEY_KP_Right, [1, 0]],
  [Gdk.KEY_Up, [0, -1]],
  [Gdk.KEY_KP_Up, [0, -1]],
  [Gdk.KEY_Down, [0, 1]],
  [Gdk.KEY_KP_Down, [0, 1]],
])
const PRESS_KEYS: ReadonlySet<number> = new Set([Gdk.KEY_Return, Gdk.KEY_KP_Enter, Gdk.KEY_space])
const SHIFT_KEYS: ReadonlySet<number> = new Set([Gdk.KEY_Shift_L, Gdk.KEY_Shift_R])
/** A key held down goes on by itself; only the tile where it rests is said. */
const REST_MS = 150

/**
 * The keys of the map while it is edited: the arrows go from tile to tile,
 * Enter and Space are a tap, the menu key is a right click, Shift is the mouse button held down, and Tab leads
 * out. In a run the keys are the game's, see `RunFocus`.
 *
 * The cursor shows only for somebody who came with the keyboard. It goes when
 * the focus does, and comes back with it, as after a dialog.
 */
export class MapKeys {
  host: MapCursorHost | null = null

  private readonly signals = new SignalScope()
  private window: Gtk.Window | null = null
  private keys: Gtk.EventControllerKey | null = null
  private press: Gtk.GestureClick | null = null
  private hadFocus = false
  /** The key being handled may move the focus. */
  private navigating = 0
  /** The cursor was up when the focus went away. */
  private comesBack = false
  /** Enter or Space is down: held, it is one tap and not many. */
  private isPressed = false
  private rest = 0

  constructor(private readonly map: () => Gtk.Widget | null) {}

  /** Listen in `window`, for as long as nobody plays. */
  watch(window: Gtk.Window | null): void {
    if (window === this.window) return
    this.end()
    if (!window) return
    this.window = window
    this.keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
    this.press = new Gtk.GestureClick({ propagationPhase: Gtk.PropagationPhase.CAPTURE, button: 0 })
    this.signals.connect(this.keys, 'key-pressed', (_keys, keyval: number, _code: number, state: Gdk.ModifierType) =>
      this.onKey(keyval, state),
    )
    this.signals.connect(this.keys, 'key-released', (_keys, keyval: number) => this.onKeyUp(keyval))
    this.signals.connect(this.press, 'pressed', () => {
      this.comesBack = false
      this.endNavigation()
    })
    this.signals.connect(window, 'notify::focus-widget', () => this.onFocusMoved())
    // The release of a key does not come here from another window.
    this.signals.connect(window, 'notify::is-active', () => this.onKeysLost())
    window.add_controller(this.keys)
    window.add_controller(this.press)
    this.hadFocus = this.mapHasFocus()
  }

  end(): void {
    this.onKeysLost()
    this.signals.disconnectAll()
    this.endNavigation()
    if (this.rest) GLib.source_remove(this.rest)
    this.rest = 0
    if (this.keys) this.window?.remove_controller(this.keys)
    if (this.press) this.window?.remove_controller(this.press)
    this.keys = null
    this.press = null
    this.window = null
    this.comesBack = false
  }

  private onKey(keyval: number, state: Gdk.ModifierType): boolean {
    const step = STEPS.get(keyval)
    if (TAB_KEYS.has(keyval) || keyval === Gdk.KEY_F6 || ARROW_KEYS.has(keyval)) this.noteNavigation()
    if (!this.window || !this.mapHasFocus()) return false
    if (isMenuKey(keyval, state & Gtk.accelerator_get_default_mod_mask())) {
      this.ask({ kind: 'menu' })
      return true
    }
    if (state & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.ALT_MASK | Gdk.ModifierType.SUPER_MASK)) return false
    if (TAB_KEYS.has(keyval)) {
      leaveByTab(this.window, keyval, state)
      return true
    }
    if (step) {
      const [dx, dy] = step
      this.ask({ kind: 'step', dx, dy, held: (state & Gdk.ModifierType.SHIFT_MASK) !== 0 })
      return true
    }
    if (!PRESS_KEYS.has(keyval)) return false
    if (!this.isPressed) this.ask({ kind: 'press' })
    this.isPressed = true
    return true
  }

  private onKeyUp(keyval: number): void {
    if (PRESS_KEYS.has(keyval)) this.isPressed = false
    if (SHIFT_KEYS.has(keyval)) this.host?.mapCursor({ kind: 'let-go' })
  }

  /** What was held counts as let go. */
  private onKeysLost(): void {
    this.isPressed = false
    this.host?.mapCursor({ kind: 'let-go' })
  }

  /** Until GTK is done with the key, a focus that moves was moved by it. */
  private noteNavigation(): void {
    if (this.navigating) return
    this.navigating = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this.navigating = 0
      return GLib.SOURCE_REMOVE
    })
  }

  private endNavigation(): void {
    if (this.navigating) GLib.source_remove(this.navigating)
    this.navigating = 0
  }

  private onFocusMoved(): void {
    const has = this.mapHasFocus()
    if (has === this.hadFocus) return
    this.hadFocus = has
    if (has) {
      if (this.navigating || this.comesBack) this.ask({ kind: 'show' })
      return
    }
    this.isPressed = false
    this.comesBack = !!this.host?.mapCursor({ kind: 'let-go' })
    this.host?.mapCursor({ kind: 'hide' })
  }

  private ask(ask: MapCursorAsk): void {
    const at = this.host?.mapCursor(ask)
    if (at) this.sayOnceAtRest(at, ask.kind !== 'press' && ask.kind !== 'menu')
  }

  /** A screen reader hears where one is, and after a tap only what is there now. */
  private sayOnceAtRest(at: { x: number; y: number }, withPlace: boolean): void {
    if (this.rest) GLib.source_remove(this.rest)
    this.rest = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REST_MS, () => {
      this.rest = 0
      const words = this.host?.words(at) ?? ''
      const text = withPlace ? `${at.x}, ${at.y}: ${words}` : words
      this.map()?.announce(text, Gtk.AccessibleAnnouncementPriority.MEDIUM)
      return GLib.SOURCE_REMOVE
    })
  }

  private mapHasFocus(): boolean {
    const map = this.map()
    const focus = this.window?.get_focus()
    return !!map && !!focus && (focus === map || focus.is_ancestor(map))
  }
}
