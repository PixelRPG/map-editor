/** The widget half of `find-dialog.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectData, MapData } from '@pixelrpg/engine'
import { noteInput } from '@pixelrpg/gjs'

import { GameIndex, placesOnMaps } from '../../services/find-in-game.model.ts'
import { FindInGame } from './find-dialog.ts'
import { OnMapsGroup } from './on-maps-group.ts'

export { hasDisplay } from '../display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

const at = (id: string, defId: string) => ({ id, defId, layerId: 'l', tileX: 0, tileY: 0 })

/** A game with somebody on two maps, whose things can be taken off again. */
function game() {
  const project = {
    id: 'g',
    name: 'Game',
    maps: [],
    entityLibrary: ['Tom', 'Tree', 'Boat'].map((name) => ({ id: name.toLowerCase(), name, components: [] })),
  } as unknown as GameProjectData
  const maps = [
    { id: 'harbour', name: 'Harbour', objectPlacements: [at('t1', 'tree'), at('t2', 'tree'), at('p1', 'tom')] },
    { id: 'island', name: 'Island', objectPlacements: [at('p2', 'tom')] },
  ] as unknown as { objectPlacements: { id: string }[] }[]
  const datas = maps as unknown as MapData[]
  return {
    maps: datas,
    index: () => new GameIndex({ project, maps: datas, characterIds: [] }),
    takeOff(id: string) {
      for (const map of maps) map.objectPlacements = map.objectPlacements.filter((one) => one.id !== id)
    },
  }
}

const rowsOf = (list: Gtk.ListBox): Adw.ActionRow[] => {
  const rows: Adw.ActionRow[] = []
  for (let row = list.get_first_child(); row; row = row.get_next_sibling()) rows.push(row as Adw.ActionRow)
  return rows
}

/** "Find" over a window, with a game a friend can change. */
export function openFind(typed = '', { finger = false } = {}) {
  Adw.init()
  noteInput(finger)
  const { index, takeOff } = game()
  const parent = new Gtk.Box()
  const window = new Adw.Window({ content: parent, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()
  const gone: string[] = []
  const toasts: string[] = []
  const find = new FindInGame(
    {
      index,
      mapOrder: () => ['island', 'harbour'],
      selected: () => null,
      pictures: { pictureSheet: undefined, mapPicture: () => new Gtk.Box(), itemPicture: () => undefined },
      go: ({ action, target }) => gone.push([action, target].flat().join(' ')),
    },
    typed,
  )
  const {
    _toasts: overlay,
    _list: list,
    _entry: entry,
    _guess: guess,
  } = find as unknown as {
    _toasts: Adw.ToastOverlay
    _list: Gtk.ListBox
    _entry: Gtk.SearchEntry
    _guess: Gtk.Label
  }
  overlay.add_toast = (toast: Adw.Toast) => void toasts.push(toast.title)
  find.present(parent)
  settle()
  return {
    gone,
    toasts,
    takeOff,
    rows: () => rowsOf(list).map(({ title, subtitle }) => `${title} (${subtitle})`),
    /** What is said above the list, while something is. */
    says: () => (guess.get_visible() ? guess.label : null),
    type(word: string) {
      entry.set_text(word)
      entry.emit('search-changed')
    },
    enter: () => entry.emit('activate'),
    /** The field gets the focus without a mark, as a tap on it does; what is marked then. */
    tapField() {
      const text = entry.get_delegate() as Gtk.Text
      text.grab_focus_without_selecting()
      settle()
      const [isMarked, from, to] = entry.get_selection_bounds()
      return isMarked ? entry.get_text().slice(from, to) : ''
    },
    tap: (title: string) =>
      rowsOf(list)
        .find((row) => row.title === title)
        ?.emit('activated'),
    /** The friend's change arrives. */
    refresh: () => find.refresh(),
    isSameRow(title: string, change: () => void): boolean {
      const row = () => rowsOf(list).find((one) => one.title === title)
      const before = row()
      change()
      return before !== undefined && row() === before
    },
    close: () => window.destroy(),
  }
}

/** What "On maps" says about `id`, and where its rows lead. */
export function whereItStands(id: string) {
  Adw.init()
  const { maps, takeOff } = game()
  const group = new OnMapsGroup()
  const led: string[] = []
  group.host = {
    placesOf: (entityId) => placesOnMaps(entityId, maps),
    ownOnMaps: () => new Map(),
    mapPicture: () => new Gtk.Box(),
    go: (entityId, mapId) => led.push(`${entityId} ${mapId}`),
  }
  group.showPlaces(id)
  const row = () => (group as unknown as { _row: Adw.ActionRow | Adw.ExpanderRow | null })._row
  return {
    led,
    says: () => (group.get_visible() ? `${row()?.title}: ${row()?.subtitle}` : null),
    tap: () => (row() as Adw.ActionRow | null)?.emit('activated'),
    takeOff(placementId: string) {
      takeOff(placementId)
      group.refresh()
    },
  }
}
