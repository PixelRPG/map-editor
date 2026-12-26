/** The widget half of `scene-editor-tier.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import '@gjsify/dom-elements/register'
import '@gjsify/webrtc/register'

import Adw from '@girs/adw-1'
// The barrel: it registers every type the view's template names.
import { SceneEditorView } from './index.ts'
import type { LoadedProject } from '../services/project-loader.ts'

export { hasDisplay } from './display.probe.ts'

/** Whether the pages of a new map editor are in Full view, before and after the switch. */
export function pagesInFullView(): { fresh: boolean[]; switched: boolean[] } {
  Adw.init()
  const view = new SceneEditorView()
  const { selected, layers } = (view as unknown as { _pages: Record<'selected' | 'layers', { fullView: boolean }> })
    ._pages
  const now = () => [selected.fullView, layers.fullView]
  const fresh = now()
  view.fullView = true
  return { fresh, switched: now() }
}

/** Take the Thing tool with and without a thing chosen, then the pencil; report the page of the panel and what is missing. */
export function thingTool(): { page: string; lacks: boolean }[] {
  Adw.init()
  const view = new SceneEditorView()
  const { brush } = (view as unknown as { _pages: { brush: { mode: string } } })._pages
  const now = () => ({ page: brush.mode, lacks: view.lacksThing })
  view.setActiveTool('object')
  const empty = now()
  view.setArmedObjectBrush('chest')
  const chosen = now()
  view.setActiveTool('pencil')
  return [empty, chosen, now()]
}

/** Which layer each tool works on: on a map opened with `remembered`, before and after a layer is chosen by hand. */
export async function layerOfTools(remembered: string | null): Promise<(string | null)[]> {
  Adw.init()
  const view = new SceneEditorView()
  let active: string | null = null
  /** Answers nothing to whatever else it is asked. */
  const only = (known: object) =>
    new Proxy(known, { get: (all, name) => Reflect.get(all, name) ?? (() => null) }) as unknown
  const excalibur = only({ getActiveLayer: () => active })
  const setActiveLayer = (id: string) => {
    active = id
  }
  Object.assign(view, { _engine: only({ setActiveLayer, excalibur }) })
  const layers = [
    { id: 'floor', name: 'Floor', plane: 'ground', visible: true, sprites: [] },
    { id: 'people', name: 'People', plane: 'hero', visible: true, sprites: [] },
    { id: 'roof', name: 'Roof', plane: 'overlay', visible: true, sprites: [] },
  ]
  const resource = { getMap: async () => ({ id: 'town', layers, objectPlacements: [], columns: 1, rows: 1 }) }
  // The layer comes first; the sheets and things of a real project are of no interest here.
  await view.populateFromProject({ resource } as unknown as LoadedProject, 'town', remembered).catch(() => {})
  const seen = [active]
  const take = (tool: 'object' | 'pencil') => {
    view.setActiveTool(tool)
    seen.push(active)
  }
  take('object')
  take('pencil')
  seen.push(view.chosenLayerId)
  view.selectLayer('floor')
  take('object')
  return [...seen, view.chosenLayerId]
}
