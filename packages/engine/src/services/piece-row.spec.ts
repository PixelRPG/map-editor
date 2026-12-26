/** What a swipe with a tall tree in the hand plants, through the real tools. */

import { describe, expect, it } from '@gjsify/unit'
import { type Entity, EventEmitter, type Vector, type World } from 'excalibur'

// First, so that the commands are there before the scene that needs them.
import '../commands/index.ts'
import { DragIntentComponent, EditorModeComponent } from '../components/index.ts'
import { CommandHistory } from '../engine/command-history.ts'
import { EditorSession } from '../engine/editor-session.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { TileEditorSystem } from '../systems/tile-editor.system.ts'
import type { LayerPlane, MapData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'

/** The tree is 5 over 9 on a sheet of four a row. */
const [CROWN, TRUNK] = [5, 9]
const SIZE = 6
const TILE = 16

const sheet = () =>
  ({
    data: {
      id: 'tiles',
      columns: 4,
      rows: 4,
      pieces: [{ col: 1, row: 1, columns: 1, rows: 2, above: 1 }],
      sprites: Array.from({ length: 16 }, (_, id) => ({ id })),
    },
    sprites: Array.from({ length: 16 }, () => ({ clone: () => ({}) })),
    animations: {},
    hasHoles: () => true,
  }) as unknown as SpriteSetResource

/** A field of `planes`, one layer each and called after it, with the pencil and the tree in the hand. */
async function open(...planes: LayerPlane[]) {
  const mapData = {
    id: 'field',
    name: 'field',
    version: '1.0.0',
    columns: SIZE,
    rows: SIZE,
    tileWidth: TILE,
    tileHeight: TILE,
    spriteSets: [{ id: 'tiles', path: '../tiles.json', type: 'spriteset', firstGid: 1 }],
    objectPlacements: [],
    layers: planes.map((plane) => ({ id: plane, name: plane, visible: true, plane, sprites: [] })),
  } as unknown as MapData
  const mapResource = new MapResource('maps/field.json', {
    headless: true,
    mapData,
    preloadedSpriteSets: new Map([['tiles', sheet()]]),
  })
  await mapResource.load()
  const entities: Entity[] = []
  const scene = Object.create(MapScene.prototype) as MapScene
  Object.assign(scene, {
    engine: {
      currentScene: scene,
      input: { pointers: { primary: new EventEmitter() } },
      screen: { screenToWorldCoordinates: (point: Vector) => point, getWorldBounds: () => null },
    },
    camera: { zoom: 1 },
    mapResource,
    entityLibrary: [],
    world: { entityManager: { entities } },
    add: (entity: Entity) => void entities.push(entity),
  })
  mapResource.addToScene(scene)
  const events = new EventEmitter<EngineEventMap>()
  const session = new EditorSession(() => scene, events)
  const history = new CommandHistory(() => scene, events, { currentMapId: () => 'field', closedMap: () => null })
  SessionState.set(scene, new EditorModeComponent())
  new TileEditorSystem(events).onInitialize({} as World, scene)
  session.activeTool = 'pencil'
  session.activeLayer = planes[0]
  session.activeStamp = { columns: 1, rows: 2, spriteIds: [CROWN + 1, TRUNK + 1] }

  const at = (x: number, y: number) => ({ screenPos: { x: x * TILE + 8, y: y * TILE + 8 } }) as never
  const where = (spriteId: number) => {
    mapResource.syncShadowToMapData()
    return mapData.layers.flatMap(({ plane, sprites = [] }) =>
      sprites.filter((sprite) => sprite.spriteId === spriteId).map(({ x, y }) => `${plane} ${x},${y}`),
    )
  }
  return {
    mapData,
    history,
    where,
    intent: () => SessionState.get(scene, DragIntentComponent)?.intent,
    press: (x: number, y: number) => events.emit(EngineEvent.POINTER_DRAG_START, at(x, y)),
    move: (x: number, y: number) => events.emit(EngineEvent.POINTER_DRAG_MOVE, at(x, y)),
    lift: (x: number, y: number, cancelled = false) =>
      events.emit(EngineEvent.POINTER_DRAG_END, { ...(at(x, y) as object), cancelled } as never),
  }
}

export default async () => {
  await describe('a swipe with a tree in the hand', async () => {
    await it('plants a row, one beside the other, seen at once and one step to undo', async () => {
      const map = await open('ground', 'overlay')
      map.press(1, 1)
      expect(map.intent()).toBe('stroke')
      map.move(4, 1)
      const trunks = ['ground 1,2', 'ground 2,2', 'ground 3,2', 'ground 4,2']
      expect(map.where(TRUNK)).toStrictEqual(trunks)
      // Out over the edge of the map: the ones that are there stay.
      map.move(4, -3)
      map.lift(4, -3)
      expect(map.where(TRUNK)).toStrictEqual(trunks)
      expect(map.where(CROWN)).toStrictEqual(['overlay 1,1', 'overlay 2,1', 'overlay 3,1', 'overlay 4,1'])
      map.history.undo()
      expect(map.where(TRUNK)).toStrictEqual([])
    })

    await it('leaves room for the whole tree when it goes down', async () => {
      const map = await open('ground', 'overlay')
      map.press(2, 0)
      map.move(2, 5)
      map.lift(2, 5)
      expect(map.where(CROWN)).toStrictEqual(['overlay 2,0', 'overlay 2,2', 'overlay 2,4'])
      expect(map.where(TRUNK)).toStrictEqual(['ground 2,1', 'ground 2,3', 'ground 2,5'])
    })

    await it('makes the layer of the crowns with it, all in one step', async () => {
      const map = await open('ground')
      map.press(1, 1)
      map.move(3, 1)
      map.lift(3, 1)
      expect(map.where(CROWN)).toStrictEqual(['overlay 1,1', 'overlay 2,1', 'overlay 3,1'])
      expect(map.where(TRUNK).length).toBe(3)
      map.history.undo()
      expect([map.where(TRUNK).length, map.mapData.layers.length]).toStrictEqual([0, 1])
      map.history.redo()
      expect([map.where(CROWN).length, map.where(TRUNK).length]).toStrictEqual([3, 3])
    })

    await it('leaves nothing behind when a second finger makes it a pinch', async () => {
      for (const planes of [['ground', 'overlay'], ['ground']] as LayerPlane[][]) {
        const map = await open(...planes)
        map.press(1, 1)
        map.move(3, 1)
        map.lift(3, 1, true)
        expect(map.where(TRUNK)).toStrictEqual([])
        expect([map.mapData.layers.length, map.history.canUndo()]).toStrictEqual([planes.length, false])
      }
    })
  })
}
