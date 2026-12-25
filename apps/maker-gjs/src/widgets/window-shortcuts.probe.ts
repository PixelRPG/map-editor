/**
 * The widget half of `window-shortcuts.probe.spec.ts`, loaded lazily so no
 * other bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { installWindowShortcuts } from './window-shortcuts.ts'

export { hasDisplay } from './display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function shortcut(window: Gtk.Window, phase: Gtk.PropagationPhase, key: string): Gtk.Shortcut {
  const controllers = window.observe_controllers()
  for (let i = 0; i < controllers.get_n_items(); i++) {
    const controller = controllers.get_item(i)
    if (!(controller instanceof Gtk.ShortcutController) || controller.get_propagation_phase() !== phase) continue
    for (let j = 0; j < controller.get_n_items(); j++) {
      const entry = controller.get_item(j) as Gtk.Shortcut
      if (entry.get_trigger()?.to_string() === key) return entry
    }
  }
  throw new Error(`no ${key} shortcut in phase ${phase}`)
}

/**
 * Press `key` the way each controller would, with the focus on the game
 * or beside it, and report what ran. `times` above 1 is a key that stays down.
 */
export function press(
  key: string,
  options: {
    phase: 'capture' | 'bubble'
    focus: 'game' | 'beside' | 'text'
    running?: boolean
    times?: number
    underDialog?: boolean
  },
): string[] {
  // An application window on purpose: it is a `Gio.ActionGroup` as well.
  const window = new Adw.ApplicationWindow()
  const game = new Gtk.Button()
  const beside = new Gtk.Button()
  const text = new Gtk.Entry()
  const box = new Gtk.Box()
  box.append(game)
  box.append(text)
  box.append(beside)
  window.set_content(box)

  const ran: string[] = []
  const group = new Gio.SimpleActionGroup()
  const tool = new Gio.SimpleAction({ name: 'set-tool', parameterType: new GLib.VariantType('s') })
  tool.connect('activate', (_action, parameter) => ran.push(`set-tool ${parameter?.get_string()[0]}`))
  group.add_action(tool)
  window.insert_action_group('win', group)
  installWindowShortcuts(window, {
    performBack: (byEsc) => ran.push(byEsc ? 'escape' : 'back') > 0,
    togglePause: () => ran.push('pause') > 0,
    deleteThing: () => ran.push('delete') > 0,
    game: () => game,
    running: () => options.running ?? false,
  })

  window.present()
  ;({ game, beside, text })[options.focus].grab_focus()
  if (options.underDialog) new Adw.Dialog({ child: new Gtk.Button() }).present(window)
  settle()
  const phase = options.phase === 'capture' ? Gtk.PropagationPhase.CAPTURE : Gtk.PropagationPhase.BUBBLE
  const bound = shortcut(window, phase, key)
  for (let i = 0; i < (options.times ?? 1); i++)
    bound.get_action()?.activate(Gtk.ShortcutActionFlags.EXCLUSIVE, window, bound.get_arguments())
  window.destroy()
  return ran
}

/** Put the focus on a widget that is not shown, as a closed sheet keeps one, and report what is left of it. */
export function focusAfterHidden(): { taken: boolean; left: boolean } {
  const window = new Adw.ApplicationWindow()
  const hidden = new Gtk.Button()
  const shown = new Gtk.Button()
  const box = new Gtk.Box()
  box.append(shown)
  box.append(hidden)
  window.set_content(box)
  installWindowShortcuts(window, {
    performBack: () => false,
    togglePause: () => false,
    deleteThing: () => false,
    game: () => null,
    running: () => false,
  })
  window.present()
  shown.grab_focus()
  settle()
  hidden.set_child_visible(false)
  settle()
  hidden.grab_focus()
  const taken = window.get_focus() === hidden && !hidden.get_mapped()
  settle()
  const left = window.get_focus() === hidden
  window.destroy()
  return { taken, left }
}
