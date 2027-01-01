/** The widget half of `deleted-parts.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Gtk from '@girs/gtk-4.0'
import type Adw from '@girs/adw-1'
import { until } from '@pixelrpg/engine/until'

import type { PartToKeep } from '../services/deleted-parts.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { isUsed } from '../services/sheet-users.ts'
import { addSpareFigure, openGame } from './every-page.probe.ts'

export { hasDisplay } from './display.probe.ts'

const MAP = 'garden'

interface Parts {
  _projectStore: ProjectStore
  _loadedProject: { projectPath: string } | null
  _projects: { load(path: string): Promise<string> }
  _atlas_view: { _map_sidebar: { _deleted_row: Gtk.Widget } }
  _library_view: {
    castView: { _deleted_row: Gtk.Widget }
    objectsView: { _deleted_row: Gtk.Widget }
    tilesView: Record<'_tilesets_gallery' | '_appearances_gallery', { _activeId: string | null }> & {
      _deleted_row: Gtk.Widget
    }
  }
  _game_view: Record<'_deleted_items_row' | '_deleted_flags_row' | '_deleted_routines_row', Gtk.Widget> & {
    _tasks_page: { _deleted: Gtk.Widget }
  }
}

function buttonsIn(widget: Gtk.Widget): Gtk.Button[] {
  if (widget instanceof Gtk.Button) return [widget]
  const buttons: Gtk.Button[] = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) buttons.push(...buttonsIn(child))
  return buttons
}

function pressBringBack(window: Adw.ApplicationWindow): void {
  const child = window.get_visible_dialog()?.get_child()
  buttonsIn(child as Gtk.Widget)
    .find((button) => button.get_label() === 'Bring back')
    ?.emit('clicked')
}

/** One deleted part for each page but World and Graphics, whose rows are tried with a real map and a real sheet. */
const PARTS: Record<string, PartToKeep> = {
  characters: {
    kind: 'entity',
    entity: { id: 'zoe', name: 'Zoe', components: [], editorData: { template: 'character' } },
    wasPlayer: false,
    places: [],
  },
  things: { kind: 'entity', entity: { id: 'box', name: 'Box', components: [] }, wasPlayer: false, places: [] },
  items: { kind: 'item', item: { id: 'nut', name: 'Nut', kind: 'thing' } },
  tasks: { kind: 'task', task: { id: 'nuts', title: 'Nuts', doneWhen: { type: 'has-item', itemId: '' } }, after: [] },
  flags: { kind: 'flag', flag: { id: 'cracked', name: 'Cracked', kind: 'yes-no', initial: false, scope: 'game' } },
  routines: { kind: 'routine', routine: { id: 'crack', name: 'Crack', actions: [] } },
}

/** For each page: which rows are there while one thing deleted on it can come back, and how many after "Bring back". */
export async function rowsOfThePages(): Promise<Record<string, { rows: string[]; left: number }>> {
  const { window, parts: all, act, close } = await openGame(undefined, addSpareFigure)
  const { _library_view: library, _game_view: game, _projectStore: store } = all as unknown as Parts
  const rows: Record<string, Gtk.Widget> = {
    characters: library.castView._deleted_row,
    things: library.objectsView._deleted_row,
    items: game._deleted_items_row,
    tasks: game._tasks_page._deleted,
    flags: game._deleted_flags_row,
    routines: game._deleted_routines_row,
    graphics: library.tilesView._deleted_row,
  }
  const shown = () => Object.keys(rows).filter((page) => rows[page].get_visible())
  const found: Record<string, { rows: string[]; left: number }> = {}
  try {
    const { id } = store.data?.spriteSets?.find((ref) => !isUsed(store.sheetUsers(ref.id))) ?? {}
    if (id) store.deleteSpriteSet(id)
    const now = shown()
    act('deleted', 'graphics')
    pressBringBack(window as Adw.ApplicationWindow)
    // Its picture is loaded first, and then its card is there and chosen.
    const { _tilesets_gallery: tilesets, _appearances_gallery: appearances } = library.tilesView
    await until(() => id !== undefined && [tilesets._activeId, appearances._activeId].includes(id))
    found.graphics = { rows: now, left: shown().length }
    for (const [page, part] of Object.entries(PARTS)) {
      store.deleted.keep(part)
      const now = shown()
      act('deleted', page)
      pressBringBack(window as Adw.ApplicationWindow)
      await until(() => shown().length === 0)
      found[page] = { rows: now, left: shown().length }
    }
    return found
  } finally {
    close()
  }
}

/** Whether the row is there: in a new game, after a delete, after the game was opened again, and once the map is back. */
export async function rowThroughADelete(): Promise<{ row: boolean[]; isBack: boolean }> {
  const { window, parts: all, act, close } = await openGame()
  const parts = all as unknown as Parts
  const store = parts._projectStore
  const row: boolean[] = []
  const isRowThere = () => parts._atlas_view._map_sidebar._deleted_row.get_visible()
  const look = () => row.push(isRowThere())
  try {
    look()
    store.maps.removeMap(MAP)
    look()
    await parts._projects.load(parts._loadedProject?.projectPath ?? '')
    look()
    act('deleted', 'maps')
    pressBringBack(window as Adw.ApplicationWindow)
    // The window reads the map first.
    await until(() => !isRowThere())
    look()
    return { row, isBack: store.mapDatas().some(({ id }) => id === MAP) }
  } finally {
    close()
  }
}
