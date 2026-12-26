import { describe, expect, it } from '@gjsify/unit'
import { MapEditorComponent } from '../components/map-editor.component.ts'
import { buildAgentMapData } from '../services/agent-map-data.ts'
import { blockedTiles } from '../services/blocked-tiles.ts'
import { setSpritesAt } from '../services/map-editor-shadow.service.ts'
import type { LayerPlane, MapData, SpriteSetData } from '../types/data/index.ts'
import { MapResource } from './MapResource.ts'
import type { SpriteSetResource } from './SpriteSetResource.ts'

const FREE = 1
const WATER = 2
const PLANKS = 3
const POST = 4
const X = 1

const SHEET = {
  id: 's',
  sprites: [
    { id: FREE, solid: false },
    { id: WATER, solid: true, tileProperties: { surface: 'water', swimmable: true } },
    { id: PLANKS, solid: false, tileProperties: { surface: 'wood', carries: true } },
    { id: POST, solid: true },
  ],
} as unknown as SpriteSetData

type Row = readonly [plane: LayerPlane, ...sprites: number[]]

/** One cell with these pictures, the first layer the lowest of the list. */
function cell(...rows: readonly Row[]): MapResource {
  const map = new MapResource('maps/river.json', { headless: true })
  const internals = map as unknown as { _mapData: MapData; spriteSetResources: Map<string, SpriteSetResource> }
  internals.spriteSetResources = new Map([
    ['s', { data: SHEET, sprites: {}, animations: {} } as unknown as SpriteSetResource],
  ])
  internals._mapData = {
    id: 'river',
    name: 'river',
    columns: 3,
    rows: 1,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [],
    layers: rows.map(([plane, ...ids], index) => ({
      id: `l${index}`,
      name: `l${index}`,
      visible: true,
      plane,
      sprites: ids.map((spriteId) => ({ x: X, y: 0, spriteSetId: 's', spriteId })),
    })),
  } as unknown as MapData
  return map
}

const isWall = (map: MapResource) => [...map.tileMaps()].some((plane) => plane.getTile(X, 0)?.isSolid)

export default async () => {
  await describe('a bridge', async () => {
    const cases: readonly (readonly [name: string, wall: boolean, rows: readonly Row[]])[] = [
      [
        'carries over the water of a layer below',
        false,
        [
          ['ground', WATER],
          ['ground', PLANKS],
        ],
      ],
      ['carries over the water of the same layer', false, [['ground', WATER, PLANKS]]],
      [
        'carries over the ground from beside the hero',
        false,
        [
          ['ground', WATER],
          ['hero', PLANKS],
        ],
      ],
      [
        'carries wherever its layer is in the list',
        false,
        [
          ['hero', PLANKS],
          ['ground', WATER],
        ],
      ],
      [
        'does not carry over what is painted on it',
        true,
        [
          ['ground', WATER],
          ['ground', PLANKS],
          ['hero', POST],
        ],
      ],
      [
        'does not carry when it lies below the water',
        true,
        [
          ['ground', PLANKS],
          ['ground', WATER],
        ],
      ],
      [
        'does not carry when one walks under it',
        true,
        [
          ['ground', WATER],
          ['overlay', PLANKS],
        ],
      ],
      [
        'is needed: a picture that is only free opens nothing',
        true,
        [
          ['ground', WATER],
          ['ground', FREE],
        ],
      ],
    ]
    for (const [name, wall, rows] of cases) {
      await it(name, async () => {
        const map = cell(...rows)
        const tiles = [{ tileX: X, tileY: 0 }]
        expect(blockedTiles(map, tiles).size > 0).toBe(wall)
        expect(buildAgentMapData(map.mapData, new Map([['s', SHEET]])).walkability[0][X]).toBe(wall ? '#' : '.')
        map.ensureTileMaps()
        expect(isWall(map)).toBe(wall)
        // What the painting of a tile works out anew has to be what loading said.
        map.refreshAllTileSolids()
        expect(isWall(map)).toBe(wall)
        expect(blockedTiles(map, tiles).size > 0).toBe(wall)
      })
    }

    await it('opens the water when it is painted and closes it when it is taken away', async () => {
      const map = cell(['ground', WATER], ['hero'])
      map.ensureTileMaps()
      const hero = map.getTileMapForPlane('hero')
      const editor = hero?.get(MapEditorComponent)
      const tile = hero?.getTile(X, 0)
      if (!hero || !editor || !tile) throw new Error('no plane for the hero')
      const paint = (...ids: number[]) => {
        setSpritesAt(
          editor,
          X,
          0,
          'l1',
          ids.map((spriteId) => ({ spriteSetId: 's', spriteId })),
        )
        map.refreshTileSolidFromEditor(hero, tile)
        return isWall(map)
      }
      expect([isWall(map), paint(PLANKS), paint()]).toStrictEqual([true, false, true])
    })

    for (const plane of ['ground', 'hero'] as const) {
      await it(`opens the water of an open map when its picture becomes one: ${plane}`, async () => {
        const planks = SHEET.sprites.find(({ id }) => id === PLANKS)
        if (!planks) throw new Error('no planks')
        const { tileProperties } = planks
        try {
          planks.tileProperties = undefined
          const map = cell(['ground', WATER], [plane, PLANKS])
          map.ensureTileMaps()
          const says = (properties: typeof tileProperties) => {
            planks.tileProperties = properties
            map.refreshTileSolidsForSpriteSet('s')
            return isWall(map)
          }
          expect([isWall(map), says({ carries: true }), says(undefined)]).toStrictEqual([true, false, true])
        } finally {
          planks.tileProperties = tileProperties
        }
      })
    }

    await it('follows the order of the layers', async () => {
      const map = cell(['ground', WATER], ['ground', PLANKS])
      map.ensureTileMaps()
      map.mapData.layers.reverse()
      map.refreshBridges()
      expect(isWall(map)).toBe(true)
    })

    await it('is no place only a swimmer reaches', async () => {
      const map = cell(['ground', WATER], ['ground', PLANKS])
      map.ensureTileMaps()
      map.setSwimming(true)
      const tile = map.getTileMapForPlane('ground')?.getTile(X, 0)
      expect(tile && map.needsSwimming(tile)).toBe(false)
    })
  })
}
