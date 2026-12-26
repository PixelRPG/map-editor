import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { SceneEditor } from './scene-editor.ts'

/**
 * A scene editor in a window with a panel beside it, as the maker has it, and
 * a focusable box for the canvas. GTK-only; the spec loads this lazily.
 */
export class RunFocusRig {
  readonly editor = new SceneEditor()
  readonly canvas = new Gtk.Box({ focusable: true, hexpand: true, vexpand: true })
  readonly entry = new Gtk.Entry()
  readonly button = new Gtk.Button({ label: 'Row' })
  readonly menu = new Gtk.MenuButton({ popover: new Gtk.Popover({ child: new Gtk.Button({ label: 'Item' }) }) })
  readonly panel = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
  private readonly stack = new Gtk.Stack({ hexpand: true })
  readonly window = new Adw.Window({ defaultWidth: 1000, defaultHeight: 700 })

  constructor() {
    this.editor.setEngine(this.canvas)
    for (const widget of [this.entry, this.button, this.menu]) this.panel.append(widget)
    this.stack.add_named(this.editor, 'editor')
    this.stack.add_named(new Gtk.Box(), 'other')
    const content = new Gtk.Box()
    content.append(this.stack)
    content.append(this.panel)
    this.window.set_content(content)
    this.window.present()
    this.settle()
  }

  /** What has the focus once everything has come to rest. */
  focus(): 'game' | 'entry' | 'popover' | 'dialog' | 'button' | 'menu' | 'elsewhere' {
    this.settle()
    const focus = this.window.get_focus()
    if (focus === this.canvas) return 'game'
    if (focus?.is_ancestor(this.entry)) return 'entry'
    if (focus?.get_ancestor(Gtk.Popover.$gtype)) return 'popover'
    if (focus?.get_ancestor(Adw.Dialog.$gtype)) return 'dialog'
    if (focus === this.button) return 'button'
    if (focus?.is_ancestor(this.menu)) return 'menu'
    return 'elsewhere'
  }

  /** The focus goes where a click takes it, or a panel that was opened from code. */
  click(widget: Gtk.Widget): void {
    this.pressed()
    widget.grab_focus()
  }

  /** The keyboard goes to `widget`: the key comes first, then the focus moves. */
  tabTo(widget: Gtk.Widget): void {
    this.key(Gdk.KEY_Tab)
    widget.grab_focus()
  }

  /** What the window's own controllers say to a key; `true` = they kept it. */
  key(keyval: number, state = 0 as Gdk.ModifierType): boolean {
    return this.controllers(Gtk.EventControllerKey).some(
      (keys) => keys.emit('key-pressed', keyval, 0, state) as unknown,
    )
  }

  /** The key is let go again. */
  keyUp(keyval: number): void {
    for (const keys of this.controllers(Gtk.EventControllerKey)) keys.emit('key-released', keyval, 0, 0)
  }

  showOther(other: boolean): void {
    this.stack.set_visible_child_name(other ? 'other' : 'editor')
    this.settle()
  }

  settle(): void {
    const context = GLib.MainContext.default()
    const end = GLib.get_monotonic_time() + 2_000_000
    // Until nothing is left to do, however long a slow display takes for the frames between.
    for (let idle = 0; idle < 20 && GLib.get_monotonic_time() < end; ) {
      idle = context.iteration(false) ? 0 : idle + 1
      if (idle > 0) GLib.usleep(1000)
    }
  }

  /** The focus goes into a dialog once that is on the screen, which can take longer than any rest. */
  settleUntil(isTrue: () => boolean): void {
    const end = GLib.get_monotonic_time() + 20_000_000
    while (!isTrue() && GLib.get_monotonic_time() < end) this.settle()
    this.settle()
  }

  private pressed(): void {
    for (const press of this.controllers(Gtk.GestureClick)) press.emit('pressed', 1, 0, 0)
  }

  /** Those of the window that ask before the widgets do. */
  private controllers<T extends Gtk.EventController>(type: new () => T): T[] {
    const list = this.window.observe_controllers()
    const found: T[] = []
    for (let i = 0; i < list.get_n_items(); i++) {
      const controller = list.get_item(i)
      if (!(controller instanceof type)) continue
      if (controller.get_propagation_phase() === Gtk.PropagationPhase.CAPTURE) found.push(controller)
    }
    return found
  }
}

/** One rig for each case. */
export function withRunFocusRig<T>(use: (rig: RunFocusRig) => T): T {
  Adw.init()
  const rig = new RunFocusRig()
  try {
    return use(rig)
  } finally {
    rig.editor.setPlaying(false)
    rig.window.destroy()
  }
}

export function openDialog(rig: RunFocusRig): Adw.Dialog {
  const dialog = new Adw.Dialog({ child: new Gtk.Button({ label: 'Close' }) })
  dialog.present(rig.window)
  rig.settleUntil(() => rig.window.get_focus()?.is_ancestor(dialog) ?? false)
  return dialog
}
