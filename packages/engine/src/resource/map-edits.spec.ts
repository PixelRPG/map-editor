/**
 * Every kind of edit, followed from the command to the text of the map
 * file, on a map whose data belongs to somebody else (the host's project).
 *
 * The engine once edited its own copy of the map while the host saved
 * another, so everything painted or placed was gone after a restart. What
 * is pinned here: the command changes the HOST's object, the saved text
 * holds it, undo takes it out again and a peer's command lands the same way.
 */

import { describe, expect, it, on } from '@gjsify/unit'
import { EventEmitter, type Scene } from 'excalibur'

import { BUILT_IN_COMMANDS } from '../commands/registry.ts'
import { CommandHistory } from '../engine/command-history.ts'
import { MapFormat } from '../format/MapFormat.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { zoneAt } from '../services/zone-cells.ts'
import type { LayerData, MapData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { MapResource } from './MapResource.ts'
import type { SpriteSetResource } from './SpriteSetResource.ts'

const tile = (x: number, y: number, spriteId: number) => ({ x, y, spriteSetId: 'tiles', spriteId })
const ref = (spriteId: number) => ({ spriteSetId: 'tiles', spriteId })
const SIGN = { id: 'sign', layerId: 'ground', tileX: 1, tileY: 1, defId: 'sign' }

function makeMapData(): MapData {
  return {
    id: 'field',
    name: 'Field',
    version: '1.0.0',
    columns: 4,
    rows: 4,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [{ id: 'tiles', path: '../tiles.json', type: 'spriteset', firstGid: 1 }],
    objectPlacements: [SIGN],
    layers: [
      {
        id: 'ground',
        name: 'Ground',
        visible: true,
        locked: false,
        plane: 'ground',
        sprites: [{ ...tile(0, 0, 1), solid: true, properties: { sound: 'grass' } }, tile(1, 0, 2)],
      },
      { id: 'empty', name: 'Empty', visible: true, plane: 'ground' },
    ],
    zones: [
      { id: 'pond', name: 'Pond', cells: [[0, 0, 1]] },
      { id: 'wood', name: 'Wood', cells: [[1, 0, 3]] },
    ],
  } as MapData
}

/** The map open in a scene, with the four ways a command can reach it. */
async function openMap() {
  const mapData = makeMapData()
  const spriteSet = {
    data: { id: 'tiles', sprites: Array.from({ length: 10 }, (_, id) => ({ id })) },
    sprites: Array.from({ length: 10 }, () => ({ clone: () => ({}) })),
    animations: {},
  } as unknown as SpriteSetResource
  const mapResource = new MapResource('maps/field.json', {
    headless: true,
    mapData,
    preloadedSpriteSets: new Map([['tiles', spriteSet]]),
  })
  await mapResource.load()
  const events = new EventEmitter<EngineEventMap>()
  const scene = new MapScene(mapResource, events)
  let reported = 0
  for (const event of [
    EngineEvent.COMMAND_EXECUTED,
    EngineEvent.COMMAND_REVERTED,
    EngineEvent.REMOTE_COMMAND_APPLIED,
  ] as const) {
    events.on(event, () => void reported++)
  }
  /** What a save would write, read back the way the next start reads it. */
  const saved = (): MapData => {
    mapResource.syncShadowToMapData()
    return MapFormat.deserialize(MapFormat.serialize(mapData))
  }
  return {
    mapData,
    mapResource,
    scene,
    saved,
    reported: () => reported,
    history: new CommandHistory(() => scene, events),
  }
}

const layer = (map: MapData, id: string) => map.layers.find((l) => l.id === id)
const spriteAt = (map: MapData, x: number, y: number, id = 'ground') =>
  layer(map, id)?.sprites?.find((s) => s.x === x && s.y === y)?.spriteId

const NEW_LAYER: LayerData = { id: 'new', name: 'New', visible: true, plane: 'hero', sprites: [tile(2, 2, 5)] }
const FIRST_TILE = { ...ref(1), solid: true, properties: { sound: 'grass' } }

/** One example per registered command, and what the saved file must then hold. */
const EDITS: Record<string, { payload: unknown; holds: (map: MapData) => boolean }> = {
  'tile.paint': {
    payload: { layerId: 'ground', tileX: 3, tileY: 3, spriteId: 7, previousSprites: [] },
    holds: (map) => spriteAt(map, 3, 3) === 6,
  },
  'tile.erase': {
    payload: { layerId: 'ground', tileX: 0, tileY: 0, previousSprites: [FIRST_TILE] },
    holds: (map) => spriteAt(map, 0, 0) === undefined,
  },
  'tile.fill': {
    payload: { layerId: 'empty', spriteId: 4, cells: [{ tileX: 2, tileY: 1, previousSprites: [] }] },
    holds: (map) => spriteAt(map, 2, 1, 'empty') === 3,
  },
  'tile.cells': {
    payload: { layerId: 'ground', cells: [{ tileX: 0, tileY: 0, sprites: [ref(8)], previousSprites: [FIRST_TILE] }] },
    holds: (map) => spriteAt(map, 0, 0) === 8,
  },
  'object.place': {
    payload: { placement: { ...SIGN, id: 'second', tileX: 2 } },
    holds: (map) => map.objectPlacements?.length === 2,
  },
  'object.remove': { payload: { placement: SIGN }, holds: (map) => map.objectPlacements?.length === 0 },
  'layer.set-visibility': {
    payload: { layerId: 'ground', visible: false, previousVisible: true },
    holds: (map) => layer(map, 'ground')?.visible === false,
  },
  'layer.set-locked': {
    payload: { layerId: 'ground', locked: true, previousLocked: false },
    holds: (map) => layer(map, 'ground')?.locked === true,
  },
  'layer.add': {
    payload: { layer: { id: 'new', name: 'New', visible: true } },
    holds: (map) => layer(map, 'new')?.name === 'New',
  },
  'layer.rename': {
    payload: { layerId: 'ground', name: 'Meadow', previousName: 'Ground' },
    holds: (map) => layer(map, 'ground')?.name === 'Meadow',
  },
  'layer.reorder': {
    payload: { layerId: 'ground', index: 1, previousIndex: 0 },
    holds: (map) => map.layers[1].id === 'ground',
  },
  'layer.set-plane': {
    payload: { layerId: 'ground', plane: 'hero', previousPlane: 'ground', index: 0, previousIndex: 0 },
    holds: (map) => layer(map, 'ground')?.plane === 'hero' && spriteAt(map, 1, 0) === 2,
  },
  'layer.duplicate': {
    payload: { layer: NEW_LAYER, index: 1, placements: [{ ...SIGN, id: 'copy', layerId: 'new' }] },
    holds: (map) => spriteAt(map, 2, 2, 'new') === 5 && map.objectPlacements?.length === 2,
  },
  'layer.remove': {
    payload: { layer: makeMapData().layers[0], index: 0, placements: [SIGN] },
    holds: (map) => layer(map, 'ground') === undefined && map.objectPlacements?.length === 0,
  },
  'zone.paint': {
    payload: { zoneId: 'pond', cells: [[1, 0, 0]], previous: [{ zoneId: 'wood', cells: [[1, 0, 0]] }] },
    holds: (map) => zoneAt(map, 0, 1)?.id === 'pond',
  },
  'zone.edit': {
    payload: {
      zoneId: 'pond',
      before: { name: 'Pond' },
      after: null,
      removed: { index: 0, cells: [[0, 0, 1]] },
    },
    holds: (map) => map.zones?.length === 1,
  },
  'map.floor': {
    payload: { before: null, after: { layerId: 'ground', ...ref(3) } },
    holds: (map) => map.floor?.spriteId === 3,
  },
  'map.resize': {
    payload: {
      before: { columns: 4, rows: 4 },
      after: { columns: 5, rows: 3, origin: { x: 1, y: -1 } },
      fill: { layerId: 'ground', sprite: ref(3) },
      gone: {
        tiles: [{ layerId: 'ground', stacks: [[FIRST_TILE]], runs: [[0, 0, 0, 0]] }],
        things: [],
        zones: [
          { zoneId: 'pond', cells: [[0, 0, 0]] },
          { zoneId: 'wood', cells: [[1, 0, 0]] },
        ],
      },
    },
    holds: (map) => map.columns === 5 && map.origin?.y === -1 && spriteAt(map, 5, -1) === 3 && !spriteAt(map, 0, 0),
  },
}

export default async () => {
  await describe('every edit reaches the map file', async () => {
    await it('has an example for each registered command', async () => {
      expect(Object.keys(EDITS).sort()).toStrictEqual(Object.keys(BUILT_IN_COMMANDS).sort())
    })

    for (const [kind, { payload, holds }] of Object.entries(EDITS)) {
      const command = () => BUILT_IN_COMMANDS[kind](structuredClone(payload))

      await it(`${kind}: done, undone and redone`, async () => {
        const map = await openMap()
        const before = map.saved()
        expect(holds(before)).toBe(false)
        map.history.execute(command())
        expect(holds(map.saved())).toBe(true)
        map.history.undo()
        expect(JSON.stringify(content(map.saved()))).toBe(JSON.stringify(content(before)))
        map.history.redo()
        expect(holds(map.saved())).toBe(true)
        // Each of the three told the host there is something to save.
        expect(map.reported()).toBe(3)
      })

      await it(`${kind}: done and undone by a peer`, async () => {
        const map = await openMap()
        map.history.applyRemote({ command: command(), direction: 'apply' })
        expect(holds(map.saved())).toBe(true)
        map.history.applyRemote({ command: command(), direction: 'revert' })
        expect(holds(map.saved())).toBe(false)
        expect(map.reported()).toBe(2)
      })
    }
  })

  await describe('what a friend with a newer app does while the map is open', async () => {
    const SKY = { id: 'sky', name: 'Sky', visible: true, plane: 'sky', sprites: [tile(2, 2, 5)] }
    const inline = { id: 'jukebox', name: 'Jukebox', components: [{ type: 'jukebox', volume: 1 }] }
    const JUKEBOX = { id: 'jukebox', layerId: 'sky', tileX: 2, tileY: 2, inline }

    // The thing gets a mark to be seen by, and that is drawn with a canvas.
    await on('Gjs', async () => {
      await it('stays whole in the file, beside the work done here', async () => {
        const map = await openMap()
        const fromFriend = (kind: string, payload: unknown, direction: 'apply' | 'revert' = 'apply') =>
          map.history.applyRemote({ command: BUILT_IN_COMMANDS[kind](structuredClone(payload)), direction })
        fromFriend('layer.add', { layer: SKY })
        fromFriend('object.place', { placement: JUKEBOX })
        map.history.execute(BUILT_IN_COMMANDS['tile.paint'](EDITS['tile.paint'].payload))
        map.mapResource.syncShadowToMapData()
        const written = JSON.parse(MapFormat.serialize(map.mapData))
        expect(written.layers[2]).toStrictEqual(SKY)
        expect(written.objectPlacements[1]).toStrictEqual(JUKEBOX)
        expect(spriteAt(written, 3, 3)).toBe(6)
        const again = MapFormat.open(JSON.stringify(written))
        expect(again.layers.map(({ id }) => id)).toStrictEqual(['ground', 'empty'])
        expect(JSON.parse(MapFormat.serialize(again))).toStrictEqual(written)
        fromFriend('object.place', { placement: JUKEBOX }, 'revert')
        expect(map.mapData.objectPlacements?.map(({ id }) => id)).toStrictEqual(['sign'])
      })
    })
  })

  await describe('what a map opened without', async () => {
    await it('is still in its file after every edit, and after its undo', async () => {
      const pond = { id: 'round', name: 'Round', shape: 'circle' }
      for (const [kind, { payload }] of Object.entries(EDITS)) {
        const map = await openMap()
        map.mapData.unread = [
          { list: 'layers', index: 0, entry: { id: 'sky', name: 'Sky', plane: 'sky' } },
          { list: 'zones', index: 1, entry: pond },
        ]
        const holds = () => {
          const { layers, zones } = JSON.parse(MapFormat.serialize(map.mapData))
          return layers[0].id === 'sky' && zones.some((zone: object) => JSON.stringify(zone) === JSON.stringify(pond))
        }
        map.history.execute(BUILT_IN_COMMANDS[kind](structuredClone(payload)))
        const done = holds()
        map.history.undo()
        expect([kind, done, holds()]).toStrictEqual([kind, true, true])
      }
    })
  })

  await describe('a map the host already holds', async () => {
    await it('keeps on a tile what only a newer app understands', async () => {
      const map = await openMap()
      const painted = { ...ref(4), turned: 90 }
      const cells = [{ tileX: 3, tileY: 3, sprites: [painted], previousSprites: [] }]
      map.history.execute(BUILT_IN_COMMANDS['tile.cells']({ layerId: 'ground', cells }))
      expect(layer(map.saved(), 'ground')?.sprites?.at(-1)).toStrictEqual({ x: 3, y: 3, ...painted } as never)
    })

    await it('is edited itself, not a copy', async () => {
      const map = await openMap()
      expect(map.mapResource.mapData).toBe(map.mapData)
    })

    await it('comes out of a save as it went in when nobody edited it', async () => {
      const map = await openMap()
      expect(map.saved()).toStrictEqual(JSON.parse(JSON.stringify(makeMapData())))
    })

    await it('keeps an edit when the scene is entered again', async () => {
      const map = await openMap()
      map.history.execute(BUILT_IN_COMMANDS['tile.erase'](EDITS['tile.erase'].payload))
      map.mapResource.addToScene({ add: () => {} } as unknown as Scene)
      expect(spriteAt(map.saved(), 0, 0)).toBe(undefined)
      const drawn = (x: number) => map.mapResource.getTileMapForPlane('ground')?.getTile(x, 0)?.getGraphics().length
      expect(drawn(0)).toBe(0)
      expect(drawn(1)).toBe(1)
    })

    await it('leaves the undo step of a layer alone when the new layer is painted on', async () => {
      const map = await openMap()
      const add = BUILT_IN_COMMANDS['layer.add']({ layer: { id: 'new', name: 'New', visible: true } })
      map.history.execute(add)
      map.history.execute(
        BUILT_IN_COMMANDS['tile.paint']({ layerId: 'new', tileX: 0, tileY: 0, spriteId: 3, previousSprites: [] }),
      )
      map.saved()
      expect(add.payload).toStrictEqual({ layer: { id: 'new', name: 'New', visible: true } })
    })
  })
}

/** What a map says, whatever the order of its keys; no tiles and an empty tile list are the same. */
function content(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(content)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, inner]) => key !== 'sprites' || inner.length > 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, inner]) => [key, content(inner)]),
  )
}
