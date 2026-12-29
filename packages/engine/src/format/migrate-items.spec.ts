import { describe, expect, it } from '@gjsify/unit'

import blankStarter from '../../../../games/blank-starter/game-project.json' with { type: 'json' }
import { wholeGame } from '../utils/shipped-game.fixture.ts'
import type { GameProjectData, MapData } from '../types'
import { itemIdFromName } from '../types'
import { GameProjectFormat } from './GameProjectFormat'
import { findItemUsages } from './item-usages'
import { humaniseItemId, migrateMapItems, migrateProjectItems } from './migrate-items'

function oldProject(): GameProjectData {
  return {
    version: '1.0.0',
    id: 'p',
    name: 'P',
    startup: { initialMapId: 'm', initialX: 0, initialY: 0, initialDirection: 'down' },
    maps: [{ id: 'm', name: 'M', path: './m.json', type: 'map' }],
    spriteSets: [],
    entityLibrary: [
      {
        id: 'chest',
        name: 'Chest',
        components: [
          { type: 'item', itemId: 'red-berry', qty: 1 },
          { type: 'actions', actions: [{ id: 'g', type: 'give-item', itemId: 'Old Key' }] },
        ],
        states: [{ id: 'open', when: { type: 'has-item', itemId: 'Old Key' }, components: [] }],
      },
    ],
  } as unknown as GameProjectData
}

function oldMap(): MapData {
  return {
    id: 'm',
    name: 'M',
    version: '1.0.0',
    objectPlacements: [
      {
        id: 'foe',
        layerId: 'l',
        tileX: 0,
        tileY: 0,
        inline: { id: 'f', name: 'F', components: [{ type: 'hostile', dropItemId: 'Map Gem' }] },
      },
    ],
  } as unknown as MapData
}

export default async () => {
  await describe('migrate items', async () => {
    await it('declares one definition per id named anywhere and rewrites text that is not an id', async () => {
      const data = migrateProjectItems(oldProject())
      const keyId = itemIdFromName('Old Key')
      expect(data.items).toStrictEqual([
        { id: 'red-berry', name: 'Red berry', kind: 'thing' },
        { id: keyId, name: 'Old Key', kind: 'thing' },
      ])
      expect(findItemUsages(data, []).get(keyId)!.length).toBe(2)
      expect(GameProjectFormat.validate(data)).toBe(true)
    })

    await it('is idempotent, for the project and for a map', async () => {
      const once = migrateProjectItems(oldProject())
      const snapshot = JSON.stringify(once)
      expect(JSON.stringify(migrateProjectItems(once))).toBe(snapshot)

      const project = oldProject()
      const map = oldMap()
      expect(migrateMapItems(project, map)).toBe(true)
      const after = JSON.stringify([project, map])
      expect(migrateMapItems(project, map)).toBe(false)
      expect(JSON.stringify([project, map])).toBe(after)
      expect(project.items!.map((i) => i.name)).toStrictEqual(['Map Gem'])
    })

    await it('never touches a declared item and keeps the author’s fields', async () => {
      const data = oldProject()
      data.items = [{ id: 'red-berry', name: { en: 'Berry', de: 'Beere' }, kind: 'gear', price: 3 }]
      migrateProjectItems(data)
      expect(data.items![0]).toStrictEqual({
        id: 'red-berry',
        name: { en: 'Berry', de: 'Beere' },
        kind: 'gear',
        price: 3,
      })
    })

    await it('leaves a project that names no item alone, absent stays absent', async () => {
      const bare = { ...oldProject(), entityLibrary: [] } as GameProjectData
      expect(migrateProjectItems(bare).items).toBe(undefined)
    })

    await it('the blank starter names no item; the example declares its own, so loading adds none', async () => {
      expect(GameProjectFormat.deserialize(JSON.stringify(blankStarter)).items).toBe(undefined)
      const { project: harvest } = wholeGame('harvest')
      expect(harvest.items?.length).toBeGreaterThan(10)
      expect(GameProjectFormat.deserialize(JSON.stringify(harvest)).items).toStrictEqual(harvest.items)
    })

    await it('humanises an id as words', async () => {
      expect(humaniseItemId('red-berry_pie')).toBe('Red berry pie')
    })
  })
}
