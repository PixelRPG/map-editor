/** The widget half of the two specs `needs-a-newer-maker`, with GL and without, loaded lazily so no other bundle sees `gi://`. */

import { readFileSync } from 'node:fs'

import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { ComponentData, GameProjectData, MapData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { type Engine, EntityComponentsEditor } from '@pixelrpg/gjs'

import type { UiTierService } from '../services/ui-tier.service.ts'
import { openGame } from './every-page.probe.ts'
import { wordsOf } from './library-verbs.probe.ts'
import type { LibraryView } from './library-view.ts'

export { hasDisplay } from './display.probe.ts'
export { hasGl } from './stop-keeps-the-place.probe.ts'

interface Parts {
  _engineCtl: { readonly engine: Engine | null }
  _library_view: LibraryView
  _scene_editor_view: { readonly _pages: { selected: Gtk.Widget & { placement: { placementId: string } | null } } }
  _toasts: { _liveToasts: Set<Adw.Toast> }
  _uiTier: UiTierService
}

function* within(widget: Gtk.Widget): Iterable<Gtk.Widget> {
  yield widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield* within(child)
}

/** The first switch among the abilities on `page`: whether one is in the way, for those this opens. */
const solidOn = (page: Gtk.Widget) =>
  [...within(page)].find(
    (one): one is Adw.SwitchRow =>
      one instanceof Adw.SwitchRow && one.get_mapped() && one.get_ancestor(EntityComponentsEditor.$gtype) !== null,
  )

/** A window with the example, in which everybody and everything is in the way first of all and has `component`. */
export async function openGameWith(component: ComponentData) {
  let folder = ''
  const opened = await openGame(undefined, (project, at) => {
    folder = at
    project.entityLibrary = project.entityLibrary?.map((one) => {
      const others = one.components.filter(({ type }) => type !== 'collision')
      return { ...one, components: [{ type: 'collision' }, ...others, component] }
    })
  })
  const { act, close } = opened
  const parts = opened.parts as unknown as Parts
  parts._uiTier.fullView = true
  const { castView, objectsView } = parts._library_view
  const read = <T>(path: string) => JSON.parse(readFileSync(`${folder}/${path}`, 'utf8')) as T
  /** As a person does, on the page that is open. */
  const letPass = async (page: Gtk.Widget, isOpen: () => boolean) => {
    await until(() => isOpen() && solidOn(page) !== undefined)
    const row = solidOn(page)
    if (row) row.active = !row.active
  }
  return {
    close,
    inFile: (id: string) => read<GameProjectData>('game-project.json').entityLibrary?.find((one) => one.id === id),
    onMap: (mapId: string, id: string) => {
      const { objectPlacements } = read<MapData>(`maps/${mapId}.json`)
      return objectPlacements?.find((one) => one.id === id)
    },
    async letPassInLibrary(id: string, isPerson: boolean): Promise<void> {
      const view = isPerson ? castView : objectsView
      await until(() => view.activeItemId !== '')
      act(isPerson ? 'open-character' : 'open-object', id)
      await letPass(parts._library_view, () => view.activeItemId === id)
    },
    async letPassOnMap(mapId: string, id: string): Promise<void> {
      act('open-scene-by-id', mapId)
      // Its pages can be there without the map: what is changed on them then is kept nowhere.
      const isUp = () => parts._engineCtl.engine?.currentMapId === mapId
      await until(isUp)
      if (!isUp()) throw new Error(`The map ${mapId} is not on the screen`)
      act('select-placement', id)
      const { selected } = parts._scene_editor_view._pages
      await letPass(selected, () => selected.placement?.placementId === id)
    },
    said: () => [...parts._toasts._liveToasts].map(wordsOf),
  }
}
