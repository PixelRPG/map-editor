import { describe, expect, it } from '@gjsify/unit'
import type {
  ComponentData,
  EntityDefinition,
  EntityState,
  GameProjectData,
  MapData,
  ObjectPlacement,
  PlacementOverrides,
} from '@pixelrpg/engine'

import { MapThings } from './map-things.ts'
import type { Renamed } from './same-name.ts'
import type { StarterPack } from './starter-packs.ts'

const part = (type: string, more: object = {}) => ({ type, ...more }) as ComponentData
const HOUSE = { type: 'teleport', targetMapId: 'house', targetTileX: 1, targetTileY: 2 }

const LIBRARY = [
  { id: 'chest', name: 'Chest', components: [part('visual', { spriteSetId: 'town', spriteId: 4 }), part('chest')] },
  { id: 'sign', name: 'Sign', names: { en: 'Sign', de: 'Schild' }, components: [] },
  { id: 'door', name: 'Door', components: [part('visual', { spriteSetId: 'town', spriteId: 9 }), HOUSE] },
  {
    id: 'apple',
    name: 'Apple',
    components: [part('visual', { spriteSetId: 'town', spriteId: 5 }), part('item', { itemId: 'apple' })],
  },
] as unknown as EntityDefinition[]

const PROJECT = {
  spriteSets: [{ id: 'town' }],
  items: [
    { id: 'apple', name: 'Apple', icon: { spriteSetId: 'town', spriteId: 5 } },
    { id: 'key', name: 'Key', icon: { spriteSetId: 'town', spriteId: 7 } },
  ],
} as unknown as GameProjectData

/** A map with one thing of each kind; `isLocked`: the layer takes no change. */
function setUp({ isLocked = false } = {}) {
  const log: string[] = []
  const renamed: Renamed[] = []
  const stored: Array<PlacementOverrides | undefined> = []
  const at = (id: string, more: object) => ({ id, layerId: 'ground', tileX: 3, tileY: 5, ...more }) as ObjectPlacement
  const map = {
    id: 'village',
    objectPlacements: [
      at('chest-1', { defId: 'chest' }),
      at('sign-1', { defId: 'sign' }),
      at('door-1', { defId: 'door' }),
      at('apple-1', { defId: 'apple' }),
      at('lost', { defId: 'gone-from-the-library' }),
      at('own', { inline: { id: 'own', name: 'Well', components: [part('visual', { spriteId: 1 })], states: [] } }),
    ],
  } as unknown as MapData
  const isThere = (id: string) => !isLocked && !!map.objectPlacements?.some((thing) => thing.id === id)
  const things = new MapThings({
    map: () => map,
    library: () => LIBRARY,
    project: () => PROJECT,
    packs: () => [] as StarterPack[],
    steps: () => ({
      // The engine puts another object in the place of the thing.
      setPlacementOverrides: (id, overrides, _origin, states?: readonly EntityState[]) => {
        if (!isThere(id)) return false
        stored.push(overrides)
        log.push(`store ${id}${states ? ` with ${states.length} states` : ''}`)
        map.objectPlacements = map.objectPlacements?.map((thing) => (thing.id === id ? { ...thing, overrides } : thing))
        return true
      },
      removeObject: (id) => {
        if (!isThere(id)) return false
        map.objectPlacements = map.objectPlacements?.filter((thing) => thing.id !== id)
        return true
      },
    }),
    changed: (id, isTyped) => void log.push(`${isTyped ? 'typed' : 'changed'} ${id} ${things.nameOf(id)}`),
    renamed: (one) => {
      renamed.push(one)
      log.push('renamed')
    },
    deleted: (name) => void log.push(`deleted ${name}`),
  })
  const now = (id: string) => things.definition(id) as EntityDefinition
  /** Type `change` into the page of a thing. */
  const type = (id: string, change: Partial<EntityDefinition>) =>
    things.editFromPage(id, JSON.stringify({ ...now(id), ...change }))
  return { things, log, renamed, stored, map, now, type }
}

