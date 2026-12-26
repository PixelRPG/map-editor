/**
 * The widget half of `look-screen.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectData } from '@pixelrpg/engine'
import { stillAlive, turn } from '@pixelrpg/gjs/live-count'

import { type LookScreenEdit, lookScreenModel } from '../../services/look-screen.model.ts'
import { LookScreen } from './look-screen.ts'

export { hasDisplay } from '../display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function* within(widget: Gtk.Widget): Iterable<Gtk.Widget> {
  yield widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield* within(child)
}

export function openLookScreen() {
  const section = new LookScreen()
  const window = new Gtk.Window({ defaultWidth: 336, defaultHeight: 720, child: section })
  window.present()
  const sent: LookScreenEdit[] = []
  section.connect('edited', (_s, edit) => sent.push(edit))
  const all = <T extends Gtk.Widget>(type: new (...args: never[]) => T) =>
    [...within(section)].filter((widget): widget is T => widget instanceof type)
  const radios = () => all(Gtk.CheckButton)
  const display = (title: string) => all(Adw.ExpanderRow).find((row) => row.get_title() === title)
  return {
    sent,
    show: (project: Pick<GameProjectData, 'gameSystems' | 'ui'>) => {
      section.setScreen(lookScreenModel(project, 16))
      settle()
    },
    pictures: () =>
      all(Adw.ActionRow)
        .filter((row) => row.get_activatable_widget() instanceof Gtk.CheckButton)
        .map((row) => [row.get_title(), row.get_subtitle()]),
    picked: () => radios().map((radio) => radio.get_active()),
    pickPicture: (index: number) => radios()[index]?.activate(),
    displays: () => all(Adw.ExpanderRow).map((row) => [row.get_title(), row.get_subtitle(), row.get_expanded()]),
    toggle: (title: string) => {
      const row = display(title)
      row?.set_enable_expansion(!row.get_enable_expansion())
    },
    place: (title: string, index: number) => {
      const row = display(title)
      const place = row && [...within(row)].find((widget): widget is Adw.ComboRow => widget instanceof Adw.ComboRow)
      place?.set_selected(index)
    },
    /** Shows the games in turn, `rounds` times: the rows it built, and how many it no longer shows but still keeps. */
    rowsKept: async (rounds: number, games: readonly Pick<GameProjectData, 'gameSystems'>[]) => {
      const built = new Map<string, WeakRef<object>>()
      for (let round = 0; round < rounds; round++) {
        for (const [index, game] of games.entries()) {
          section.setScreen(lookScreenModel(game, 16))
          for (const row of all(Adw.ExpanderRow)) built.set(`${round}.${index} ${row.get_title()}`, new WeakRef(row))
          await turn(1)
        }
      }
      const kept = (await stillAlive(built)).length - all(Adw.ExpanderRow).length
      return { built: built.size, kept }
    },
    reset: () => ({ visible: section._reset_group.get_visible(), tap: () => section._reset_row.activate() }),
    width: () => section.measure(Gtk.Orientation.HORIZONTAL, -1)[0],
    close: () => window.destroy(),
  }
}
