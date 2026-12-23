import { describe, expect, it } from '@gjsify/unit'
import { equippedRows, type FlagData, type FlagUsage, type ItemDefinition, type PlayerRecord } from '@pixelrpg/engine'
import { memoryBagShape, memoryPlayers, memorySections, memoryShape } from './game-memory.model.ts'

const DEFS: FlagData[] = [
  { id: 'coins', name: 'Coins', kind: 'number', initial: 0, scope: 'game' },
  { id: 'has-key', name: 'Has the key', kind: 'yes-no', initial: false, scope: 'game' },
  { id: 'opened', name: 'Opened', kind: 'yes-no', initial: false, scope: 'thing' },
]

const usage = (flagId: string, placementId: string | null, entityId: string): FlagUsage => ({
  flagId,
  access: 'write',
  via: 'set-flag',
  mapId: placementId ? 'm' : null,
  placementId,
  owner: { kind: 'thing', id: entityId },
  stateIndex: null,
  actionIndex: 0,
})

// "opened" is written by the chest's library entry, so every chest placement carries it.
const USAGES = new Map<string, FlagUsage[]>([['opened', [usage('opened', null, 'chest')]]])

const PLACEMENTS = [
  { id: 'p-b', defId: 'chest', name: 'Chest', tileX: 9, tileY: 2 },
  { id: 'p-a', defId: 'chest', name: 'Chest', tileX: 3, tileY: 2 },
  { id: 'p-sign', defId: 'sign', name: 'Sign', tileX: 1, tileY: 1 },
]

export default async () => {
  await memoryPlayersSuite()
  await describe('game-memory.model', async () => {
    await it('lists game-scoped flags with their written value, else their initial', async () => {
      const { game } = memorySections(DEFS, PLACEMENTS, USAGES, { flags: { coins: 5 }, thingFlags: {} })
      expect(game.map((r) => [r.flag, r.value, r.thing])).toStrictEqual([
        ['coins', 5, null],
        ['has-key', false, null],
      ])
    })

    await it('groups thing-scoped values per placement, by name, in reading order', async () => {
      const { things } = memorySections(DEFS, PLACEMENTS, USAGES, {
        flags: {},
        thingFlags: { 'p-a': { opened: true } },
      })
      expect(things.map((t) => [t.name, t.placementId, t.rows[0].value])).toStrictEqual([
        ['Chest', 'p-a', true],
        ['Chest', 'p-b', false],
      ])
      expect(things[0].rows[0].key).toBe('p-a/opened')
      expect(things[0].rows[0].thing).toBe('p-a')
    })

    await it('leaves out a placement whose data names no thing-scoped flag', async () => {
      const { things } = memorySections(DEFS, PLACEMENTS, USAGES, { flags: {}, thingFlags: {} })
      expect(things.some((t) => t.placementId === 'p-sign')).toBe(false)
    })

    await it('does not take a routine or item for a thing of the same id', async () => {
      for (const kind of ['routine', 'item'] as const) {
        const other = new Map([['opened', [{ ...usage('opened', null, 'chest'), owner: { kind, id: 'chest' } }]]])
        expect(memorySections(DEFS, PLACEMENTS, other, { flags: {}, thingFlags: {} }).things).toStrictEqual([])
      }
    })

    await it('counts a usage on the placement itself, not only on its library entry', async () => {
      const own = new Map([['opened', [usage('opened', 'p-sign', 'sign')]]])
      const { things } = memorySections(DEFS, PLACEMENTS, own, { flags: {}, thingFlags: {} })
      expect(things.map((t) => t.placementId)).toStrictEqual(['p-sign'])
    })

    await it('keeps the shape when only a value changes, and changes it when a row appears', async () => {
      const before = memorySections(DEFS, PLACEMENTS, USAGES, { flags: { coins: 1 }, thingFlags: {} })
      const after = memorySections(DEFS, PLACEMENTS, USAGES, {
        flags: { coins: 9 },
        thingFlags: { 'p-a': { opened: true } },
      })
      expect(memoryShape(after)).toBe(memoryShape(before))
      const fewer = memorySections(DEFS.slice(1), PLACEMENTS, USAGES, { flags: {}, thingFlags: {} })
      expect(memoryShape(fewer) === memoryShape(before)).toBe(false)
    })
  })
}

const ITEMS: ItemDefinition[] = [
  { id: 'it-potion', name: { en: 'Potion', de: 'Trank' }, kind: 'thing', stack: 5 },
  { id: 'it-sword', name: 'Sword', kind: 'gear', slot: 'hand' },
  { id: 'it-tunic', name: 'Tunic', kind: 'gear', slot: 'body' },
]
const twelve: ItemDefinition[] = Array.from({ length: 12 }, (_, i) => ({
  id: `i${i}`,
  name: `Thing ${i}`,
  kind: 'thing',
}))
const player = (bag: Record<string, number>, equipped: PlayerRecord['equipped'] = {}, gold = 0): PlayerRecord => ({
  mapId: null,
  tileX: null,
  tileY: null,
  facing: null,
  bag,
  gold,
  equipped,
  components: {},
  wentOff: [],
})
const held = (p: PlayerRecord) => ({
  players: { ana: p },
  bags: { ana: p.bag },
  gold: { ana: p.gold },
  localPlayerId: 'ana',
})

const memoryPlayersSuite = async () => {
  await describe('memoryPlayers', async () => {
    await it('lists every declared item with 0 for an empty bag, and a gold row', async () => {
      const [me] = memoryPlayers(ITEMS, held(player({}, {}, 7)), 'en', 'en')
      expect(me.bag.map((b) => b.qty)).toStrictEqual([0, 0, 0])
      expect(me.gold).toBe(7)
    })
    await it('lists twelve items by name, never by id', async () => {
      const bag = Object.fromEntries(twelve.map((i, k) => [i.id, k + 1]))
      const [me] = memoryPlayers(twelve, held(player(bag)), 'en', 'en')
      expect(me.bag.length).toBe(12)
      expect(me.bag[3].name).toBe('Thing 3')
      expect(me.bag.some((b) => b.name.startsWith('i'))).toBe(false)
    })
    await it('names follow the language, and the stack is the item limit', async () => {
      const [me] = memoryPlayers(ITEMS, held(player({ 'it-potion': 2 })), 'de', 'en')
      expect(me.bag[0]).toStrictEqual({ itemId: 'it-potion', name: 'Trank', qty: 2, stack: 5 })
      expect(me.bag[1].stack).toBe(99)
    })
    await it('wearing rows equal equippedRows, three slots', async () => {
      const p = player({ 'it-sword': 1 }, { hand: 'it-sword', body: 'it-tunic' })
      const [me] = memoryPlayers(ITEMS, held(p), 'en', 'en')
      const rows = equippedRows({ players: { ana: p } }, 'ana', { items: ITEMS })
      expect(me.wearing.map((w) => [w.slot, w.itemId])).toStrictEqual(rows.map((r) => [r.slot, r.itemId]))
      expect(me.wearing.length).toBe(3)
      expect(me.wearing[0].name).toBe('Sword')
      expect(me.wearing[1].name).toBe('Nothing yet')
      expect(me.wearing[0].options.map((o) => o.itemId)).toStrictEqual(['it-sword'])
    })
    await it('bag shape ignores quantities', async () => {
      const a = memoryPlayers(ITEMS, held(player({})), 'en', 'en')[0]
      const b = memoryPlayers(ITEMS, held(player({ 'it-potion': 3 })), 'en', 'en')[0]
      expect(memoryBagShape(a)).toBe(memoryBagShape(b))
    })
  })
}
