import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, MapData, ObjectPlacement } from '@pixelrpg/engine'

import {
  draftMapData,
  floorCandidates,
  floorName,
  duplicateMapData,
  duplicateMapName,
  freeAtlasSlot,
  MAP_SIZE_PRESETS,
  mapReferenceFor,
  mapsLeadingTo,
  nextMapName,
  uniqueMapId,
} from './project-store-maps.ts'

const map = (overrides: Partial<MapData> = {}): MapData =>
  ({
    id: 'map-1',
    name: 'Map 1',
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: 20,
    rows: 14,
    spriteSets: [],
    layers: [{ id: 'layer_0', name: 'Background', visible: true, sprites: [] }],
    ...overrides,
  }) as MapData

/** A door placement whose definition is inline on the placement. */
const door = (targetMapId: string, tileX = 1, tileY = 1) => ({
  id: `door-${targetMapId}-${tileX}-${tileY}`,
  layerId: 'ground',
  tileX,
  tileY,
  inline: {
    id: `door-${targetMapId}`,
    name: 'Door',
    components: [{ type: 'teleport', targetMapId, targetTileX: 0, targetTileY: 0 }],
  },
})

export default async () => {
  await describe('nextMapName', async () => {
    await it('counts one past the existing maps', async () => {
      expect(nextMapName(['Map 1'])).toBe('Map 2')
      expect(nextMapName(['Forest', 'Cave', 'Town'])).toBe('Map 4')
      expect(nextMapName([])).toBe('Map 1')
    })

    await it('steps over a hand-renamed map that already holds the label', async () => {
      // Two maps, one of them called "Map 3" — the suggestion must not
      // duplicate a name the user can see in the world view.
      expect(nextMapName(['Map 3', 'Cave'])).toBe('Map 4')
      expect(nextMapName(['Map 3', 'Map 4'])).toBe('Map 5')
    })

    await it('substitutes into the translated template', async () => {
      expect(nextMapName(['Karte 1'], 'Karte %d')).toBe('Karte 2')
    })
  })

  await describe('duplicateMapName', async () => {
    await it('prefixes the source name', async () => {
      expect(duplicateMapName('Forest', ['Forest'])).toBe('Copy of Forest')
    })

    await it('numbers repeated duplicates', async () => {
      expect(duplicateMapName('Forest', ['Forest', 'Copy of Forest'])).toBe('Copy of Forest 2')
      expect(duplicateMapName('Forest', ['Forest', 'Copy of Forest', 'Copy of Forest 2'])).toBe('Copy of Forest 3')
    })

    await it('takes the name as it is, whatever is in it', async () => {
      expect(duplicateMapName('A$&B', [])).toBe('Copy of A$&B')
    })
  })

  await describe('freeAtlasSlot', async () => {
    await it('returns the grid origin for an empty atlas', async () => {
      expect(freeAtlasSlot([])).toStrictEqual({ x: 20, y: 20 })
    })

    await it('walks the auto-layout grid past every occupied cell', async () => {
      expect(freeAtlasSlot([{ x: 20, y: 20 }])).toStrictEqual({ x: 380, y: 20 })
      expect(
        freeAtlasSlot([
          { x: 20, y: 20 },
          { x: 380, y: 20 },
          { x: 740, y: 20 },
        ]),
      ).toStrictEqual({ x: 20, y: 260 })
    })

    await it('treats a slightly dragged card as still holding its cell', async () => {
      // Within half a step — the new card would overlap it, so skip on.
      expect(freeAtlasSlot([{ x: 60, y: 44 }])).toStrictEqual({ x: 380, y: 20 })
    })

    await it('reuses a cell a dragged-away card left empty', async () => {
      expect(freeAtlasSlot([{ x: 2000, y: 2000 }])).toStrictEqual({ x: 20, y: 20 })
    })
  })

  await describe('uniqueMapId', async () => {
    await it('slugs the name and avoids taken ids', async () => {
      expect(uniqueMapId('Dark Cave', new Set())).toBe('dark-cave')
      expect(uniqueMapId('Dark Cave', new Set(['dark-cave']))).toBe('dark-cave-2')
    })

    await it('falls back to `map` when the name slugs to nothing', async () => {
      expect(uniqueMapId('…', new Set())).toBe('map')
    })
  })

  await describe('draftMapData', async () => {
    await it('builds a blank one-layer map at the requested size and slot', async () => {
      const data = draftMapData('cave', 'Cave', MAP_SIZE_PRESETS.medium, { x: 380, y: 20 })
      expect(data.id).toBe('cave')
      expect(data.name).toBe('Cave')
      expect(data.version).toBe('1.0.0')
      expect(data.tileWidth).toBe(16)
      expect(data.tileHeight).toBe(16)
      expect(data.columns).toBe(40)
      expect(data.rows).toBe(30)
      expect(data.spriteSets).toStrictEqual([])
      expect(data.layers).toHaveLength(1)
      expect(data.layers[0].id).toBe('layer_0')
      expect(data.layers[0].sprites).toStrictEqual([])
      expect(data.editorData?.atlasX).toBe(380)
      expect(data.editorData?.atlasY).toBe(20)
    })

    await it('floors the whole layer and references the chosen set, so peers get both with the map', async () => {
      const data = draftMapData('m', 'M', { columns: 3, rows: 2 }, { x: 0, y: 0 }, 'Ground', {
        spriteSetId: 'roguelike',
        floorSpriteId: 5,
      })
      expect(data.spriteSets).toStrictEqual([
        { id: 'roguelike', path: '../spritesets/roguelike.json', type: 'spriteset', firstGid: 1 },
      ])
      expect(data.layers[0].sprites).toHaveLength(6)
      expect(data.layers[0].sprites?.[5]).toStrictEqual({ x: 2, y: 1, spriteId: 5, spriteSetId: 'roguelike' })
      // What the eraser gives back.
      expect(data.floor).toStrictEqual({ layerId: 'layer_0', spriteSetId: 'roguelike', spriteId: 5 })
    })

    await it('keeps the ground empty when no floor tile is chosen', async () => {
      const data = draftMapData('m', 'M', { columns: 3, rows: 2 }, { x: 0, y: 0 }, 'Ground', {
        spriteSetId: 'roguelike',
      })
      expect(data.spriteSets).toHaveLength(1)
      expect(data.layers[0].sprites).toStrictEqual([])
      expect(data.floor).toBeUndefined()
    })

    await it('clamps a custom size to a positive whole number of tiles', async () => {
      const data = draftMapData('tiny', 'Tiny', { columns: 0, rows: 7.9 }, { x: 20, y: 20 })
      expect(data.columns).toBe(1)
      expect(data.rows).toBe(7)
    })
  })

  await describe('floorCandidates', async () => {
    const sprites = [0, 1, 2, 3].map((id) => ({ id, col: id, row: 0 }))
    await it('lists the declared floor first, then the inner tile of each terrain, without repeats', async () => {
      const ids = floorCandidates({
        sprites,
        floorSpriteId: 2,
        terrains: [
          { id: 't', name: 'T', tiles: { '0': 1, '255': 3 } },
          { id: 'u', name: 'U', tiles: { '0': 2 } },
        ],
      } as never)
      expect(ids).toStrictEqual([2, 3])
    })

    await it('are called by their own name, else like their brush', async () => {
      const data = {
        sprites: [sprites[0], { ...sprites[1], name: 'Dirt' }, sprites[2]],
        terrains: [
          { id: 'path', name: 'Path', tiles: { '255': 1 } },
          { id: 'leaves', name: 'Leaves', tiles: { '255': 0 } },
        ],
      } as never
      expect([0, 1, 2].map((id) => floorName(data, id))).toStrictEqual(['Leaves', 'Dirt', null])
    })

    await it('falls back to the first tiles for a bare sheet', async () => {
      expect(floorCandidates({ sprites } as never)).toStrictEqual([0, 1, 2, 3])
    })

    await it('begins with the last one of what somebody drew', async () => {
      const many = Array.from({ length: 12 }, (_one, id) => ({ id, col: id % 8, row: Math.floor(id / 8) }))
      expect(floorCandidates({ sprites: many } as never, true)).toStrictEqual([11, 10, 9, 8, 7, 6, 5, 4])
      expect(floorCandidates({ sprites: many, floorSpriteId: 2 } as never, true)).toStrictEqual([2])
    })
  })

  await describe('duplicateMapData', async () => {
    await it('renames, re-slots and detaches the copy from its source', async () => {
      const source = map({
        id: 'forest',
        name: 'Forest',
        objectPlacements: [door('cave')],
      })
      const copy = duplicateMapData(source, 'forest-2', 'Copy of Forest', { x: 380, y: 20 })
      expect(copy.id).toBe('forest-2')
      expect(copy.name).toBe('Copy of Forest')
      expect(copy.editorData?.atlasX).toBe(380)
      expect(copy.columns).toBe(source.columns)
      // Editing the copy must not reach back into the original — an
      // aliased layer array would apply every later edit to both maps.
      copy.layers[0].name = 'Changed'
      copy.objectPlacements?.push(door('town'))
      expect(source.layers[0].name).toBe('Background')
      expect(source.objectPlacements).toHaveLength(1)
    })
  })

  await describe('mapReferenceFor', async () => {
    await it('builds the project reference', async () => {
      expect(mapReferenceFor('cave', 'Cave', './maps/cave.json')).toStrictEqual({
        id: 'cave',
        name: 'Cave',
        path: './maps/cave.json',
        type: 'map',
      })
    })
  })

  await describe('mapsLeadingTo', async () => {
    const placements = (...all: ObjectPlacement[]) => ({ objectPlacements: all })

    await it('names every other map with a door there', async () => {
      const maps = [
        map({ id: 'forest', name: 'Forest', ...placements(door('cave', 1, 1), door('cave', 2, 2)) }),
        map({ id: 'town', name: ' ', ...placements(door('cave', 3, 3)) }),
        map({ id: 'cave', name: 'Cave', ...placements(door('cave', 4, 4)) }),
      ]
      expect(mapsLeadingTo('cave', maps, [])).toStrictEqual(['Forest', 'town'])
      expect(mapsLeadingTo('forest', maps, [])).toStrictEqual([])
    })

    await it('knows a door from the library, and a person who sends the player there', async () => {
      const guard = {
        id: 'guard',
        name: 'Guard',
        components: [{ type: 'actions', actions: [{ id: 'a', type: 'transfer', targetMapId: 'cave' }] }],
      } as EntityDefinition
      const maps = [
        map({ name: 'Forest', ...placements({ id: 'p1', layerId: 'ground', tileX: 4, tileY: 4, defId: 'guard' }) }),
      ]
      expect(mapsLeadingTo('cave', maps, [guard])).toStrictEqual(['Forest'])
    })
  })
}
