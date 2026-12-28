/**
 * The bakery and the town hall of "Runaway Harvest" on their real files: nobody
 * has to go there, and whoever does finds something to do in both. What holds
 * for every map of the game is in `harvest.spec.ts`.
 */

import { describe, expect, it } from '@gjsify/unit'

import { GAME, type Game } from '../utils/harvest-game.fixture.ts'
import { DOM_AVAILABLE, playthrough } from '../utils/shipped-game.fixture.ts'

const SHAPES = ['crown', 'heart', 'star'] as const
const HELLO = 'Good morning! I bake a very big bread for the feast.'
const ASKED = 'But what shall it look like?'
const SNORE = 'Tick … chrrr … tock … chrrr …'

const flagsOf = (game: Game) => game.here.save()?.world.flags ?? {}
const equipped = (game: Game) => game.here.save()?.players.me?.equipped

/** On `mapId`, in front of the square's own door to it. */
async function enter(mapId: 'bakery' | 'town-hall', locale = 'en'): Promise<Game> {
  const game = await playthrough(GAME, { locale })
  await game.go('village')
  await game.go(mapId)
  return game
}

/** The watering can in the hand, as the glasshouse gives it. */
const withCan = (game: Game) =>
  game.saveAndLoad(({ players, world }) => {
    players.me.bag = { ...players.me.bag, 'watering-can': 1 }
    players.me.equipped = { ...players.me.equipped, hand: 'watering-can' }
    world.flags['can-found'] = true
  })

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('Runaway Harvest: the bakery', async () => {
    await it('asks until somebody has an idea, and gives the apron once', async () => {
      const game = await enter('bakery')
      expect(game.talk('baker', 'later')).toStrictEqual([HELLO, ASKED, 'Good ideas are like dough. They need time.'])
      expect(game.here.bag()?.apron).toBe(undefined)
      // The hello is said once, and the bag opens by itself.
      const said = game.talk('baker', 'heart', 'bag-close-0')
      expect([said[1].startsWith('A heart!'), game.here.bag()]).toStrictEqual([true, { apron: 1 }])
      expect([equipped(game)?.body, game.here.hearts()]).toStrictEqual(['apron', 4])
      await game.saveAndLoad()
      expect(game.talk('baker')).toStrictEqual(['Psst! The dough has to rest. It lies under a warm blanket.'])
      expect([equipped(game)?.body, game.here.hearts()]).toStrictEqual(['apron', 4])
      game.here.dispose()
    })

    await it('has flour on the floor that tells of the steps when one leaves it, not before, and once', async () => {
      const game = await enter('bakery')
      const [x, y] = game.here.tileOfThing('p-flour-floor')
      const stepTo = (tx: number, ty: number) => {
        game.here.walkTo((ax, ay) => ax === tx && ay === ty)
        game.here.settle()
        return game.here.said.length
      }
      expect([stepTo(x, y), stepTo(x, y - 1), stepTo(x, y), stepTo(x, y - 1)]).toStrictEqual([0, 1, 1, 1])
      game.here.dispose()
    })

    await it('has a slide to the town hall, from both its sides, where two cookies came down first', async () => {
      for (const side of ['p-slide-left', 'p-slide-right']) {
        const game = await enter('bakery')
        game.talk(side, 'no')
        expect(game.here.door()).toBe(null)
        game.talk(side, 'yes')
        const { targetMapId: mapId, targetTileX: x, targetTileY: y } = game.here.door() ?? {}
        expect([mapId, x, y]).toStrictEqual(['town-hall', 9, 3])
        const below = await playthrough(GAME, {
          mapId,
          record: game.here.saveFile(),
          at: { x: Number(x), y: Number(y) },
        })
        below.take('p-two-cookies')
        expect(below.here.bag()).toStrictEqual({ cookie: 2 })
        await below.go('village')
        for (const one of [game, below]) one.here.dispose()
      }
    })
  })

  await describe('Runaway Harvest: the town hall', async () => {
    await it('has a potato that only talks while nobody has the watering can, and knows who sends one', async () => {
      const game = await enter('town-hall')
      expect(['p-potato', 'p-guard-potato'].filter(game.here.isThere)).toStrictEqual(['p-potato'])
      expect(game.talk('p-clock-asleep-2')[0]).toBe(SNORE)
      const unknown = game.talk('p-potato')
      await game.go('village')
      game.talk('mayor', 'not-yet')
      await game.go('town-hall')
      const sent = game.talk('p-potato')
      expect([unknown[0] === sent[0], unknown[1] === sent[1], game.here.hearts()]).toStrictEqual([false, true, 3])
      game.here.dispose()
    })

    await it('has the potato tickled awake, the clock wound up and the light come in, for good', async () => {
      const game = await enter('town-hall')
      await withCan(game)
      const [x, y] = game.here.tileOfThing('p-guard-potato')
      const { hurt } = game.here.beat('guard-potato')
      expect(hurt < 3).toBe(true)
      expect([game.here.bag()?.['clock-key'], game.here.isThere('p-potato-home')]).toStrictEqual([1, true])
      // It drops a cookie where it sat.
      const cookies = () => game.here.bag()?.cookie ?? 0
      const before = cookies()
      game.here.walkTo((tx, ty) => tx === x && ty === y)
      game.here.settle()
      expect(cookies()).toBe(before + 1)

      expect(game.talk('p-clock-asleep-2').at(-1)).toBe('Ding! Dong! Good morning! Have I missed the feast?')
      expect([game.here.bag()?.['clock-key'], flagsOf(game)['clock-awake']]).toStrictEqual([undefined, true])
      await game.go('village')
      await game.go('town-hall')
      await game.saveAndLoad()
      expect(game.here.save()?.world.mapMood?.['town-hall']).toBe('clear')
      expect(['p-potato', 'p-guard-potato', 'p-cobweb'].filter(game.here.isThere)).toStrictEqual([])
      expect(game.talk('p-clock-awake-2')).toStrictEqual(['Tick, tock! I will tell you when it is time for cake.'])
      game.here.dispose()
    })
  })

  await describe('Runaway Harvest: what the feast has from the two rooms', async () => {
    const feast = { 'feast-on': true, 'feast-seen': true }

    await it('has the bread on the table that the hero wished for, and the baker says so', async () => {
      const heard: string[] = []
      for (const shape of [...SHAPES, null]) {
        for (const locale of ['en', 'de']) {
          const game = await enter('bakery', locale)
          if (shape) game.talk('baker', shape, 'bag-close-0')
          game.here.remember(feast)
          await game.go('village')
          const breads = SHAPES.filter((one) => game.here.isThere(`p-feast-bread-${one}`))
          expect(breads).toStrictEqual(shape ? [shape] : [])
          heard.push(game.talk('p-feast-baker').join(' '))
          game.here.dispose()
        }
      }
      expect(new Set(heard).size).toBe(8)
    })

    await it('has the potato and the clock only for whoever woke them', async () => {
      for (const isAwake of [false, true]) {
        const game = await enter('town-hall')
        game.here.remember({ ...feast, 'potato-awake': isAwake, 'clock-awake': isAwake })
        expect(game.here.isThere('p-potato-home')).toBe(false)
        await game.go('village')
        expect(game.here.isThere('p-feast-potato')).toBe(isAwake)
        expect(game.talk('p-feast-mayor')[0].startsWith('Do you hear that? My clock')).toBe(isAwake)
        game.here.dispose()
      }
    })
  })
}
