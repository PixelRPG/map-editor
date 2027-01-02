/** The widget half of `zoom-into-the-map.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectData, MapData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { AtlasCanvas, Engine, KeyRepeat, MapSpot } from '@pixelrpg/gjs'
import { WheelDeltaMode } from 'excalibur'

import { openGame } from './every-page.probe.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null; readonly ahead: Engine | null }
  readonly _router: { readonly currentView: string | null }
  readonly _atlas_view: { readonly _atlas: AtlasCanvas }
  readonly _border_hint: Gtk.Revealer
  readonly _root_stack: Gtk.Stack
  readonly _worldAndMap: { readonly _keys: Pick<KeyRepeat, 'pressed' | 'released'> }
  readonly _scene_editor_view: Gtk.Widget
  readonly _ownRun: { readonly building: { readonly isOn: boolean }; stop(): void }
  readonly _friendsInRun: { readonly door: object }
  readonly _projectStore: {
    readonly maps: { renameMap(mapId: string, name: string): unknown }
    readonly _events: { emit(event: string, change: Record<string, string>): void }
  }
}

interface CanvasParts {
  _zoomByWheel(notches: number, anchor: { x: number; y: number }): void
  readonly _zoomGesture: Gtk.GestureZoom
}

/** What one way over a border came to. */
export interface Crossing {
  /** The zoom after each notch of a turn that is longer than the way. */
  readonly zooms: readonly number[]
  /** The page once that turn is over, and whether the line at the border stood there. */
  readonly stoppedAt: readonly [page: string | null, isHinted: boolean]
  /** Which page is shown in the end, and in which zoom. */
  readonly ends: readonly [page: string | null, zoom: number]
  /** How far one point of the map moved from the one page to the other, in px of the window. */
  readonly moved: readonly number[]
}

