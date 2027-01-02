/** The widget half of `system-switches.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import { type Command, EngineEvent, type GameProjectData, type LayerData, type MapData } from '@pixelrpg/engine'

import { openLibrary, wordsOf } from './library-verbs.probe.ts'

/** The sheet of the starter game, and two of its tiles: a lake, and a path for over it. */
const SHEET = 'roguelike'
const LAKE = 0
const PATH = 632

interface Parts {
  _engineCtl: { _events: { emit(event: string, told: unknown): void } }
  _carried: { host: { broughtCarrying(): void } }
  _projects: { ctx: { setProject(project: unknown): void } }
  _projectStore: {
    readonly data: GameProjectData
    mapDatas(): MapData[]
    setGameSystemEnabled(id: string, on: boolean): void
    removeEntity(id: string): void
    upsertEntity(entity: unknown, by: string): void
  }
}

/** A window on the map of a new game, painted with a stand-in for the engine. */
export async function openPainted() {
  const at = await openLibrary()
  at.standOnMap()
  const parts = at.parts as unknown as Parts
  const store = parts._projectStore
  // Read anew each time: a change puts another record there.
  const sheetNow = () => at.project?.resource.spriteSets.get(SHEET)?.data
  const [map] = store.mapDatas()
  if (!sheetNow() || !map) throw new Error('The starter game has another sheet or no map')

  /** What is painted on the one cell, from below. */
  let cell: readonly number[] = []
  const onScreen = () => ({
    mapData: {
      layers: cell.map((spriteId, n): LayerData => {
        const sprites = [{ x: 0, y: 0, spriteSetId: SHEET, spriteId }]
        return { id: `${n}`, name: '', visible: true, plane: 'ground', sprites }
      }),
    },
    getTileMapForLayer: () => undefined,
    getSpriteSetResource: () => ({ data: sheetNow() }),
  })
  let resource = onScreen()
  const excalibur = {
    finishStroke: () => {},
    nextStep: () => null,
    getPendingWay: () => null,
    canUndo: () => false,
    canRedo: () => false,
    gameProjectResource: { getMapResource: (id: string) => (id === map.id ? resource : null) },
  }
  const engine = {
    excalibur,
    currentMapId: map.id,
    isPlayedHere: () => false,
    getCameraView: () => null,
    getSelectedPlacements: () => [],
    refreshTileSolidsForSpriteSet: () => {},
    projectChanged: () => {},
  }
  Object.defineProperty(parts._engineCtl, 'engine', { configurable: true, get: () => engine })

  const emit = (event: string, told: unknown) => parts._engineCtl._events.emit(event, told)
  /** What is said while `go` runs. */
  const during = (go: () => void): (string | null)[] => {
    const before = new Set(at.toasts())
    at.there(go)
    return at
      .toasts()
      .filter((toast) => !before.has(toast))
      .map(wordsOf)
  }
  const newest = () => at.toasts().at(-1) as Adw.Toast
  const isCarrier = (id: number) =>
    sheetNow()?.sprites.find((sprite) => sprite.id === id)?.tileProperties?.carries === true
  return {
    during,
    newest,
    store,
    close: at.close,
    isOn: (id: string) => store.data.gameSystems?.[id]?.enabled,
    use: (id: string) => during(() => at.window.activateAction('win', 'use-game-system', id)),
    /** Somebody paints these on a cell of the map, on top of each other. */
    paint: (ids: readonly number[], origin?: string) =>
      during(() => {
        cell = ids
        resource = onScreen()
        const footprint = () => ({ layerId: 'l', tiles: [{ tileX: 0, tileY: 0 }] })
        const command = { kind: 'tile.paint', payload: {}, footprint } as unknown as Command
        emit(EngineEvent.COMMAND_EXECUTED, { mapId: map.id, command, origin })
      }),
    press: () => during(() => newest().emit('button-clicked')),
    /** An action that carries something switched carrying on. */
    bringCarrying: () => {
      store.setGameSystemEnabled('carrying', true)
      parts._carried.host.broughtCarrying()
    },
    openAgain: () => during(() => parts._projects.ctx.setProject(at.project)),
    isPathBridge: () => isCarrier(PATH),
    /** As in a game from before there were bridges: each tile of one is a wall. Answers which. */
    makeOld: () => {
      const carriers = sheetNow()?.sprites.filter(({ tileProperties }) => tileProperties?.carries) ?? []
      for (const sprite of carriers) {
        delete sprite.tileProperties
        sprite.solid = true
      }
      return carriers.filter(({ tags }) => tags?.includes('pier')).map(({ id }) => id)
    },
    isCarrier,
    /** A run: the hero stands before this tile. */
    blockedBy: (spriteId: number) =>
      during(() => {
        map.layers[0].sprites = [{ x: 3, y: 3, spriteSetId: SHEET, spriteId }]
        emit(EngineEvent.WAY_BLOCKED, { mapId: map.id, tiles: [{ tileX: 3, tileY: 3 }] })
      }),
  }
}

export { LAKE, PATH }
