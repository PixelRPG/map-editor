import { describe, expect, it } from '@gjsify/unit'
import type { ActionData, Condition, GameProjectData, MapData } from '@pixelrpg/engine'

import { itemsNobodyGives } from './items-nobody-gives.ts'

const LETTER: Condition = { type: 'has-item', itemId: 'letter' }
const give = { id: 'g', type: 'give-item', itemId: 'letter' }
const actions = (...list: object[]) => ({ type: 'actions', actions: list as ActionData[] })
const only = (condition: Condition, ...then: object[]) => actions({ id: 'i', type: 'if', condition, then })
const thing = (id: string, name: string, ...components: object[]) => ({ id, name, components })

const INGA = thing('inga', 'Inga', actions(give))
const OLAF = thing('olaf', 'Olaf', only(LETTER))

/** What is found in a game whose maps hold these things of the Library. */
function missing(library: object[], onMaps: string[][], project: object = {}) {
  const maps = onMaps.map((ids, n) => ({
    id: `m${n}`,
    name: `Map ${n}`,
    objectPlacements: ids.map((defId) => ({ id: `p-${defId}`, defId, tileX: 0, tileY: 0 })),
  }))
  const data = {
    entityLibrary: library,
    items: [{ id: 'letter', name: 'Letter' }],
    maps: maps.map(({ id }) => ({ id })),
    ...project,
  } as unknown as GameProjectData
  return itemsNobodyGives({ project: data, maps: maps as unknown as MapData[], characterIds: [] })
}

/** The same as `<item>: <who asks>`. */
const found = (...game: Parameters<typeof missing>) =>
  missing(...game).map(({ itemName, askers }) => `${itemName}: ${askers.map(({ ownerName }) => ownerName).join(', ')}`)

export default async () => {
  await describe('items that are asked for and nobody gives', async () => {
    await it('names the item once the only one who gave it went with their map', async () => {
      expect(found([INGA, OLAF], [['olaf'], ['inga']])).toStrictEqual([])
      expect(found([INGA, OLAF], [['olaf']])).toStrictEqual(['Letter: Olaf'])
    })

    await it('names a door that a state opens, and everybody who asks, each once', async () => {
      const door = { ...thing('door', 'Door'), states: [{ id: 's', when: LETTER, components: [] }] }
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block, never a function.
      const both = thing('both', 'Both', only(LETTER, { id: 'j', type: 'if', condition: LETTER, then: [] }))
      expect(found([door, both], [['door', 'both']])).toStrictEqual(['Letter: Door, Both'])
    })

    await it('leads to the question that waits for it, also inside another step, and to the state', async () => {
      const rowOf = (one: { id: string }) => missing([one], [[one.id]])[0].askers[0].link?.row
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block, never a function.
      const asks = { id: 'j', type: 'if', condition: LETTER, then: [] }
      const place = { path: [{ action: 'i', body: 'then' }], action: 'j' }
      expect(rowOf(thing('a', 'A', only({ flag: 'x' }, asks)))).toStrictEqual({ kind: 'step', place })
      const door = { ...thing('door', 'Door'), states: [{ id: 's', when: LETTER, components: [] }] }
      expect(rowOf(door)).toStrictEqual({ kind: 'state', state: 's' })
      expect(rowOf(thing('owl', 'Owl', { type: 'presence', when: LETTER }))).toStrictEqual({ kind: 'presence' })
    })

    await it('knows every way to get one', async () => {
      const ways = [
        thing('way', 'Way', { type: 'item', itemId: 'letter' }),
        thing('way', 'Way', { type: 'hostile', dropItemId: 'letter' }),
        thing('way', 'Way', { type: 'carriable', breaks: true, dropItemId: 'letter' }),
        thing('way', 'Way', { type: 'shop', stock: [{ itemId: 'letter' }] }),
        { ...thing('way', 'Way'), states: [{ id: 's', when: { flag: 'x' }, components: [actions(give)] }] },
      ]
      for (const way of ways) expect(found([way, OLAF], [['olaf', 'way']])).toStrictEqual([])
    })

    await it('takes none out of a pot that never breaks', async () => {
      const pot = thing('pot', 'Pot', { type: 'carriable', dropItemId: 'letter' })
      expect(found([pot, OLAF], [['olaf', 'pot']])).toHaveLength(1)
    })

    await it('counts a routine only while somebody calls it, also through another one', async () => {
      const call = (routineId: string) => ({ id: 'c', type: 'call-routine', routineId })
      const routines = [
        { id: 'post', name: 'Post', actions: [give] },
        { id: 'morning', name: 'Morning', actions: [call('post')] },
      ]
      const caller = thing('caller', 'Caller', only({ flag: 'x' }, call('morning')))
      expect(found([OLAF], [['olaf']], { routines })).toStrictEqual(['Letter: Olaf'])
      expect(found([OLAF, caller], [['olaf', 'caller']], { routines })).toStrictEqual([])
    })

    await it('leaves alone what can come true without it', async () => {
      const either: Condition = { type: 'any', of: [LETTER, { flag: 'x' }] }
      expect(found([thing('a', 'A', only(either))], [['a']])).toStrictEqual([])
      expect(found([thing('a', 'A', only({ type: 'not', of: LETTER }))], [['a']])).toStrictEqual([])
      expect(found([thing('a', 'A', only({ type: 'all', of: [LETTER, { flag: 'x' }] }))], [['a']])).toStrictEqual([
        'Letter: A',
      ])
    })

    await it('says nothing about who is on no map, an item that is gone, or a map that did not open', async () => {
      expect(found([OLAF], [[]])).toStrictEqual([])
      expect(found([OLAF], [['olaf']], { items: [] })).toStrictEqual([])
      expect(found([OLAF], [['olaf']], { maps: [{ id: 'm0' }, { id: 'broken' }] })).toStrictEqual([])
    })
  })
}
