import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, EntityDefinition, MapData, MapReference } from '@pixelrpg/engine'

import {
  buildRefOptions,
  systemsOption,
  findEntityById,
  itemChoices,
  peopleNames,
  placementChoices,
} from './project-store-entities.ts'

const npc: EntityDefinition = { id: 'npc-1', name: 'NPC', components: [] }
const hero: EntityDefinition = { id: 'hero', name: 'Hero', components: [] }

export default async () => {
  await describe('findEntityById', async () => {
    await it('finds by stable id and reports null for an unknown one', async () => {
      expect(findEntityById([npc, hero], 'hero')?.name).toBe('Hero')
      expect(findEntityById([npc, hero], 'ghost')).toBeNull()
      expect(findEntityById([], 'npc-1')).toBeNull()
    })
  })

  await describe('buildRefOptions', async () => {
    await it('labels maps by name, falling back to the id', async () => {
      const maps: MapReference[] = [
        { id: 'map-1', path: './maps/map-1.json', type: 'map', name: 'Town' },
        { id: 'map-2', path: './maps/map-2.json', type: 'map' },
      ]
      expect(buildRefOptions(maps, undefined).maps).toStrictEqual([
        { value: 'map-1', label: 'Town' },
        { value: 'map-2', label: 'map-2' },
      ])
    })

    await it('labels appearances by descriptor name, falling back to the set id', async () => {
      const spriteSets = new Map([
        ['hero', { data: { name: 'Hero Sheet' } }],
        ['unloaded', {}],
      ])
      expect(buildRefOptions(undefined, spriteSets).appearances).toStrictEqual([
        { value: 'hero', label: 'Hero Sheet' },
        { value: 'unloaded', label: 'unloaded' },
      ])
    })

    await it('has what somebody drew first and as one group, called as they called it', async () => {
      const sets = (name: string) =>
        new Map([
          ['forest', { data: { name: 'Forest' } }],
          ['own-pieces', { data: { name: 'Tree' } }],
          ...(name ? [['own-drawings', { data: { name } }] as const] : []),
        ])
      const group = 'My things'
      expect(buildRefOptions(undefined, sets(group)).appearances).toStrictEqual([
        { value: 'own-drawings', label: 'My things', group },
        { value: 'own-pieces', label: 'Tree', group },
        { value: 'forest', label: 'Forest' },
      ])
      expect(buildRefOptions(undefined, sets('')).appearances[0]).toStrictEqual({
        value: 'own-pieces',
        label: 'Tree',
        group: 'Own drawings',
      })
    })

    await it('yields empty lists with no project loaded', async () => {
      expect(buildRefOptions(undefined, undefined)).toStrictEqual({
        maps: [],
        appearances: [],
        flags: [],
        items: [],
        routines: [],
        placements: [],
      })
    })

    await it('says which systems are off and that there are fights only while it is so', async () => {
      expect(systemsOption({})).toStrictEqual({ friendsOff: true, soundOff: true, moodsOff: true })
      const sounds = { audio: { enabled: true }, atmosphere: { enabled: true } }
      expect(systemsOption({ gameSystems: { ...sounds, companion: { enabled: true } } })).toStrictEqual({})
      expect(systemsOption(undefined)).toStrictEqual({})
      const both = { ...sounds, companion: { enabled: true }, 'combat-action': { enabled: true } }
      expect(systemsOption({ gameSystems: both })).toStrictEqual({ hasFights: true })
    })

    await it('knows what the people are called in every language, and no thing among them', async () => {
      const person = (id: string, name: string, names?: Record<string, string>): EntityDefinition => ({
        id,
        name,
        ...(names && { names }),
        components: [],
        editorData: { template: 'npc' },
      })
      const project = {
        languages: { default: 'en', others: ['de'] },
        entityLibrary: [person('miller', 'Miller', { de: 'Müller' }), person('tom', 'Tom'), { ...npc, id: 'chest' }],
      } as unknown as GameProjectData
      expect(peopleNames(project)).toStrictEqual([{ en: 'Miller', de: 'Müller' }, 'Tom'])
      expect(peopleNames(null)).toStrictEqual([])
    })

    await it('lists the things of every map, each under the name it goes by there', async () => {
      const at = (id: string, tileX: number, name?: string) => ({
        id,
        layerId: 'g',
        tileX,
        tileY: 2,
        defId: 'chest',
        ...(name ? { overrides: { name } } : {}),
      })
      const maps = [
        { id: 'town', name: 'Town', objectPlacements: [at('a', 1), at('b', 3, 'Gold chest')] },
        { id: 'cave', objectPlacements: [at('a', 5)] },
      ] as unknown as MapData[]
      const library = [{ id: 'chest', name: 'Chest', components: [] }]
      expect(placementChoices(maps, library).map((c) => [c.value, c.label, c.mapName, c.tileX])).toStrictEqual([
        ['a', 'Chest', 'Town', 1],
        ['b', 'Gold chest', 'Town', 3],
        ['a', 'Chest', 'cave', 5],
      ])
    })

    await it('says which things a move route can walk', async () => {
      const at = (id: string, defId: string) => ({ id, defId, tileX: 0, tileY: 0 })
      const maps = [{ id: 'town', objectPlacements: [at('a', 'guard'), at('b', 'sign'), at('c', 'gone')] }]
      const library = [
        { id: 'guard', name: 'Guard', components: [{ type: 'movement' }] },
        { id: 'sign', name: 'Sign', components: [{ type: 'movement', tilesPerSec: 0 }] },
      ]
      const choices = placementChoices(maps as unknown as MapData[], library)
      expect(choices.map((c) => c.walks)).toStrictEqual([true, false, undefined])
    })

    await it('says who a thing is, wherever it stands and whatever it is called there', async () => {
      const visual = { type: 'visual', spriteSetId: 'folk', spriteId: 3 }
      const library = [{ id: 'granny', name: 'Granny', components: [visual] }]
      const maps = [
        {
          id: 'town',
          objectPlacements: [
            { id: 'a', defId: 'granny', tileX: 0, tileY: 0 },
            { id: 'b', defId: 'granny', tileX: 0, tileY: 0, overrides: { name: 'Old Granny' } },
            { id: 'c', inline: { id: 'cat', name: 'Cat', components: [] }, tileX: 0, tileY: 0 },
          ],
        },
      ] as unknown as MapData[]
      const people = placementChoices(maps, library).map((c) => [c.entityId, c.label, c.entityName, c.visual])
      expect(people).toStrictEqual([
        ['granny', 'Granny', undefined, visual],
        ['granny', 'Old Granny', 'Granny', visual],
        ['cat', 'Cat', undefined, undefined],
      ])
    })

    await it('says which things are only there to look at, and which can be talked to', async () => {
      const library = [
        { id: 'grass', name: 'Grass', components: [{ type: 'visual' }] },
        { id: 'rock', name: 'Rock', components: [{ type: 'visual' }, { type: 'collision' }] },
        { id: 'sign', name: 'Sign', components: [{ type: 'visual' }, { type: 'dialogue', lines: ['North'] }] },
        { id: 'lamp', name: 'Lamp', components: [{ type: 'visual' }], states: [{ id: 'lit', components: [] }] },
      ] as unknown as Parameters<typeof placementChoices>[1]
      const objectPlacements = library.map(({ id }) => ({ id, defId: id, tileX: 0, tileY: 0 }))
      const maps = [{ id: 'town', objectPlacements }] as unknown as MapData[]
      const scenery = placementChoices(maps, library).filter((c) => c.scenery)
      expect(scenery.map((c) => c.value)).toStrictEqual(['grass', 'rock'])
      const talks = placementChoices(maps, library).filter((c) => c.talks)
      expect(talks.map((c) => c.value)).toStrictEqual(['sign'])
    })

    await it('lists project items by name in the default language', async () => {
      const data = {
        languages: { default: 'de', others: ['en'] },
        items: [{ id: 'potion', name: { de: 'Trank', en: 'Potion' }, kind: 'thing' }],
      } as unknown as Parameters<typeof itemChoices>[0]
      expect(itemChoices(data)).toStrictEqual([{ value: 'potion', label: 'Trank' }])
      expect(itemChoices(undefined)).toStrictEqual([])
      const items = [{ id: 'gate', name: 'Gate key', kind: 'key' as const }]
      expect(itemChoices({ items })).toStrictEqual([{ value: 'gate', label: 'Gate key', isKey: true }])
      const axe = { id: 'axe', name: 'Axe', kind: 'gear' as const, slot: 'hand' as const }
      expect(itemChoices({ items: [axe] })).toStrictEqual([
        { value: 'axe', label: 'Axe', isWeapon: true, slot: 'hand' },
      ])
      const apple = { spriteSetId: 'fruits', spriteId: 2 }
      const entityLibrary = [
        {
          id: 'potion-thing',
          name: 'Potion',
          components: [
            { type: 'item', itemId: 'potion' },
            { type: 'visual', ...apple },
          ],
        },
      ] as unknown as EntityDefinition[]
      expect(itemChoices({ ...data, entityLibrary })[0].picture).toStrictEqual(apple)
    })

    await it('lists project flags by name', async () => {
      expect(
        buildRefOptions(undefined, undefined, undefined, [{ id: 'has-key', name: 'Has Key' }]).flags,
      ).toStrictEqual([{ value: 'has-key', label: 'Has Key' }])
    })
  })
}
