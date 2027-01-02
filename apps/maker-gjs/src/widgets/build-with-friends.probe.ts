/** The widget half of `build-with-friends.gl.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'
import { EngineEvent, heroesIn, livingMaps, type MapScene, whose } from '@pixelrpg/engine'
import { type Engine, LayerRow } from '@pixelrpg/gjs'

import type { ViewName } from '../services/view-mode-map.ts'
import { openGame, pause, settle } from './every-page.probe.ts'

/** The player at the other device. */
const FRIEND = 'player-2'

export { hasGl } from './stop-keeps-the-place.probe.ts'

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _friendsInRun: { readonly door: object }
  readonly _ownRun: { readonly building: { readonly isOn: boolean } }
  readonly _scene_editor_view: {
    readonly _pages: { readonly layers: Gtk.Widget }
    readonly activeLayerId: string | null
    readonly sceneName: string
  }
  readonly _router: { readonly currentView: ViewName | null }
  readonly _toasts: { addToast(toast: Adw.Toast): void }
}

export interface TriedEdit {
  /** All the window said of it, and what of it one can read on the screen. */
  readonly said: readonly string[]
  readonly isOnScreen: boolean
  /** Whether the layers and the size are the same, and the same layer is in hand. */
  readonly isAsBefore: boolean
}

export interface WithFriendsReport {
  readonly added: TriedEdit
  readonly locked: TriedEdit
  readonly deleted: TriedEdit
  readonly resized: TriedEdit
}

const all = (widget: Gtk.Widget): Gtk.Widget[] => {
  const found = [widget]
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...all(child))
  return found
}

/** Play on the village with somebody of another device, and take the tools. */
async function builtRun() {
  const { window, parts: all_, act, close } = await openGame()
  const parts = all_ as unknown as Parts
  const engine = () => parts._engineCtl.engine
  const end = () => {
    delete (parts._friendsInRun.door as { hasFriendsIn?: boolean }).hasFriendsIn
    close()
  }
  const begin = async () => {
    act('open-scene-by-id', 'village')
    await until(() => engine()?.currentMapId === 'village')
    act('play')
    await until(() => engine()?.isPlayedHere() === true)
    const me = engine()?.excalibur?.localPlayerId ?? ''
    engine()?.excalibur?.setSeats([
      { playerId: me, source: { kind: 'keyboard', part: 'whole' } },
      { playerId: FRIEND, source: { kind: 'line', name: 'Mia' } },
    ])
    Object.defineProperty(parts._friendsInRun.door, 'hasFriendsIn', { configurable: true, value: true })
    act('play')
    await until(() => parts._ownRun.building.isOn)
  }
  return { window, parts, act, engine, begin, end }
}

/** Go on building on another map, play there, and come back to the map of the friend. */
export async function buildElsewhere() {
  const { parts, act, engine, begin, end } = await builtRun()
  /** The maps that are played, each with who has a hero there. */
  const played = () => {
    const game = engine()?.excalibur?.excalibur
    return (game ? livingMaps(game) : [])
      .map((map) => [(map as MapScene).mapResource.mapData.id, ...heroesIn(map).map(whose)].join(' '))
      .sort()
  }
  const now = () => ({
    page: parts._router.currentView,
    title: parts._scene_editor_view.sceneName,
    played: played(),
    isBuilding: parts._ownRun.building.isOn,
  })
  const go = async (mapId: string) => {
    act('open-scene-by-id', mapId)
    await until(() => engine()?.currentMapId === mapId && parts._scene_editor_view.activeLayerId !== null)
    await until(() => played().length > 0)
    await pause(300)
  }
  try {
    await begin()
    await until(() => played().join() === `village ${FRIEND}`)
    const run = engine()
    const said: string[] = []
    const { addToast } = parts._toasts
    parts._toasts.addToast = function (toast) {
      said.push(toast.title)
      addToast.call(this, toast)
    }
    await go('inn')
    const there = now()
    const before = JSON.stringify(mapOf(run, 'inn'))
    run?.excalibur?.placeObjectAt(run.excalibur.gameProjectResource?.data.entityLibrary?.[0].id ?? '', null, 3, 3)
    const isPlaced = JSON.stringify(mapOf(run, 'inn')) !== before
    act('undo')
    const isUndone = JSON.stringify(mapOf(run, 'inn')) === before
    act('play')
    await until(() => run?.isPlayedHere() === true && played().length === 2 && played()[0] !== 'inn')
    const plays = now()
    act('play')
    await until(() => parts._ownRun.building.isOn)
    await go('village')
    return { there, edits: [isPlaced, isUndone], plays, back: now(), said, isSameRun: engine() === run }
  } finally {
    end()
  }
}

const mapOf = (engine: Engine | null, mapId: string) =>
  engine?.excalibur?.gameProjectResource?.maps.get(mapId)?.mapData.objectPlacements

/** Play with somebody of another device, take the tools, and change the map. */
export async function buildWithFriends(): Promise<WithFriendsReport> {
  const { window, parts, act, engine, begin, end } = await builtRun()
  const view = parts._scene_editor_view
  const rows = () => all(view._pages.layers).filter((widget) => widget instanceof LayerRow)
  const columns = () => engine()?.excalibur?.gameProjectResource?.maps.get('village')?.mapData.columns
  /** What the page says of every layer, the one in hand, and how wide the map is. */
  const layers = () =>
    JSON.stringify([rows().map((row) => [row.layerName, row.visible, row.locked]), view.activeLayerId, columns()])
  const said: string[] = []
  /** Of each message, whether it was there in the first picture after it was said. */
  const drawn: boolean[] = []
  const labelsOf = (words: string | null) =>
    all(window).filter((label) => label instanceof Gtk.Label && label.get_mapped() && label.label === words)
  const shown: Adw.Toast[] = []
  const { addToast } = parts._toasts
  parts._toasts.addToast = function (toast) {
    // The one before says the same and is still fading.
    const fading = labelsOf(toast.title)
    said.push(toast.title)
    shown.push(toast)
    addToast.call(this, toast)
    // Not later: it stays for three seconds, and a slow machine may need longer to get back to us.
    const clock = window.get_frame_clock()
    const id = clock?.connect('after-paint', () => {
      clock.disconnect(id as number)
      drawn.push(labelsOf(toast.title).some((label) => !fading.includes(label)))
    })
  }
  const tried = async (edit: () => void): Promise<TriedEdit> => {
    const before = layers()
    // What was said of the one before would keep a new message waiting.
    for (const toast of shown.splice(0)) toast.dismiss()
    said.length = 0
    drawn.length = 0
    edit()
    await until(() => drawn.length > 0 || layers() !== before)
    // All of it is said in the turn of the tap; a second message would be here by now.
    await pause(300)
    settle()
    const isOnScreen = drawn.every(Boolean)
    return { said: [...said], isOnScreen, isAsBefore: layers() === before }
  }
  try {
    await begin()
    const row = () => {
      // The layer in hand: with it gone, another one would be.
      const found = rows().find(({ layerName }) => layerName === 'Ground')
      if (!found) throw new Error(`No such layer: ${layers()}`)
      return found
    }
    const added = await tried(() => act('new-layer', 'ground'))
    const locked = await tried(() => row().set_property('locked', true))
    const deleted = await tried(() => void row().activate_action('layer.delete', null))
    const change = { left: 0, right: 2, top: 0, bottom: 0 }
    const resized = await tried(() => engine()?.excalibur?.mapEvents?.emit(EngineEvent.MAP_EDGE_DRAGGED, { change }))
    return { added, locked, deleted, resized }
  } finally {
    end()
  }
}
