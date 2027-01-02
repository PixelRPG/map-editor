import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { countMapsBySheet, isUsed, pictureUse, pictureUsers, sheetUsers, usersOfAll } from './sheet-users.ts'

const visual = (spriteSetId: string) => ({ type: 'visual', spriteSetId, spriteId: 0 })
const map = (id: string, rest: object = {}) =>
  ({ id, name: id, spriteSets: [{ id: 'art' }], layers: [], ...rest }) as unknown as MapData
const painted = { layers: [{ id: 'ground', sprites: [{ x: 0, y: 0, spriteSetId: 'art', spriteId: 1 }] }] }

const project = {
  entityLibrary: [
    { id: 'pip', name: 'Pip', components: [visual('art')] },
    { id: 'chest', name: 'Chest', components: [visual('box')], states: [{ id: 'open', components: [visual('art')] }] },
    { id: 'tom', name: 'Tom', components: [visual('box')] },
  ],
  items: [
    { id: 'key', name: { en: 'Key', de: 'Schlüssel' }, kind: 'key', icon: { spriteSetId: 'art', spriteId: 2 } },
    { id: 'coin', name: 'Coin', kind: 'thing' },
  ],
  routines: [
    {
      id: 'song',
      name: 'The song',
      actions: [{ id: 's', type: 'show-sign', target: 'this', sign: 'own', spriteSetId: 'art' }],
    },
    { id: 'nap', name: 'A nap', actions: [] },
  ],
  languages: { default: 'de', others: ['en'] },
} as unknown as GameProjectData

export default async () => {
  await describe('who draws with a sheet', async () => {
    await it('is said by name: maps, people, things in every state, items and scenes', async () => {
      const maps = [
        map('Garden', painted),
        map('Hall', { objectPlacements: [{ id: 'p', overrides: { components: [visual('art')] } }] }),
        map('Lake', { floor: { layerId: 'ground', spriteSetId: 'art', spriteId: 1 } }),
        map('Cave', { editorData: { lastTile: { spriteSetId: 'art' } } }),
      ]
      expect(sheetUsers('art', project, maps)).toStrictEqual({
        maps: ['Garden', 'Hall', 'Lake'],
        things: ['Pip', 'Chest'],
        items: ['Schlüssel'],
        scenes: ['The song'],
      })
      expect(countMapsBySheet(maps).get('art')).toBe(3)
    })

    await it('is said of single pictures, also of one named by its animation', async () => {
      const some = { spriteSetId: 'art', ids: [1], animations: ['carry-down'] }
      expect(pictureUsers(some, project, [map('Garden', painted)])).toStrictEqual({
        maps: ['Garden'],
        things: [],
        items: [],
        scenes: [],
      })
      const pip = { type: 'visual', spriteSetId: 'art', animationId: 'carry-down' }
      const { things } = pictureUsers(
        some,
        { entityLibrary: [{ id: 'pip', name: 'Pip', components: [pip] }] } as never,
        [],
      )
      expect(things).toStrictEqual(['Pip'])
    })

    await it('reads each map once to count, and lists a sheet nobody draws with too', async () => {
      const sheets = ['art', 'box', 'sky'].map((id) => ({ id }))
      let reads = 0
      const counted = (id: string, spriteSetId: string) => {
        const layers = [{ id: 'ground', sprites: [visual('art'), visual(spriteSetId)] }]
        return Object.defineProperty(map(id, { spriteSets: sheets }), 'layers', {
          get: () => {
            reads++
            return layers
          },
        })
      }
      const counts = countMapsBySheet([counted('Garden', 'art'), counted('Hall', 'box')])
      expect([...counts]).toStrictEqual([
        ['art', 2],
        ['box', 1],
        ['sky', 0],
      ])
      expect(reads).toBe(2)
    })

    await it('is counted once for a map that draws with two sheets of one entry', async () => {
      const both = [
        { x: 0, y: 0, spriteSetId: 'art', spriteId: 1 },
        { x: 1, y: 0, spriteSetId: 'box', spriteId: 1 },
      ]
      const garden = map('Garden', { spriteSets: [{ id: 'art' }, { id: 'box' }], layers: [{ id: 'l', sprites: both }] })
      expect([...countMapsBySheet([garden], () => 'art')]).toStrictEqual([['art', 1]])
      const users = ['art', 'box'].map((id) => sheetUsers(id, {}, [garden]))
      expect(usersOfAll(users).maps).toStrictEqual(['Garden'])
      expect(isUsed(usersOfAll([]))).toBe(false)
    })

    await it('is nobody for a sheet a map only lists', async () => {
      expect(isUsed(sheetUsers('art', { entityLibrary: [], items: [] }, [map('Cave')]))).toBe(false)
    })
  })

  await describe('where one picture is seen', async () => {
    const PICTURE = { spriteSetId: 'art', spriteId: 0 }
    const on = (...placements: object[]) => ({
      objectPlacements: placements.map((one, i) => ({ id: `p${i}`, ...one })),
    })

    await it('counts it on the ground, and every thing as it looks on its map', async () => {
      const maps = [
        map('Garden', {
          layers: [{ id: 'ground', sprites: [visual('art'), visual('art'), { ...visual('art'), spriteId: 1 }] }],
          ...on({ defId: 'pip' }, { defId: 'tom' }, { defId: 'pip', overrides: { components: [visual('box')] } }),
        }),
        map('Hall', on({ defId: 'tom', overrides: { components: [visual('art')] } })),
        map('Lake', painted),
      ]
      expect(pictureUse(PICTURE, project, maps)).toStrictEqual({
        maps: 2,
        times: 4,
        things: 2,
        items: 0,
        choices: 5,
      })
    })

    await it('counts one of several tiles once for each place, whatever layers it is on and also in part', async () => {
      const tile = (x: number, y: number, spriteId: number) => ({ x, y, ...visual('art'), spriteId })
      const garden = map('Garden', {
        layers: [
          { id: 'ground', sprites: [tile(4, 6, 20), tile(8, 6, 20), tile(1, 1, 7)] },
          // A crown alone, whose trunk is behind the house.
          { id: 'above', sprites: [tile(4, 5, 12), tile(8, 5, 12), tile(2, 2, 12)] },
        ],
      })
      const tree = { spriteSetId: 'art', spriteIds: [12, 20], columns: 1 }
      expect(pictureUse(tree, { entityLibrary: [], items: [] }, [garden])).toStrictEqual({
        maps: 1,
        times: 3,
        things: 0,
        items: 0,
        choices: 3,
      })
    })

    await it('is an item too, and nowhere at all where nobody has it', async () => {
      expect(pictureUse({ spriteSetId: 'art', spriteId: 2 }, project, [])).toStrictEqual({
        maps: 0,
        times: 0,
        things: 0,
        items: 1,
        choices: 1,
      })
      expect(pictureUse({ spriteSetId: 'art', spriteId: 9 }, project, [map('Cave')])).toStrictEqual({
        maps: 0,
        times: 0,
        things: 0,
        items: 0,
        choices: 0,
      })
    })
  })
}
