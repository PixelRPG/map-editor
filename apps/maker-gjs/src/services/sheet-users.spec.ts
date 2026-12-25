import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { countMapsBySheet, isUsed, sheetUsers } from './sheet-users.ts'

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
  languages: { default: 'de', others: ['en'] },
} as unknown as GameProjectData

export default async () => {
  await describe('who draws with a sheet', async () => {
    await it('is said by name: maps, people, things in every state, and items', async () => {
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
      })
      expect(countMapsBySheet(maps).get('art')).toBe(3)
    })

    await it('is nobody for a sheet a map only lists', async () => {
      expect(isUsed(sheetUsers('art', { entityLibrary: [], items: [] }, [map('Cave')]))).toBe(false)
    })
  })
}
