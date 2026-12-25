/** The widget half of `scene-editor-tier.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import '@gjsify/dom-elements/register'
import '@gjsify/webrtc/register'

import Adw from '@girs/adw-1'
// The barrel: it registers every type the view's template names.
import { SceneEditorView } from './index.ts'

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
