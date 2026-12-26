/** A tree one walks behind: how its two halves are laid, what stops the hero, and what the eraser takes. */

import { describe, expect, it } from '@gjsify/unit'
import { type Entity, EventEmitter } from 'excalibur'

// First, so that the commands are there before the scene that needs them.
import '../commands/index.ts'
import type { PaintCellsCommand } from '../commands/index.ts'
import { ActiveLayerComponent, ActiveTileComponent, type MapEditorComponent } from '../components/index.ts'
import { CommandHistory } from '../engine/command-history.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { makeTileStamp, type TileStamp } from '../resource/tile-stamp.ts'
import { MapScene } from '../scenes/map.scene.ts'
import type { LayerData, LayerPlane, MapData } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { blockedTiles } from './blocked-tiles.ts'
import { brushStops } from './brush-stops.ts'
import { fillWithPattern, layPiece } from './map-piece.ts'
import { setSpritesAt } from './map-editor-shadow.service.ts'
import { StrokeSession } from './stroke-session.ts'
import { buildTallEraseCommand, tallPiece } from './tall-piece.ts'
import { findTileMapForLayer } from './tile-paint.service.ts'

/** Four tiles a row: grass is 0, and the tree is 5 over 9. Whatever is of the tree is a wall. */
const [GRASS, CROWN, TRUNK] = [0, 5, 9]
const sheet = () =>
  ({
    data: {
      id: 'tiles',
      columns: 4,
      rows: 4,
      pieces: [{ col: 1, row: 1, columns: 1, rows: 2, above: 1 }],
      sprites: Array.from({ length: 16 }, (_, id) => ({ id, ...([CROWN, TRUNK].includes(id) && { solid: true }) })),
    },
    sprites: Array.from({ length: 16 }, () => ({ clone: () => ({}) })),
    animations: {},
    hasHoles: (sprite: number) => sprite !== GRASS,
  }) as unknown as SpriteSetResource

const SIZE = 6
const layer = (id: string, plane: LayerPlane, more: Partial<LayerData> = {}): LayerData => ({
  id,
  name: id,
  visible: true,
  plane,
  sprites: [],
  ...more,
})
const lawn = () =>
  layer('grass', 'ground', {
    sprites: Array.from({ length: SIZE * SIZE }, (_, i) => ({
      x: i % SIZE,
      y: Math.floor(i / SIZE),
      spriteSetId: 'tiles',
      spriteId: GRASS,
    })),
  })

async function open(layers: LayerData[]) {
  const mapData = {
    id: 'field',
    name: 'field',
    version: '1.0.0',
    columns: SIZE,
    rows: SIZE,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [{ id: 'tiles', path: '../tiles.json', type: 'spriteset', firstGid: 1 }],
    objectPlacements: [],
    layers,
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
    mapResource,
    entityLibrary: [],
    world: { entityManager: { entities } },
    add: (entity: Entity) => void entities.push(entity),
  })
  mapResource.addToScene(scene)
  const events = new EventEmitter<EngineEventMap>()
  const history = new CommandHistory(() => scene, events, { currentMapId: () => 'field', closedMap: () => null })
  const execute = (command: Parameters<typeof history.execute>[0], partOf?: typeof command) =>
    history.execute(command, undefined, partOf)
  /** `x,y` of every tile `spriteId`, each with its layer. */
  const where = (...spriteIds: number[]) => {
    mapResource.syncShadowToMapData()
    return mapData.layers.flatMap(({ id, sprites = [] }) =>
      sprites.filter(({ spriteId }) => spriteIds.includes(spriteId)).map(({ x, y }) => `${id} ${x},${y}`),
    )
  }
  const tree = makeTileStamp([CROWN + 1, TRUNK + 1], 1) as TileStamp
  const lay = (x: number, y: number, on = 'grass') => {
    const stamp = tallPiece(mapResource, tree, on)
    return stamp && layPiece({ scene, stamp, origin: { x, y }, bounds: mapData, events }, execute)
  }
  const fill = (x: number, y: number) => {
    const editor = findTileMapForLayer(scene, 'grass')?.editor as MapEditorComponent
    return fillWithPattern(
      { scene, editor, layerId: 'grass', origin: { x, y }, bounds: mapData, stamp: tree, events },
      execute,
    )
  }
  const erase = (x: number, y: number, on = 'grass'): PaintCellsCommand | null => {
    const command = buildTallEraseCommand({ scene, layerId: on, tileX: x, tileY: y })
    if (command) execute(command)
    return command
  }
  return { mapData, mapResource, scene, events, history, tree, where, lay, fill, erase }
}

