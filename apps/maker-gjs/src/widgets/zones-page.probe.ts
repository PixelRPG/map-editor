/**
 * The widget half of `zones-page.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`.
 */

import '@gjsify/dom-elements/register'
import '@gjsify/webrtc/register'

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import type { ActiveZone } from '@pixelrpg/engine'
import type { BrushMode, BrushPage, Engine } from '@pixelrpg/gjs'
// The barrel: it registers every type the view's template names.
import { SceneEditorView } from './index.ts'

export { hasDisplay } from './display.probe.ts'

/** The view's private parts the probe drives. */
interface Internals {
  _pages: { brush: { mode: BrushMode; emit(signal: 'mode-selected', mode: string): void } }
  _inspector: { visiblePage: string }
  _editor: { brushLabel: string }
  _mapData: unknown
  _refProject: unknown
  _openZoneSettings(zoneId: string): void
  _zoneDialog: { dialog: Adw.Dialog } | null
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

/** The page of the panel, after a thing is chosen on the map and after each thing done next. */
export function pagesAround(steps: ('take pencil' | 'thing chosen' | 'thing let go' | 'brush')[]): string[] {
  const { view, internals } = openView()
  return steps.map((step) => {
    if (step === 'take pencil') view.setActiveTool('pencil')
    else if (step === 'thing chosen') view.revealForSelection()
    else if (step === 'thing let go') view.highlightPlacement(null)
    else internals._inspector.visiblePage = 'brush'
    return internals._inspector.visiblePage
  })
}

/** Whether a search for tiles is still on after going to `page`. */
export function searchAndLeaveFor(page: string): boolean[] {
  const { view, internals } = openView()
  const brush = internals._pages.brush as unknown as BrushPage
  brush.setTilesets([{ id: 'set', name: 'Set', grounds: [{ id: 'path', name: 'Path' }] }], 'set')
  const grid = {
    columns: 1,
    rows: 1,
    tileWidth: 16,
    tileHeight: 16,
    spacing: 0,
    margin: 0,
    imageWidth: 16,
    imageHeight: 16,
  }
  const picture = Gdk.MemoryTexture.new(16, 16, Gdk.MemoryFormat.R8G8B8A8, new GLib.Bytes(new Uint8Array(1024)), 64)
  brush.setSheet(picture, grid)
  view.openFind()
  const before = brush.isFinding
  internals._inspector.visiblePage = page
  return [before, brush.isFinding]
}

export function playAndStop(): string[] {
  const { view, asked } = openView()
  view.setPlaying(true)
  view.setPlaying(false)
  return asked
}

function row(root: Gtk.Widget, title: string): Adw.ActionRow | null {
  if (root instanceof Adw.ActionRow && root.title === title) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = row(child, title)
    if (found) return found
  }
  return null
}

/** Tap `entry` in the mood list of a zone; report what the engine and the window hear, and when a toast may come. */
export function chooseMood(entry: string): { edits: unknown[]; heard: string[]; early: number; late: number } {
  const { view, internals } = openView()
  const map = { mapData: { id: 'm', columns: 1, rows: 1, layers: [], mood: 'night' } }
  const resource = { path: '/p', data: {}, maps: new Map([['m', map]]), missingPictures: () => [] }
  internals._refProject = { resource }
  internals._mapData = { ...map.mapData, zones: [{ id: 'pond', name: 'Pond', cells: [] }] }
  const edits: unknown[] = []
  const engine = (view as unknown as { _engine: { editZone?(id: string, change: unknown): void } })._engine
  engine.editZone = (id, change) => void edits.push([id, change])
  const heard: string[] = []
  view.connect('zone-mood-chosen', (_v: unknown, mood: string) => void heard.push(mood))
  const window = new Adw.Window({ content: view })
  window.present()
  internals._openZoneSettings('pond')
  const settings = internals._zoneDialog?.dialog
  if (!settings) throw new Error('the zone dialog did not open')
  row(settings, 'Mood')?.emit('activated')
  const list = window.get_visible_dialog()
  if (!list || list === settings) throw new Error('the list did not open')
  row(list, entry)?.emit('activated')
  list.force_close()
  let toasts = 0
  view.afterZoneDialog(() => void toasts++)
  const early = toasts
  settings.force_close()
  const late = toasts
  window.destroy()
  return { edits, heard, early, late }
}
