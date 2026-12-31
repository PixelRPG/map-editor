import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { buildGameCheckup } from './game-checkup.model.ts'
import { askForGoldInVain, goldInVain } from './gold-in-vain.ts'

const INN = { type: 'inn', price: 5 }
const sells = (price?: number, itemId = 'potion') => ({ type: 'shop', stock: [{ itemId, price }] })
const actions = (...list: object[]) => ({ type: 'actions', actions: list })
const gold = (amount: number) => ({ id: 'g', type: 'change-gold', amount })

/** The names of who wants gold in vain, with each of `things` on the one map. */
function found(things: readonly object[][], project: object = {}): string[] {
  return goldInVain(gameWith(things, project)).map(({ name }) => name)
}

/** The names of what waits for coins in vain. */
function waiting(things: readonly object[][], project: object = {}): string[] {
  return askForGoldInVain(gameWith(things, project)).map(({ ownerName }) => ownerName)
}

function gameWith(things: readonly object[][], project: object) {
  const data = {
    gameSystems: { economy: { enabled: true } },
    items: [
      { id: 'potion', name: 'Potion', kind: 'thing', price: 3 },
      { id: 'pie', name: 'Pie', kind: 'thing', price: 1 },
      { id: 'key', name: 'Key', kind: 'key', price: 9 },
    ],
    ...project,
  } as unknown as GameProjectData
  const objectPlacements = things.map((components, i) => ({
    id: `p${i}`,
    inline: { id: `t${i}`, name: `Thing ${i}`, components },
  }))
  const maps = [{ id: 'town', objectPlacements }] as unknown as MapData[]
  return { project: data, maps, characterIds: [] }
}

export default async () => {
  await describe('shops and inns that want gold nobody has', async () => {
    await it('names each of them on a map, and nobody who wants nothing', async () => {
      expect(found([[INN], [sells()], [sells(0, 'pie')], [{ type: 'inn', price: 0 }]])).toStrictEqual([
        'Thing 0',
        'Thing 1',
      ])
    })

    await it('says nothing where the trade is off or the shop stands on no map', async () => {
      expect(found([[INN]], { gameSystems: { economy: { enabled: false } } })).toStrictEqual([])
      expect(found([], { entityLibrary: [{ id: 'inn', name: 'Inn', components: [INN] }] })).toStrictEqual([])
    })

    await it('is silent once a step gives gold, however deep, and not when it takes some', async () => {
      const deep = { id: 'r', type: 'repeat', times: 2, actions: [gold(1)] }
      expect(found([[INN], [actions(deep)]])).toStrictEqual([])
      const calls = actions({ id: 'c', type: 'call-routine', routineId: 'r' })
      const routines = [{ id: 'r', name: 'R', actions: [gold(2)] }]
      expect(found([[INN], [calls]], { routines })).toStrictEqual([])
      expect(found([[INN], [actions(gold(-2))]])).toStrictEqual(['Thing 0'])
    })

    await it('counts nobody who stands on no map, and no routine nobody calls', async () => {
      const giver = { id: 'aunt', name: 'Aunt', components: [actions(gold(5))] }
      const finder = { id: 'bush', name: 'Bush', components: [{ type: 'item', itemId: 'potion' }] }
      expect(found([[INN]], { entityLibrary: [giver] })).toStrictEqual(['Thing 0'])
      expect(found([[sells()]], { entityLibrary: [finder] })).toStrictEqual(['Thing 0'])
      expect(found([[INN]], { routines: [{ id: 'r', name: 'R', actions: [gold(2)] }] })).toStrictEqual(['Thing 0'])
      // The hero is in every game.
      expect(found([[INN]], { entityLibrary: [giver], playerActorId: 'aunt' })).toStrictEqual([])
    })

    await it('says nothing while a map is missing: who stands there is not known', async () => {
      const giver = { id: 'aunt', name: 'Aunt', components: [actions(gold(5))] }
      const maps = [{ id: 'town' }, { id: 'cave' }]
      expect(found([[INN]], { entityLibrary: [giver], maps })).toStrictEqual([])
    })

    await it('knows that a shop buys what one finds', async () => {
      const lies = (itemId: string) => [{ type: 'item', itemId }]
      expect(found([[sells()], lies('potion')])).toStrictEqual([])
      expect(found([[INN], lies('potion')])).toStrictEqual(['Thing 0'])
      // Half of one gold is none, and nobody buys a key.
      expect(found([[sells()], lies('pie'), lies('key')])).toStrictEqual(['Thing 0'])
      expect(found([[INN], [sells(0)]])).toStrictEqual([])
      expect(found([[sells()], [{ type: 'hostile', dropItemId: 'potion' }]])).toStrictEqual([])
      const pot = (breaks: boolean) => [{ type: 'carriable', breaks, dropItemId: 'potion' }]
      expect(found([[sells()], pot(true)])).toStrictEqual([])
      expect(found([[sells()], pot(false)])).toStrictEqual(['Thing 0'])
    })
  })

  await describe('lists, states and tasks that wait for coins nobody has', async () => {
    const five = { type: 'has-gold', amount: 5 }
    // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
    const toll = (condition: object) => actions({ id: 'i', type: 'if', condition, then: [] })

    await it('are named, unless there is another way to hold', async () => {
      const open = { type: 'flag-is', flag: 'open' }
      expect(
        waiting([
          [toll(five)],
          [toll({ ...five, equals: false })],
          [toll({ type: 'not', of: five })],
          [toll({ type: 'any', of: [five, open] })],
          [toll({ type: 'all', of: [five, open] })],
        ]),
      ).toStrictEqual(['Thing 0', 'Thing 4'])
      const tasks = [{ id: 't', title: 'Save up', doneWhen: five }]
      expect(waiting([], { tasks, gameSystems: { tasks: { enabled: true } } })).toStrictEqual(['Save up'])
      expect(waiting([], { tasks, gameSystems: { tasks: { enabled: false } } })).toStrictEqual([])
    })

    await it('are fine once coins can be had, however few, and without a shop as well', async () => {
      const off = { gameSystems: { economy: { enabled: false } } }
      expect(waiting([[toll(five)]], off)).toStrictEqual(['Thing 0'])
      expect(waiting([[toll(five)], [actions(gold(1))]], off)).toStrictEqual([])
      const potion = [{ type: 'item', itemId: 'potion' }]
      expect(waiting([[toll(five)], potion, [sells()]])).toStrictEqual([])
      expect(waiting([[toll(five)], potion, [sells()]], off)).toStrictEqual(['Thing 0'])
    })

    await it('are one hint in the checkup that leads there', async () => {
      const poor = askForGoldInVain(gameWith([[toll(five)], [toll(five)]], {}))
      const row = buildGameCheckup({ askForGoldInVain: poor }).find(({ id }) => id === 'asks-for-gold')
      expect([row?.severity, row?.link]).toStrictEqual(['hint', poor[0].link])
      expect(row?.fact).toStrictEqual({ kind: 'asks-for-gold', owner: poor[0], others: 1 })
      expect(buildGameCheckup({ askForGoldInVain: [] }).some(({ id }) => id === 'asks-for-gold')).toBe(false)
    })
  })
}