export default async () => {
  await describe('what the brush does to the hero', async () => {
    await it('says by the rules of a run whether it stops them', async () => {
      const { scene } = await open([lawn(), layer('roof', 'overlay')])
      const says = (tiles: number[], columns = 1, on = 'grass') => {
        const stamp = makeTileStamp(
          tiles.map((id) => id + 1),
          columns,
        ) as TileStamp
        SessionState.set(scene, new ActiveLayerComponent(on))
        SessionState.set(scene, new ActiveTileComponent(stamp))
        return brushStops(scene)
      }
      expect(says([GRASS])).toBe('floor')
      expect(says([TRUNK])).toBe('stops')
      expect(says([CROWN, TRUNK])).toBe('stops')
      expect(says([GRASS, TRUNK], 2)).toBe('some')
      expect(says([CROWN], 1, 'roof')).toBe('above')
      expect(says([TRUNK], 1, 'roof')).toBe('stops')
    })
  })

  await describe('a tree in the hand', async () => {
    await it('has its crown above the hero and its trunk on the chosen layer', async () => {
      const map = await open([lawn(), layer('roof', 'overlay')])
      map.lay(2, 1)
      expect(map.where(CROWN, TRUNK)).toStrictEqual(['grass 2,2', 'roof 2,1'])
      // The lawn goes on under it.
      expect(map.where(GRASS).length).toBe(SIZE * SIZE)
    })

    await it('makes the layer it needs, and one undo takes both back', async () => {
      const map = await open([lawn()])
      map.events.on(EngineEvent.LAYER_WANTED, ({ plane, use }) => use(layer('new', plane, { name: 'Oben' })))
      map.lay(2, 1)
      expect(map.mapData.layers.map(({ name }) => name)).toStrictEqual(['grass', 'Oben'])
      expect(map.where(CROWN, TRUNK)).toStrictEqual(['grass 2,2', 'new 2,1'])
      map.lay(3, 1)
      expect(map.mapData.layers.length).toBe(2)
      map.history.undo()
      map.history.undo()
      expect(map.mapData.layers.map(({ id }) => id)).toStrictEqual(['grass'])
      expect(map.where(CROWN, TRUNK)).toStrictEqual([])
      map.history.redo()
      expect(map.where(CROWN, TRUNK)).toStrictEqual(['grass 2,2', 'new 2,1'])
    })

    await it('needs no layer where only its trunk is on the map', async () => {
      const map = await open([lawn()])
      map.lay(2, -1)
      expect(map.where(CROWN, TRUNK)).toStrictEqual(['grass 2,0'])
      expect(map.mapData.layers.length).toBe(1)
    })

    await it('is just its tiles in part, on a layer above the hero, and on one that is locked', async () => {
      const map = await open([lawn(), layer('roof', 'overlay'), layer('shut', 'hero', { locked: true })])
      const crown = makeTileStamp([CROWN + 1], 1)
      const turned = makeTileStamp([TRUNK + 1, CROWN + 1], 1)
      expect([crown, turned].map((stamp) => tallPiece(map.mapResource, stamp, 'grass'))).toStrictEqual([null, null])
      expect(tallPiece(map.mapResource, map.tree, 'roof')).toBeNull()
      expect(tallPiece(map.mapResource, map.tree, 'shut')).toBeNull()
    })

    await it('stops the hero with its trunk, not with its crown', async () => {
      const map = await open([lawn(), layer('roof', 'overlay')])
      const tiles = [
        { tileX: 2, tileY: 1 },
        { tileX: 2, tileY: 2 },
      ]
      map.lay(2, 1)
      expect([...blockedTiles(map.mapResource, tiles)]).toStrictEqual([['2,2', 'whole']])
      // The same asked of a map nobody has opened.
      map.mapResource.syncShadowToMapData()
      const closed = new MapResource('maps/field.json', { headless: true })
      Object.assign(closed, {
        _mapData: structuredClone(map.mapData),
        spriteSetResources: new Map([['tiles', sheet()]]),
      })
      expect([...blockedTiles(closed, tiles)]).toStrictEqual([['2,2', 'whole']])
    })

    await it('stops the hero with nothing else on a map that was saved and opened again', async () => {
      const at = { x: 2, spriteSetId: 'tiles' }
      const map = await open([
        lawn(),
        layer('trunks', 'hero', { sprites: [{ ...at, y: 2, spriteId: TRUNK }] }),
        layer('roof', 'overlay', {
          sprites: [
            { ...at, y: 1, spriteId: CROWN },
            // Of this one somebody said themselves that it is a wall.
            { ...at, y: 4, spriteId: CROWN, solid: true },
          ],
        }),
      ])
      const walls = [...map.mapResource.tileMaps()].flatMap((plane) => plane.tiles.filter(({ isSolid }) => isSolid))
      expect(walls.map(({ x, y }) => `${x},${y}`)).toStrictEqual(['2,2', '2,4'])
    })

    await it('fills with whole trees only', async () => {
      const map = await open([lawn(), layer('roof', 'overlay')])
      map.fill(0, 1)
      const rows = (found: string[]) => [...new Set(found.map((at) => at.split(',')[1]))]
      expect(rows(map.where(CROWN))).toStrictEqual(['1', '3'])
      expect(rows(map.where(TRUNK))).toStrictEqual(['2', '4'])
      map.history.undo()
      expect(map.where(CROWN, TRUNK)).toStrictEqual([])
    })
  })

  await describe('the eraser at a tree', async () => {
    await it('takes all of it, at the crown and at the trunk, and leaves its neighbour', async () => {
      for (const y of [1, 2]) {
        const map = await open([lawn(), layer('roof', 'overlay')])
        map.lay(2, 1)
        map.lay(3, 1)
        map.erase(2, y)
        expect(map.where(CROWN, TRUNK)).toStrictEqual(['grass 3,2', 'roof 3,1'])
        expect(map.where(GRASS).length).toBe(SIZE * SIZE)
        map.history.undo()
        expect(map.where(CROWN, TRUNK).length).toBe(4)
      }
    })

    await it('takes the crown alone once the trunk was painted over', async () => {
      const map = await open([lawn(), layer('roof', 'overlay')])
      map.lay(2, 1)
      const [trunk] = map.where(TRUNK)
      const editor = findTileMapForLayer(map.scene, 'grass')?.editor as MapEditorComponent
      setSpritesAt(editor, 2, 2, 'grass', [{ spriteSetId: 'tiles', spriteId: GRASS }])
      expect(trunk).toBe('grass 2,2')
      map.erase(2, 1)
      expect(map.where(CROWN)).toStrictEqual([])
    })

    await it('leaves a tree that stands on another layer, one on a locked layer, and a flat one from before', async () => {
      const both = [lawn(), layer('hedge', 'hero'), layer('roof', 'overlay')]
      const map = await open(both)
      map.lay(2, 1, 'hedge')
      expect(map.erase(2, 1, 'grass')).toBeNull()
      expect(map.erase(2, 1, 'hedge') === null).toBe(false)

      const shut = await open([lawn(), layer('roof', 'overlay')])
      shut.lay(2, 1)
      for (const it of shut.mapData.layers) if (it.id === 'roof') it.locked = true
      expect(shut.erase(2, 2)).toBeNull()

      const old = lawn()
      old.sprites?.push(
        { x: 2, y: 1, spriteSetId: 'tiles', spriteId: CROWN },
        { x: 2, y: 2, spriteSetId: 'tiles', spriteId: TRUNK },
      )
      const before = await open([old, layer('roof', 'overlay')])
      expect([before.erase(2, 1), before.erase(2, 2)]).toStrictEqual([null, null])
      // And its crown is the wall it always was.
      expect(blockedTiles(before.mapResource, [{ tileX: 2, tileY: 1 }]).size).toBe(1)
    })

    await it('is one step in a stroke over both halves, and the lawn stays', async () => {
      const map = await open([lawn(), layer('roof', 'overlay')])
      map.lay(2, 1)
      const editor = findTileMapForLayer(map.scene, 'grass')?.editor as MapEditorComponent
      const stroke = new StrokeSession(map.scene, editor, 'grass', { verb: 'erase' })
      const taken = buildTallEraseCommand({ scene: map.scene, layerId: 'grass', tileX: 2, tileY: 1 })
      if (!taken) throw new Error('no tree')
      stroke.claim(2, 1)
      stroke.apply(taken)
      stroke.pass(taken)
      expect(stroke.claim(2, 2)).toBe(false)
      expect(map.where(CROWN, TRUNK)).toStrictEqual([])
      const cells = stroke.toCommand()?.payload.cells ?? []
      expect(cells.map(({ layerId = 'grass', tileX, tileY }) => `${layerId} ${tileX},${tileY}`)).toStrictEqual([
        'roof 2,1',
        'grass 2,2',
      ])
      stroke.revert()
      expect(map.where(CROWN, TRUNK)).toStrictEqual(['grass 2,2', 'roof 2,1'])
    })
  })
}