export default async () => {
  await describe('The things on the open map', async () => {
    await it('keeps only what differs from the library', async () => {
      const { type, now, stored } = setUp()
      const [visual, chest] = now('chest-1').components
      type('chest-1', { components: [visual, { ...chest, isOpen: true }] })
      expect(stored).toStrictEqual([{ components: [part('chest', { isOpen: true })] }])
    })

    await it('keeps nothing of a change that was taken back by hand', async () => {
      const { type, stored } = setUp()
      type('chest-1', { name: 'Red chest' })
      type('chest-1', { name: 'Chest' })
      expect(stored).toStrictEqual([{ name: 'Red chest' }, undefined])
    })

    await it('has the words of the library in every language again with its name', async () => {
      const { type, now, stored } = setUp()
      type('sign-1', { name: 'Way to the cave' })
      expect(now('sign-1').names?.de).not.toBe('Schild')
      type('sign-1', { name: 'Sign' })
      expect(stored[1]).toBeUndefined()
      expect(now('sign-1').names?.de).toBe('Schild')
    })

    await it('keeps a door like a change by hand, there and back', async () => {
      const { things, stored } = setUp()
      expect(things.pointDoor('door-1', 'cave', { x: 7, y: 8 }, 'up')).toBe(true)
      const cave = { ...HOUSE, targetMapId: 'cave', targetTileX: 7, targetTileY: 8, facing: 'up' }
      expect(stored).toStrictEqual([{ components: [cave] }])
      expect(things.pointDoor('door-1', 'cave', { x: 1, y: 1 }, 'down')).toBe(true)
      expect(things.door('door-1')?.teleport.facing).toBe('up')
    })

    await it('keeps nothing of a door that leads where the library says', async () => {
      const { things, stored } = setUp()
      things.pointDoor('door-1', 'cave', { x: 7, y: 8 })
      things.pointDoor('door-1', 'house', { x: 1, y: 2 })
      expect(stored.length).toBe(2)
      expect(stored[1]).toBeUndefined()
    })

    await it('takes the map away from a door, and it stays a door', async () => {
      const { things, now } = setUp()
      expect(things.clearDoor('door-1')).toBe(true)
      expect(things.door('door-1')?.teleport.targetMapId).toBeUndefined()
      expect(now('door-1').components.map((one) => one.type)).toStrictEqual(['visual', 'teleport'])
    })

    await it('keeps an answer shown on the map in the action that asked', async () => {
      const { things, type, now, stored } = setUp()
      const go = { id: 'go', type: 'teleport' }
      type('chest-1', { components: [...now('chest-1').components, part('actions', { actions: [go] })] })
      const answer = { kind: 'arrival', mapId: 'cave', tile: { x: 2, y: 3 } } as const
      expect(things.answerAction('chest-1', { path: [], action: 'go' }, answer)).toBe(true)
      const actions = [{ ...go, targetMapId: 'cave', targetTileX: 2, targetTileY: 3 }]
      expect(stored[1]).toStrictEqual({ components: [part('actions', { actions })] })
      expect(things.answerAction('chest-1', { path: [], action: 'not there' }, answer)).toBe(false)
      expect(stored.length).toBe(2)
    })

    await it('says what a door is, with its place, and nothing for what is no door', async () => {
      const { things, now } = setUp()
      const { tile, libraryId, definition } = things.door('door-1') ?? {}
      expect([tile, libraryId, definition]).toStrictEqual([{ x: 3, y: 5 }, 'door', now('door-1')])
      expect([things.door('chest-1'), things.door('nobody')]).toStrictEqual([null, null])
      expect([things.pointDoor('chest-1', 'cave', { x: 1, y: 1 }), things.clearDoor('chest-1')]).toStrictEqual([
        false,
        false,
      ])
    })

    await it('says of an edit of the page that it was typed, and of any other change that it was not', async () => {
      const { things, type, now, log } = setUp()
      type('own', { components: [] })
      things.change('own', { ...now('own'), components: [part('visual')] })
      expect(log).toStrictEqual([
        'store own with 0 states',
        'typed own Well',
        'store own with 0 states',
        'changed own Well',
      ])
    })

    await it('gives a thing the picture of the item chosen for it, which the page does not show yet', async () => {
      const { type, now, log } = setUp()
      type('apple-1', { components: [now('apple-1').components[0], part('item', { itemId: 'key' })] })
      expect(now('apple-1').components[0].spriteId).toBe(7)
      expect(log).toStrictEqual(['store apple-1', 'changed apple-1 Apple'])
    })

    await it('tells of a new name after the page has it, with the words it had until now', async () => {
      const { type, log, renamed } = setUp()
      type('chest-1', { name: 'Red chest' })
      type('chest-1', { name: 'Blue chest' })
      expect(log).toStrictEqual([
        'store chest-1',
        'typed chest-1 Red chest',
        'renamed',
        'store chest-1',
        'typed chest-1 Blue chest',
        'renamed',
      ])
      const holder = { kind: 'placement', mapId: 'village', id: 'chest-1' } as const
      expect(renamed).toStrictEqual([
        { holder, own: null, before: 'Chest' },
        { holder, own: 'Red chest', before: 'Red chest' },
      ])
    })

    await it('says nothing of a change that was not stored', async () => {
      const { things, type, log } = setUp({ isLocked: true })
      expect(type('chest-1', { name: 'Red chest' })).toBe(false)
      expect(things.pointDoor('door-1', 'cave', { x: 7, y: 8 })).toBe(false)
      expect(things.remove('chest-1')).toBe(false)
      expect(log).toStrictEqual([])
    })

    await it('changes nothing for a thing that is gone, one without its kind, and words that are no thing', async () => {
      const { things, log } = setUp()
      const red = JSON.stringify({ name: 'Red', components: [] })
      const answers = [things.editFromPage('nobody', red), things.editFromPage('lost', red)]
      expect([...answers, things.editFromPage('chest-1', '{"name":')]).toStrictEqual([false, false, false])
      expect([things.nameOf('nobody'), things.nameOf('lost')]).toStrictEqual([null, null])
      expect(log).toStrictEqual([])
    })

    await it('says the name of what was deleted', async () => {
      const { things, log } = setUp()
      expect(things.remove('own')).toBe(true)
      expect(things.placement('own')).toBeNull()
      expect(log).toStrictEqual(['deleted Well'])
    })
  })
}
