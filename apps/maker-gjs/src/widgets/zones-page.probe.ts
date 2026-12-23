/**
 * The widget half of `zones-page.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`.
 */

import '@gjsify/dom-elements/register'
import '@gjsify/webrtc/register'

import Adw from '@girs/adw-1'
import type { ActiveZone } from '@pixelrpg/engine'
import type { BrushMode, Engine } from '@pixelrpg/gjs'
// The barrel: it registers every type the view's template names.
import { SceneEditorView } from './index.ts'

export { hasDisplay } from './display.probe.ts'

/** The view's private parts the probe drives. */
interface Internals {
  _pages: { brush: { mode: BrushMode; emit(signal: 'mode-selected', mode: string): void } }
  _inspector: { visiblePage: string }
  _editor: { brushLabel: string }
  _mapData: unknown
}

/** A view over an engine that only keeps the armed zone, and records each ask. */
function openView() {
  Adw.init()
  const view = new SceneEditorView()
  const internals = view as unknown as Internals
  const asked: string[] = []
  let zone: ActiveZone | null = null
  const engine = {
    excalibur: null,
    getActiveZone: () => zone,
    setActiveZone: (next: ActiveZone | null) => {
      asked.push(next ? (next.zoneId ?? 'none') : 'off')
      zone = next
      view.refreshZones()
    },
    setCoveredAreas: () => {},
    setViewportInset: () => {},
  }
  internals._mapData = { zones: [{ id: 'pond', name: 'Pond', cells: [] }] }
  view.setEngineWidget(null, engine as unknown as Engine)
  // As the person taps the toggle.
  internals._pages.brush.mode = 'zones'
  internals._pages.brush.emit('mode-selected', 'zones')
  return { view, internals, asked }
}

export function openAndChoose(): { asked: string[]; label: string } {
  const { view, internals, asked } = openView()
  view.editZones('pond')
  return { asked, label: internals._editor.brushLabel }
}

export function leaveFor(page: string): { asked: string[]; mode: string } {
  const { internals, asked } = openView()
  internals._inspector.visiblePage = page
  return { asked, mode: internals._pages.brush.mode }
}

export function playAndStop(): string[] {
  const { view, asked } = openView()
  view.setPlaying(true)
  view.setPlaying(false)
  return asked
}
