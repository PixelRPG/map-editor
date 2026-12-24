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