export interface ZoomGame {
  /** Whether the pages lie over the map editor, whose engine draws behind them. */
  readonly isMapBelow: boolean
  /** `ahead`: wait at the border until an engine is up. */
  wheelIn(
    ahead: boolean,
  ): Promise<Crossing & { readonly isSameEngine: boolean; readonly isDrawn: boolean; readonly tookMs: number }>
  /**
   * `isAgain`: whether an engine comes up again for the map one just left. `listens`: whether a new turn the same
   * way did something, first on the map one came to, then in World.
   */
  wheelOut(): Promise<Crossing & { readonly isAgain: boolean; readonly listens: readonly boolean[] }>
  /** Two fingers go so far apart, or together. The page and the zoom once they are gone. */
  pinch(scale: number): Promise<readonly [page: string | null, zoom: number]>
  /** Press the key so often without letting go, and then once anew; the pages after each. */
  key(name: 'zoom-in' | 'zoom-out', repeats: number): Promise<readonly (string | null)[]>
  /** Whether an engine is up behind World at the border: before and after such an edit. */
  aheadOfAnEdit(what: 'name' | 'picture' | 'a friend builds there'): Promise<readonly boolean[]>
  /**
   * Take the tools into a run on the open map and zoom out by wheel, over the border.
   * Which page that led to, and whether the run is still on, there and back on the map.
   */
  zoomOutOfARun(): Promise<{
    readonly ends: string | null
    readonly isRunOn: boolean
    readonly isSameOnReturn: boolean
  }>
  /** Whether a screen reader is kept from the map editor: at the border with an engine up, and on the map. */
  hiddenFromReaders(): Promise<readonly boolean[]>
  /** Go over the border, and turn back before the map is there: the page then. */
  turnBack(): Promise<string | null>
  close(): Promise<void>
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Longer than a wheel has to lie still for a new turn. */
const NEW_TURN = 300

/** Take every layer and thing off a map before the game is opened. */
export function emptyMap(mapId: string) {
  return (project: GameProjectData, folder: string): void => {
    const file = join(folder, project.maps.find(({ id }) => id === mapId)?.path ?? '')
    const map = JSON.parse(readFileSync(file, 'utf8')) as MapData
    writeFileSync(file, JSON.stringify({ ...map, layers: [], objectPlacements: [] }))
  }
}

/** Open a game in a window of this size and look at the whole of `mapId` in World. */
export async function zoomGame(
  size: { readonly width: number; readonly height: number },
  mapId: string,
  edit?: Parameters<typeof openGame>[1],
): Promise<ZoomGame> {
  const { parts: all, act, close } = await openGame(size, edit)
  const parts = all as unknown as Parts
  const canvas = parts._atlas_view._atlas
  const hand = canvas as unknown as CanvasParts
  const engine = () => parts._engineCtl.engine
  const page = () => parts._router.currentView
  const middle = () => ({ x: canvas.get_width() / 2, y: canvas.get_height() / 2 })
  const mapZoom = () => engine()?.getCameraZoom() ?? Number.NaN
  const shown = () => [page(), Math.round((page() === 'map' ? mapZoom() : canvas.zoom / 8) * 100) / 100] as const
  const toWorld = async () => {
    if (page() !== 'world') act('back-to-atlas')
    canvas.setZoom(8)
    canvas.focusScene(mapId)
    // An engine that is nobody's any more goes once World lies still.
    await until(() => engine() === null && parts._engineCtl.ahead === null && canvas.isCameraReady)
    await pause(NEW_TURN)
  }
  const movedBy = (from: MapSpot | null, to: MapSpot | null) =>
    from && to
      ? [to.at.x + (from.x - to.x) * to.zoom - from.at.x, to.at.y + (from.y - to.y) * to.zoom - from.at.y].map(
          Math.round,
        )
      : [Number.NaN]
  const turnOnMap = (notches: number) => {
    const { x, y } = { x: canvas.get_width() / 2, y: canvas.get_height() / 2 }
    const event = { deltaY: -3 * notches, deltaMode: WheelDeltaMode.Line, screenX: x, screenY: y }
    engine()?.excalibur?.excalibur.input.pointers.primary.emit('wheel', event as never)
  }
  const pinchMap = (scale: number) => {
    const map = engine() as unknown as { _widget: Gtk.Widget } | null
    const controllers = map?._widget.observe_controllers()
    const every = Array.from({ length: controllers?.get_n_items() ?? 0 }, (_, index) => controllers?.get_item(index))
    const fingers = every.find((one) => one?.constructor.name === 'Gtk_GestureZoom') as Gtk.GestureZoom | undefined
    if (!fingers) throw new Error('no pinch on the map')
    fingers.get_scale_delta = () => scale
    fingers.emit('begin', null)
    fingers.emit('update', null)
    fingers.emit('end', null)
  }
  /** Not once a spec looks, which may be a new turn on a slow computer. */
  const turnWhenThereIs = (name: 'map' | 'world', turn: () => void) => {
    const id = parts._root_stack.connect('notify::visible-child-name', () => {
      parts._root_stack.disconnect(id)
      queueMicrotask(() => {
        if (page() === name) turn()
        else throw new Error(`${name} did not come`)
      })
    })
  }
  /** Whether a new turn does something, once the page that just came is seen. */
  const turnsAnew = async (turn: () => void, zoom: () => number) => {
    const before = zoom()
    for (let tries = 0; tries < 20 && zoom() === before; tries += 1) {
      await pause(NEW_TURN)
      turn()
    }
    return zoom() !== before
  }
  // A game whose start map has nothing on it opens World.
  await until(() => page() === 'world' || engine()?.currentMapId != null)
  await toWorld()

  return {
    isMapBelow: parts._scene_editor_view.get_next_sibling() === parts._root_stack,
    async wheelIn(ahead) {
      await toWorld()
      const zooms = [1, 1, 1, 1, 1].map(() => {
        hand._zoomByWheel(1, middle())
        return canvas.zoom / 8
      })
      const stoppedAt = [page(), parts._border_hint.reveal_child] as const
      if (ahead) await until(() => parts._engineCtl.ahead?.currentMapId === mapId)
      await pause(NEW_TURN)
      const wasAhead = parts._engineCtl.ahead
      const before = canvas.spotOf(mapId, true)
      // The wheel still turns when the page changes, and is not meant for the map.
      turnWhenThereIs('map', () => turnOnMap(1))
      const since = performance.now()
      hand._zoomByWheel(1, middle())
      let first: MapSpot | null = null
      let isDrawn = false
      await until(() => {
        if (page() !== 'map' || !engine()?.isMapDrawn()) return false
        isDrawn = true
        first = engine()?.getSpot() ?? null
        return true
      })
      return {
        zooms,
        stoppedAt,
        ends: shown(),
        moved: movedBy(before, first),
        isSameEngine: wasAhead !== null && wasAhead === engine(),
        isDrawn,
        tookMs: performance.now() - since,
      }
    },
    async wheelOut() {
      const mapListens = await turnsAnew(() => turnOnMap(1), mapZoom)
      const zooms: number[] = []
      for (let turn = 0; turn < 16; turn += 1) {
        turnOnMap(-1)
        zooms.push(Math.round(mapZoom() * 100) / 100)
      }
      const stoppedAt = [page(), parts._border_hint.reveal_child] as const
      await pause(NEW_TURN)
      const before = engine()?.getSpot() ?? null
      turnWhenThereIs('world', () => hand._zoomByWheel(-1, middle()))
      turnOnMap(-1)
      await until(() => page() === 'world')
      const there = { ends: shown(), moved: movedBy(before, canvas.spotOf(mapId, true)) }
      // Longer than World lies still before it looks what comes next.
      await pause(400)
      const isAgain = parts._engineCtl.ahead !== null
      const worldListens = await turnsAnew(
        () => hand._zoomByWheel(-1, middle()),
        () => canvas.zoom,
      )
      return { zooms, stoppedAt, ...there, isAgain, listens: [mapListens, worldListens] }
    },
    async pinch(scale) {
      if (page() === 'world') {
        const { _zoomGesture: fingers } = hand
        fingers.emit('begin', null)
        fingers.emit('scale-changed', scale)
        fingers.emit('end', null)
      } else {
        pinchMap(scale)
      }
      const from = page()
      const isOver = scale > 1.2 || scale < 0.8
      if (isOver) await until(() => page() !== from)
      // Long enough that a pinch which stays on its page would have led on.
      await pause(500)
      // A slow machine takes longer to come to rest.
      await until(() => !canvas.isEasing)
      return shown()
    },
    async key(name, repeats) {
      const { _keys: keys } = parts._worldAndMap
      const pages: (string | null)[] = []
      for (let turn = 0; turn < repeats; turn += 1) {
        keys.pressed(20)
        act(name)
      }
      // A key that is held stops at the border: nothing may come, and it would come with the last step.
      await pause(200)
      pages.push(page())
      keys.released(20)
      const from = page()
      keys.pressed(20)
      act(name)
      keys.released(20)
      await until(() => page() !== from)
      pages.push(page())
      return pages
    },
    async aheadOfAnEdit(what) {
      await toWorld()
      for (let turn = 0; turn < 5; turn += 1) hand._zoomByWheel(1, middle())
      await until(() => parts._engineCtl.ahead?.currentMapId === mapId)
      const before = parts._engineCtl.ahead !== null
      if (what === 'name') parts._projectStore.maps.renameMap(mapId, 'Another name')
      else
        parts._projectStore._events.emit(what === 'picture' ? 'picture-changed' : 'closed-map-edited', {
          spriteSetId: 'any',
          mapId,
        })
      return [before, parts._engineCtl.ahead !== null]
    },
    async zoomOutOfARun() {
      act('play')
      await until(() => engine()?.isWorldAlive() === true)
      // Somebody is in from another device.
      Object.defineProperty(parts._friendsInRun.door, 'hasFriendsIn', { configurable: true, value: true })
      act('play')
      await until(() => parts._ownRun.building.isOn)
      const played = engine()
      for (let round = 0; round < 3 && page() === 'map'; round += 1) {
        for (let turn = 0; turn < 16; turn += 1) turnOnMap(-1)
        await pause(NEW_TURN)
      }
      await until(() => page() === 'world')
      const ends = page()
      const isRunOn = engine() === played && played?.isWorldAlive() === true && parts._ownRun.building.isOn
      act('open-scene-by-id', mapId)
      await until(() => page() === 'map')
      const left = { ends, isRunOn, isSameOnReturn: engine() === played }
      delete (parts._friendsInRun.door as { hasFriendsIn?: boolean }).hasFriendsIn
      parts._ownRun.stop()
      await until(() => engine()?.isWorldAlive() === false)
      return left
    },
    async hiddenFromReaders() {
      const editor = parts._scene_editor_view
      // GTK tells nobody the value of a state.
      const said: boolean[] = []
      const { update_state: tell } = editor
      editor.update_state = (states, values) => {
        if (states.includes(Gtk.AccessibleState.HIDDEN)) said.push(Boolean(values[0]))
        tell.call(editor, states, values)
      }
      await toWorld()
      for (let turn = 0; turn < 5; turn += 1) hand._zoomByWheel(1, middle())
      await until(() => parts._engineCtl.ahead?.currentMapId === mapId && editor.visible)
      const below = said.at(-1) === true
      await pause(NEW_TURN)
      hand._zoomByWheel(1, middle())
      await until(() => page() === 'map')
      return [below, said.at(-1) === true]
    },
    async turnBack() {
      await toWorld()
      for (let turn = 0; turn < 5; turn += 1) hand._zoomByWheel(1, middle())
      await pause(NEW_TURN)
      hand._zoomByWheel(1, middle())
      hand._zoomByWheel(-1, middle())
      await pause(1500)
      return page()
    },
    async close() {
      await toWorld()
      close()
    },
  }
}
