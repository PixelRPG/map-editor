import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { SignalScope } from '../../utils/signal-scope.ts'

export const TAB_KEYS: ReadonlySet<number> = new Set([Gdk.KEY_Tab, Gdk.KEY_ISO_Left_Tab, Gdk.KEY_KP_Tab])
export const ARROW_KEYS: ReadonlySet<number> = new Set([Gdk.KEY_Up, Gdk.KEY_Down, Gdk.KEY_Left, Gdk.KEY_Right])

/**
 * Keeps the keyboard with the game for the length of a run.
 *
 * It watches the focus of the window instead of the single buttons, so a click,
 * a menu or panel that closes and a window that comes back all end the same way.
 * The focus stays outside the game only where somebody means it to:
 * in a dialog or popover, in a text they can edit, and on a widget they went to
 * with the keyboard. Tab leads out of the game, which has no use for that key.
 */
export class RunFocus {
  private readonly signals = new SignalScope()
  /** On the widget that has the focus, to hear of it going away with its panel. */
  private readonly focused = new SignalScope()
  private window: Gtk.Window | null = null
  private keys: Gtk.EventControllerKey | null = null
  private press: Gtk.GestureClick | null = null
  private check = 0
  /** The key being handled moves the focus. */
  private navigating = false
  /** Where the keyboard moved the focus to last. */
  private reached: Gtk.Widget | null = null
  /** The run has just begun: neither did the game have the focus yet, nor did anybody move it since. */
  private fresh = false

  constructor(private readonly game: () => Gtk.Widget | null) {}

  /** A run began, or began anew: the game gets the focus, wherever that was. */
  begin(window: Gtk.Window | null): void {
    this.fresh = true
    this.reached = null
    this.watch(window)
  }

  /** Go on with a run in `window`. */
  watch(window: Gtk.Window | null): void {
    if (window && window !== this.window) {
      this.release()
      this.connect(window)
    }
    this.recheck()
  }

  end(): void {
    this.release()
    this.reached = null
    this.fresh = false
  }

  /**
   * Look again once GTK is done with what it is doing. Several changes of the
   * focus in a row are one, and nothing moves it in the middle of an event or a frame.
   */
  recheck(): void {
    if (!this.window || this.check) return
    this.check = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      this.check = 0
      this.navigating = false
      this.settle()
      return GLib.SOURCE_REMOVE
    })
  }

  private connect(window: Gtk.Window): void {
    this.window = window
    this.keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
    this.press = new Gtk.GestureClick({ propagationPhase: Gtk.PropagationPhase.CAPTURE, button: 0 })
    this.signals.connect(this.keys, 'key-pressed', (_keys, keyval: number, _code: number, state: Gdk.ModifierType) =>
      this.onKey(keyval, state),
    )
    this.signals.connect(this.press, 'pressed', () => {
      this.reached = null
      this.fresh = false
      this.recheck()
    })
    this.signals.connect(window, 'notify::focus-widget', () => this.onFocusMoved())
    this.signals.connect(window, 'notify::is-active', () => this.recheck())
    window.add_controller(this.keys)
    window.add_controller(this.press)
    this.onFocusMoved()
  }

  private release(): void {
    if (this.check) GLib.source_remove(this.check)
    this.check = 0
    this.navigating = false
    this.signals.disconnectAll()
    this.focused.disconnectAll()
    if (this.keys) this.window?.remove_controller(this.keys)
    if (this.press) this.window?.remove_controller(this.press)
    this.keys = null
    this.press = null
    this.window = null
  }

  private onKey(keyval: number, state: Gdk.ModifierType): boolean {
    const isTab = TAB_KEYS.has(keyval)
    const inGame = this.gameHasFocus()
    // The arrows walk the hero there.
    if (!isTab && (inGame || !ARROW_KEYS.has(keyval))) return false
    if (state & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.ALT_MASK)) return false
    this.navigating = true
    this.fresh = false
    this.recheck()
    if (!inGame) return false
    if (this.window) leaveByTab(this.window, keyval, state)
    return true
  }

  private onFocusMoved(): void {
    this.focused.disconnectAll()
    const focus = this.window?.get_focus() ?? null
    if (focus) this.focused.connect(focus, 'unmap', () => this.recheck())
    // Not inside a menu or dialog: where it was opened from is what counts once that closes.
    if (this.navigating && !isInOverlay(focus)) this.reached = focus
    this.recheck()
  }

  private settle(): void {
    const game = this.game()
    if (!this.window || !game?.get_mapped()) return
    if (!this.gameHasFocus() && !this.isMeantElsewhere(this.window)) {
      // A menu that closed may leave no focus behind; its button still is where the keyboard was.
      if (!this.reached?.get_mapped() || !this.reached.grab_focus()) game.grab_focus()
    }
    if (!this.gameHasFocus()) return
    this.reached = null
    this.fresh = false
  }

  private gameHasFocus(): boolean {
    const game = this.game()
    const focus = this.window?.get_focus()
    return !!game && !!focus && (focus === game || focus.is_ancestor(game))
  }

  private isMeantElsewhere(window: Gtk.Window): boolean {
    if (visibleDialog(window)) return true
    const focus = window.get_focus()
    if (!focus?.get_mapped()) return false
    if (isInOverlay(focus)) return true
    return !this.fresh && (focus === this.reached || isEditableText(focus))
  }
}

/** Tab leads out of the canvas, which would keep it. */
export function leaveByTab(window: Gtk.Window, keyval: number, state: Gdk.ModifierType): void {
  const isBack = keyval === Gdk.KEY_ISO_Left_Tab || (state & Gdk.ModifierType.SHIFT_MASK) !== 0
  window.child_focus(isBack ? Gtk.DirectionType.TAB_BACKWARD : Gtk.DirectionType.TAB_FORWARD)
  // GTK shows the focus when it handles the key itself; this one it never gets.
  window.set_focus_visible(true)
}

function visibleDialog(window: Gtk.Window): Adw.Dialog | null {
  return window instanceof Adw.ApplicationWindow || window instanceof Adw.Window ? window.get_visible_dialog() : null
}

function isInOverlay(widget: Gtk.Widget | null): boolean {
  return !!widget && (!!widget.get_ancestor(Gtk.Popover.$gtype) || !!widget.get_ancestor(Adw.Dialog.$gtype))
}

/** What a `Gtk.Entry`, a spin button and an entry row put the focus in is a `Gtk.Text`. */
function isEditableText(widget: Gtk.Widget): boolean {
  return (widget instanceof Gtk.Text || widget instanceof Gtk.TextView) && widget.get_editable()
}
