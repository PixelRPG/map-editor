import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, GameProjectData, ItemDefinition, MapData, ObjectPlacement } from '@pixelrpg/engine'

import { isWorthTaking, type NameHolder, othersCalled, type Renamed, renamedFrom, takeAlong } from './same-name.ts'

const CHEST = 'Herb Chest'
const BASKET = 'Herb Basket'
const lying = (id: string, overrides?: unknown) =>
  ({ id, layerId: 'l', tileX: 1, tileY: 1, defId: 'chest', ...(overrides ? { overrides } : {}) }) as ObjectPlacement

/** A chest of the library, the item in it, and `placed` on two maps. */
function game(placed: ObjectPlacement[], elsewhere: ObjectPlacement[] = []) {
  const data = {
    id: 'g',
    name: 'G',
    languages: { default: 'en', others: ['de'] },
    entityLibrary: [
      { id: 'chest', name: CHEST, components: [{ type: 'item', itemId: 'herb' }] },
      { id: 'sign', name: CHEST, components: [] },
    ],
    items: [
      { id: 'herb', name: { en: CHEST, de: 'Kräuterkiste' } },
      { id: 'other', name: CHEST },
    ],
  } as unknown as GameProjectData
  const maps = [
    { id: 'beach', objectPlacements: placed },
    { id: 'hill', objectPlacements: elsewhere },
  ] as unknown as MapData[]
  const put = <T extends { id: string }>(list: T[] | undefined, next: T) => {
    const at = list?.findIndex(({ id }) => id === next.id) ?? -1
    if (list && at >= 0) list[at] = next
    return null
  }
  const store = {
    data,
    mapDatas: () => maps,
    findEntity: (id: string) => data.entityLibrary?.find((one) => one.id === id) ?? null,
    asOneStep: <T>(run: () => T): T => run(),
    upsertEntity: (entity: EntityDefinition) => put(data.entityLibrary, entity),
    items: () => data.items ?? [],
    upsertItem: (item: ItemDefinition) => put(data.items, item),
    changePlacement(mapId: string, id: string, change: (now: ObjectPlacement) => ObjectPlacement | null) {
      const list = maps.find((map) => map.id === mapId)?.objectPlacements
      const next = change(list?.find((one) => one.id === id) as ObjectPlacement)
      if (next) put(list, next)
      return next !== null
    },
  }
  const names = () => ({
    library: data.entityLibrary?.map(({ name }) => name),
    bag: data.items?.map(({ name }) => (typeof name === 'string' ? name : name.en)),
    maps: maps.map(({ objectPlacements = [] }) => objectPlacements.map(({ overrides }) => overrides?.name ?? '')),
  })
  return { store, data, names }
}

const called = (list: readonly NameHolder[]) => list.map(({ kind, id }) => `${kind} ${id}`)
const onMap = (id: string): Renamed => ({
  holder: { kind: 'placement', mapId: 'beach', id },
  own: null,
  before: CHEST,
})

export default async () => {
  await describe('One name in several places', async () => {
    await it('finds the kind and the item when the only one on a map is renamed', async () => {
      const { store } = game([lying('a', { name: BASKET })])
      expect(called(othersCalled(store, onMap('a')))).toStrictEqual(['thing chest', 'item herb'])
    })

    await it('leaves the kind alone when one of several gets a name of its own', async () => {
      const { store } = game([lying('a', { name: BASKET }), lying('b')])
      expect(othersCalled(store, onMap('a'))).toStrictEqual([])
    })

    await it('finds nothing where the names were not the same before', async () => {
      const { store } = game([lying('a', { name: BASKET })])
      expect(othersCalled(store, { ...onMap('a'), before: 'Box' })).toStrictEqual([])
    })

    await it('finds the item and the copies on every map when the kind is renamed', async () => {
      const { store, data } = game([lying('a')], [lying('b', { name: CHEST }), lying('c', { name: 'Mine' })])
      const [previous] = data.entityLibrary ?? []
      store.upsertEntity({ ...previous, name: BASKET })
      expect(called(othersCalled(store, renamedFrom(store, previous)))).toStrictEqual(['item herb', 'placement b'])
    })

    await it('finds the kind when the item is renamed', async () => {
      const { store } = game([lying('a')])
      const renamed: Renamed = { holder: { kind: 'item', id: 'herb' }, own: CHEST, before: CHEST }
      expect(called(othersCalled(store, renamed))).toStrictEqual(['thing chest'])
    })

    await it('is no longer worth asking once the thing is gone, has its old name again, or nobody else has it', async () => {
      const { store } = game([lying('a', { name: BASKET })])
      const [a] = store.mapDatas()[0].objectPlacements ?? []
      expect(isWorthTaking(store, onMap('a'))).toBe(true)
      store.changePlacement('beach', 'a', () => lying('a'))
      expect(isWorthTaking(store, onMap('a'))).toBe(false)
      store.changePlacement('beach', 'a', () => a)
      takeAlong(store, onMap('a'), othersCalled(store, onMap('a')))
      expect(isWorthTaking(store, onMap('a'))).toBe(false)
      const { store: empty } = game([])
      expect(isWorthTaking(empty, onMap('a'))).toBe(false)
    })

    await it('takes them all along, keeps the words of other languages, and goes back in one step', async () => {
      const { store, data, names } = game([lying('a', { name: BASKET })])
      const renamed = onMap('a')
      const offer = takeAlong(store, renamed, othersCalled(store, renamed))
      // The one on the map is called like its kind again, and follows it from now on.
      expect(names()).toStrictEqual({ library: [BASKET, CHEST], bag: [BASKET, CHEST], maps: [[''], []] })
      expect(data.items?.[0].name).toStrictEqual({ en: BASKET, de: 'Kräuterkiste' })
      offer?.undo()
      expect(names()).toStrictEqual({ library: [CHEST, CHEST], bag: [CHEST, CHEST], maps: [[''], []] })
      expect(data.items?.[0].name).toStrictEqual({ en: CHEST, de: 'Kräuterkiste' })
    })
  })
}
