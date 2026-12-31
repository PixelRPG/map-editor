/** The widget half of `new-thing-place.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { type ObjectPlacement, PlaceObjectCommand } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { mapIsOpen, openGame } from './every-page.probe.ts'

export { hasDisplay } from './display.probe.ts'

const MAP = 'garden'

function press(widget: Gtk.Widget | null | undefined, label: string): boolean {
  if (!widget) return false
  if (widget instanceof Gtk.Button) {
    const words = (at: Gtk.Widget | null): boolean => {
      if (!at) return false
      if (at instanceof Gtk.Label && at.label === label) return true
      for (let child = at.get_first_child(); child; child = child.get_next_sibling()) if (words(child)) return true
      return false
    }
    if (words(widget)) {
      widget.emit('clicked')
      return true
    }
  }
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling())
    if (press(child, label)) return true
  return false
}

/** The view must not change: going to another one starts at once with the dialog. */
const SETTLED_MS = 300
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

interface MapParts {
  _router: { currentView: string | null }
  newThings: { inHand: { commandDone(command: PlaceObjectCommand): void } }
  _toast_overlay: Gtk.Widget
  _scene_editor_view: {
    readonly armedObjectBrush: string | null
    readonly _activeTool: string
    readonly _shownPage: string
    readonly _mapData: { objectPlacements?: ObjectPlacement[]; layers: { id: string }[] }
    readonly _pages: {
      selected: Gtk.Widget & { placement: { placementId: string } | null }
      brush: Gtk.Widget & {
        _object_name: Gtk.Label
        _object_palette: Gtk.Widget
        _object_search_place: Adw.Bin
        setObjectBrushes(brushes: { id: string; name: string; color: string }[]): void
      }
    }
    _engine: unknown
    things: { pointDoor(placementId: string, mapId: string, tile: { x: number; y: number }): boolean }
    placementMoved(placementId: string): void
    offerThings(): void
  }
}

/** What stands in the labels and fields below `root`. */
function wordsIn(root: Gtk.Widget): string[] {
  const words = root instanceof Gtk.Label ? [root.label] : root instanceof Gtk.Text ? [root.text ?? ''] : []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) words.push(...wordsIn(child))
  return words
}

async function openMap() {
  // So that an enemy has something to switch on.
  const { window, parts, act, close } = await openGame(
    undefined,
    ({ gameSystems }) => delete gameSystems?.['combat-action'],
  )
  const map = parts as unknown as MapParts
  act('open-scene-by-id', MAP)
  await until(() => map._router.currentView === 'map')
  await mapIsOpen(parts, MAP)
  const view = map._scene_editor_view
  const dialog = () => window.get_visible_dialog()
  const make = async (kind: string) => {
    const before = view.armedObjectBrush
    act('new-thing')
    await until(() => press(dialog(), kind))
    await until(() => press(dialog(), 'Create'))
    await until(() => view.armedObjectBrush !== before)
  }
  /** What a tap on the map does; without a graphics card there is no canvas to tap. */
  const putDown = () => {
    const defId = view.armedObjectBrush ?? ''
    const layerId = view._mapData.layers[0].id
    const placement: ObjectPlacement = { id: `new-${defId}`, defId, layerId, tileX: 1, tileY: 1 }
    view._mapData.objectPlacements = [...(view._mapData.objectPlacements ?? []), placement]
    map.newThings.inHand.commandDone(new PlaceObjectCommand({ placement }))
  }
  const said = () => wordsIn(map._toast_overlay)
  return { act, close, dialog, make, map, putDown, said, view }
}

/** The view one is in after "New thing" on the map was opened, closed, opened again and answered. */
export async function placesOfNewThing() {
  const { act, close, dialog, make, map, putDown, view } = await openMap()
  const { _router: router } = map
  const start = router.currentView
  act('new-thing')
  await until(() => dialog() !== null)
  await pause(SETTLED_MS)
  const above = [dialog()?.title, router.currentView]
  dialog()?.force_close()
  await until(() => dialog() === null)
  await pause(SETTLED_MS)
  const closed = router.currentView
  await make('Sign')
  const made = [router.currentView, view._activeTool]
  putDown()
  await until(() => view._activeTool === 'select')
  const down = [router.currentView, view._shownPage]
  const order = wordsIn(view._pages.selected).filter((words) => ['Dialogue', 'Edit in Library'].includes(words))
  close()
  return { start, above, closed, made, down, order }
}

/** What is said while a new enemy and a new gate are in the hand, and what is in it after Undo. */
export async function wordsOfNewThing() {
  const { close, make, map, said, view } = await openMap()
  await make('Enemy')
  await until(() => said().some((words) => words.includes('Fighting')))
  const enemy = said()
  const pressed = press(map._toast_overlay, 'Undo')
  await until(() => view.armedObjectBrush === null)
  const undone = [pressed, view.armedObjectBrush]
  // It fades, and the next one stands in the same place.
  await until(() => !said().some((words) => words.includes('Fighting is on')))
  await make('Gate')
  await until(() => said().some((words) => words.includes('gate')))
  const gate = said()
  close()
  return { enemy, undone, gate }
}

/** The thing marked in the grid of the Brush page and named above it: with it in the hand, with the pencil, back, and one that was searched. */
export async function markedWithEachTool() {
  const { act, close, make, view } = await openMap()
  const { _object_name: name, _object_palette: palette } = view._pages.brush
  const marked = () => {
    const flow = palette.get_first_child() as Gtk.FlowBox
    return [name.label, ...flow.get_selected_children().map((child) => child.get_tooltip_text())]
  }
  await make('Sign')
  const seen = [marked()]
  for (const tool of ['pencil', 'object']) {
    act('set-tool', tool)
    await until(() => view._activeTool === tool)
    seen.push(marked())
  }
  // One that was looked for, taken with the pencil in the hand: the search stays.
  const { brush } = view._pages
  brush.setObjectBrushes(Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, name: `Bush ${i}`, color: 'green' })))
  act('set-object-brush', 't1')
  act('set-tool', 'pencil')
  // It listens to its search while it is shown.
  view.offerThings()
  await until(() => brush.get_mapped())
  const field = brush._object_search_place.get_child() as Gtk.SearchEntry
  field.set_text('Bush 7')
  field.emit('search-changed')
  act('set-object-brush', 't7')
  const found = [field.text, view._activeTool, ...marked()]
  close()
  return { seen, found }
}

/** The thing the page "Selected" is about after a door got its map and was moved, without and with it being chosen. */
export async function shownAfterEdits() {
  const { close, view } = await openMap()
  const door = view._mapData.objectPlacements?.find(({ id }) => id.includes('door'))?.id ?? ''
  let selected: string[] = []
  const excalibur = new Proxy(
    { setPlacementOverrides: () => true, getSelectedPlacements: () => selected },
    { get: (known, name) => Reflect.get(known, name) ?? (() => undefined) },
  )
  const real = view._engine
  const shown = () => view._pages.selected.placement?.placementId ?? null
  view._engine = { excalibur }
  const pointed = view.things.pointDoor(door, MAP, { x: 1, y: 1 })
  view.placementMoved(door)
  const answer = { pointed, unchosen: shown(), chosen: false }
  selected = [door]
  view.things.pointDoor(door, MAP, { x: 2, y: 1 })
  answer.chosen = shown() === door
  view._engine = real
  close()
  return answer
}
