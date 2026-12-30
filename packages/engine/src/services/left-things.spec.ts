import { describe, expect, it } from '@gjsify/unit'
import { emptyPlayerRecord, type LeftThings, migrateSaveRecord } from '../format/save-record.ts'
import { dice } from '../play-line/made-up-line.fixture.ts'
import type { LeftThingsNews } from '../types/left-things.ts'
import { type Belongings, carryOut, planGivingBack, planLeaving } from './left-things.ts'
import { leftThingsWords } from './left-things-words.ts'

const STACKS: Readonly<Record<string, number>> = { apple: 99, can: 1, boots: 5 }
const stackOf = (itemId: string) => STACKS[itemId]
const has = (bag: Record<string, number>, gold = 0, equipped: Belongings['equipped'] = {}): Belongings => ({
  bag,
  gold,
  equipped,
})

function leave(from: Belongings, to: Belongings): boolean {
  const plan = planLeaving(from, to, stackOf)
  if (!plan) return false
  carryOut(from, to, plan.moves)
  from.leftThings = plan.owed ?? undefined
  return true
}

function comeBack(to: Belongings, from: Belongings): boolean | null {
  const plan = planGivingBack(from, to, stackOf)
  if (!plan) return null
  carryOut(from, to, plan.moves)
  to.leftThings = undefined
  return plan.isLess
}

const ITEMS = ['apple', 'can', 'boots', 'rope'].map((id) => ({
  id,
  name: id === 'can' ? { en: 'Can', de: 'Kanne' } : id,
  kind: 'thing' as const,
}))
const words = (news: Partial<LeftThingsNews>) =>
  Object.values(leftThingsWords({ way: 'over', number: 2, gold: 0, items: [], ...news }, ITEMS))
const some = (...ids: string[]) => ids.map((itemId, i) => ({ itemId, qty: i + 1 }))

