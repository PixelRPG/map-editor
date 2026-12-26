/** What is drawn where a gate stands during a run. */

import { describe, expect, it } from '@gjsify/unit'
import { Scene } from 'excalibur'

import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { cellsWithTreeInGate, withoutTreesInGates } from './gate-picture.ts'

const SET = 'tiles'
/** A sheet of two columns: a tree of 1 × 2 in the first, the other tiles by themselves. */
const CROWN = 0
const TRUNK = 2
const GRASS = 1
const HOUSE = 3

/** A tree with its trunk at (1, 2), grass everywhere below it, and the wall of a house at (2, 2). */
function makeMap(): MapResource {
  const sheet = {
    data: {
      id: SET,
      columns: 2,
      rows: 2,
      pieces: [{ col: 0, row: 0, columns: 1, rows: 2, above: 1 }],
      sprites: [CROWN, GRASS, TRUNK, HOUSE].map((id) => ({ id, solid: id === TRUNK || id === HOUSE })),
    },
    sprites: {},
    animations: {},
    hasHoles: (id: number) => id === CROWN || id === TRUNK,
  } as unknown as SpriteSetResource
  const map = new MapResource('maps/wood.json', { headless: true })
  const at = (x: number, y: number, spriteId: number) => ({ x, y, spriteSetId: SET, spriteId })
  Object.assign(map, {
    spriteSetResources: new Map([[SET, sheet]]),
    _mapData: {
      id: 'wood',
      name: 'wood',
      columns: 4,
      rows: 4,
      tileWidth: 16,
      tileHeight: 16,
      spriteSets: [{ id: SET, path: 'tiles.json' }],
      objectPlacements: [],
      layers: [
        { id: 'ground', name: 'Ground', visible: true, sprites: [at(1, 2, GRASS), at(1, 2, TRUNK), at(2, 2, HOUSE)] },
        { id: 'above', name: 'Above', visible: true, plane: 'overlay', sprites: [at(1, 1, CROWN)] },
      ],
    },
  })
  map.addToScene(new Scene())
  return map
}

const ref = (spriteId: number, layerId = 'ground') => ({ spriteSetId: SET, spriteId, layerId })
const shown = (map: MapResource, x: number, y: number, ...ids: number[]) =>
  withoutTreesInGates(
    ids.map((id) => ref(id)),
    map,
    { x, y },
  ).map(({ spriteId }) => spriteId)

export default async () => {
  await describe('what is drawn where a gate stands', async () => {
    await it('draws every tree while there is no gate', async () => {
      const map = makeMap()
      expect(shown(map, 1, 2, GRASS, TRUNK)).toStrictEqual([GRASS, TRUNK])
      expect(shown(map, 1, 1, CROWN)).toStrictEqual([CROWN])
    })

    await it('leaves out a tree in the gate with its crown, shut or open', async () => {
      const map = makeMap()
      for (const isOpen of [false, true]) {
        map.setGate(1, 2, isOpen)
        expect(shown(map, 1, 2, GRASS, TRUNK)).toStrictEqual([GRASS])
        expect(shown(map, 1, 1, CROWN)).toStrictEqual([])
      }
      map.setGate(1, 2, null)
      expect(shown(map, 1, 1, CROWN)).toStrictEqual([CROWN])
    })

    await it('changes the picture only where a tree is', async () => {
      const map = makeMap()
      expect(cellsWithTreeInGate(map, 1, 2)).toStrictEqual([
        { tileX: 1, tileY: 2 },
        { tileX: 1, tileY: 1 },
      ])
      // The tip of the tree below.
      expect(cellsWithTreeInGate(map, 1, 1)).toStrictEqual([{ tileX: 1, tileY: 1 }])
      // The wall of the house, and nothing at all.
      expect(cellsWithTreeInGate(map, 2, 2)).toStrictEqual([])
      expect(cellsWithTreeInGate(map, 3, 3)).toStrictEqual([])
    })

    await it('keeps the wall of the house around a door', async () => {
      const map = makeMap()
      map.setGate(2, 2, true)
      expect(shown(map, 2, 2, HOUSE)).toStrictEqual([HOUSE])
    })

    await it('leaves out the tip of the tree below that reaches over the gate, and keeps that tree', async () => {
      const map = makeMap()
      map.setGate(1, 1, true)
      expect(shown(map, 1, 1, CROWN)).toStrictEqual([])
      expect(shown(map, 1, 2, GRASS, TRUNK)).toStrictEqual([GRASS, TRUNK])
    })
  })
}