export default async () => {
  await describe('what somebody who stops leaves to the others', async () => {
    await it('is all of it, and all of it comes back', async () => {
      const [ben, me] = [has({ apple: 3, can: 1 }, 7, { hand: 'can' }), has({ apple: 2 }, 1)]
      expect(leave(ben, me)).toBe(true)
      expect([ben.bag, ben.gold, me.bag, me.gold]).toStrictEqual([{}, 0, { apple: 5, can: 1 }, 8])
      expect(ben.leftThings).toStrictEqual({ bag: { apple: 3, can: 1 }, gold: 7, equipped: { hand: 'can' } })
      expect(comeBack(ben, me)).toBe(false)
      expect([ben.bag, ben.gold, me.bag, me.gold]).toStrictEqual([{ apple: 3, can: 1 }, 7, { apple: 2 }, 1])
    })

    await it('is nothing where there is nothing, and asks for nothing back', async () => {
      const [ben, me] = [has({}), has({ apple: 1 }, 5)]
      expect([leave(ben, me), comeBack(ben, me)]).toStrictEqual([false, null])
    })

    await it('stays with them where the other bag is full, still in use, until there is room', async () => {
      const [ben, me] = [has({ can: 1, boots: 4 }, 0, { hand: 'can', body: 'boots' }), has({ can: 1, boots: 3 })]
      leave(ben, me)
      expect([ben.bag, me.bag]).toStrictEqual([
        { can: 1, boots: 2 },
        { can: 1, boots: 5 },
      ])
      expect(ben.leftThings?.equipped).toStrictEqual({})
      expect(leave(ben, me)).toBe(false)
      me.bag = { boots: 1 }
      leave(ben, me)
      expect([ben.bag, me.bag, ben.leftThings]).toStrictEqual([
        {},
        { can: 1, boots: 3 },
        { bag: { boots: 4, can: 1 }, gold: 0, equipped: { hand: 'can', body: 'boots' } },
      ])
    })

    await it('leaves alone what is no item of the game any more', async () => {
      const [ben, me] = [has({ gone: 2 }), has({})]
      expect([leave(ben, me), ben.bag]).toStrictEqual([false, { gone: 2 }])
    })

    await it('comes back as far as it is still there, and says when it is less', async () => {
      const [ben, me] = [has({ apple: 5, can: 1 }, 10), has({ apple: 1 }, 2)]
      leave(ben, me)
      Object.assign(me, { bag: { apple: 4 }, gold: 3 })
      expect(comeBack(ben, me)).toBe(true)
      expect([ben.bag, ben.gold, me.bag, me.gold]).toStrictEqual([{ apple: 4 }, 3, {}, 0])
      expect(comeBack(ben, me)).toBe(null)
    })

    await it('is never there twice, whoever stops, sells, finds and comes back in whatever order', async () => {
      for (let seed = 1; seed <= 300; seed++) {
        const roll = dice(seed)
        const pick = <T>(list: readonly T[]) => list[Math.floor(roll() * list.length)]
        const [me, ...others] = [0, 1, 2].map(() => has({}))
        const plays = new Set(others)
        const count: Record<string, number> = { apple: 0, can: 0, boots: 0, gold: 0 }
        for (let step = 0; step < 60; step++) {
          const who = pick([me, ...plays])
          const id = pick(Object.keys(STACKS))
          const other = pick(others)
          const deed = Math.floor(roll() * 4)
          if (deed === 0 && (who.bag[id] ?? 0) < STACKS[id]) {
            who.bag[id] = (who.bag[id] ?? 0) + 1
            who.gold += 2
            count[id]++
            count.gold += 2
          } else if (deed === 1 && who.bag[id]) {
            if (who.bag[id] === 1) delete who.bag[id]
            else who.bag[id]--
            count[id]--
          } else if (deed === 2) plays.delete(other)
          else if (deed === 3) plays.add(other)
          for (const one of others) if (plays.has(one)) comeBack(one, me)
          for (const one of others) if (!plays.has(one)) leave(one, me)
          const all = [me, ...others]
          const now = Object.fromEntries(
            Object.keys(STACKS).map((i) => [i, all.reduce((n, a) => n + (a.bag[i] ?? 0), 0)]),
          )
          expect([seed, step, { ...now, gold: all.reduce((n, a) => n + a.gold, 0) }]).toStrictEqual([seed, step, count])
          expect(all.every(({ bag }) => Object.entries(bag).every(([i, n]) => n > 0 && n <= STACKS[i]))).toBe(true)
        }
      }
    })

    await it('is kept in a save, with whatever a newer build wrote beside it, and nonsense in it is left out', async () => {
      const left = { bag: { apple: 2, pear: -1 }, gold: 'much', equipped: { hand: 'can' }, note: 'hers' }
      const { players } = migrateSaveRecord({
        schemaVersion: 2,
        players: { ben: { ...emptyPlayerRecord(), leftThings: left }, me: emptyPlayerRecord() },
      })
      const kept = players.ben.leftThings as LeftThings & { note?: string }
      expect(kept).toStrictEqual({ bag: { apple: 2 }, gold: 0, equipped: { hand: 'can' }, note: 'hers' })
      expect('leftThings' in players.me).toBe(false)
    })
  })

  await describe('the line about it', async () => {
    await it('names what somebody gives, and to whom where several play on', async () => {
      expect(words({ gold: 7, items: some('can') })).toStrictEqual([
        'Player 2 gives you: 7 coins, “Can”',
        'Nummer 2 gibt dir: 7 Münzen, „Kanne“',
      ])
      expect(words({ to: 1, items: some('can', 'rope') })).toStrictEqual([
        'Player 2 gives player 1: “Can”, 2 × “rope”',
        'Nummer 2 gibt Nummer 1: „Kanne“, 2 × „rope“',
      ])
    })

    await it('stays short, however much it is', async () => {
      const [four, five] = [some('can', 'rope', 'apple'), some('can', 'rope', 'apple', 'boots')]
      expect(words({ gold: 1, items: four })[1]).toBe('Nummer 2 gibt dir: 1 Münze, „Kanne“, 2 × „rope“, 3 × „apple“')
      expect(words({ gold: 1, items: five })).toStrictEqual([
        'Player 2 gives you: 1 coin, “Can”, 2 × “rope” and 2 more things',
        'Nummer 2 gibt dir: 1 Münze, „Kanne“, 2 × „rope“ und noch 2 Sachen',
      ])
    })

    await it('says what comes back, that some of it is gone, and that all of it is', async () => {
      const back = { way: 'back', gold: 2 } as const
      expect(words(back)).toStrictEqual(['Player 2 gets back: 2 coins', 'Nummer 2 bekommt zurück: 2 Münzen'])
      expect(words({ ...back, isLess: true })).toStrictEqual([
        'Player 2 gets back: 2 coins. The rest is gone',
        'Nummer 2 bekommt zurück: 2 Münzen. Der Rest ist weg',
      ])
      expect(words({ way: 'back', isLess: true })).toStrictEqual([
        "Player 2's things are all gone",
        'Die Sachen von Nummer 2 sind alle weg',
      ])
    })
  })
}
