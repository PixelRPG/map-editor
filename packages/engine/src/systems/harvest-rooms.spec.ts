/**
 * The bakery, its cellar and the town hall of "Runaway Harvest" on their real files:
 * nobody has to go there, and whoever does finds something to do in each. What holds
 * for every map of the game is in `harvest.spec.ts`.
 */

import { describe, expect, it } from '@gjsify/unit'

import type { Scene } from 'excalibur'

import { GameSaveStateComponent } from '../components/index.ts'
import { twoDevices } from '../play-line/two-devices.fixture.ts'
import { GAME, type Game } from '../utils/harvest-game.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, playthrough } from '../utils/shipped-game.fixture.ts'

const SHAPES = ['crown', 'heart', 'star'] as const
const HELLO = 'Good morning! I bake a very big bread for the feast.'
const ASKED = 'But what shall it look like?'
const BAKED = 'My bread is ready! Look, there on the table. Careful, it is hot!'
const SNORE = 'Tick … chrrr … tock … chrrr …'

const flagsOf = (game: Game) => game.here.save()?.world.flags ?? {}
const equipped = (game: Game) => game.here.save()?.players.me?.equipped

/** The tiles of this map that have footprints, the oldest first. */
function printsIn(scene: Scene): string[] {
  const store = SessionState.get(scene, GameSaveStateComponent)
  const here = store?.players.me?.mapId
  return (store?.traces.lying ?? [])
    .filter(({ mapId }) => mapId === here)
    .map(({ tileX, tileY }) => `${tileX},${tileY}`)
}

/** On `mapId`, in front of the square's own door to it. */
async function enter(mapId: 'bakery' | 'bakery-cellar' | 'town-hall', locale = 'en'): Promise<Game> {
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

    await it('has flour on the floor that says nothing: one sees the steps', async () => {
      const game = await enter('bakery')
      const [x, y] = game.here.tileOfThing('p-flour-floor')
      await game.walkOnto(x, y)
      await game.walkOnto(x, y + 1)
      await game.walkOnto(x - 1, y + 1)
      game.here.settle()
      expect([printsIn(game.here.scene), game.here.said]).toStrictEqual([['6,6'], []])
      game.here.dispose()
    })

    await it('has a white footprint on each tile one leaves after the flour, as far as the flour goes', async () => {
      const game = await enter('bakery')
      const prints = () => printsIn(game.here.scene)
      await game.walkOnto(7, 4)
      expect(prints()).toStrictEqual([])
      for (const [x, y] of [
        [6, 5],
        [6, 6],
        [5, 6],
        [5, 5],
      ])
        await game.walkOnto(x, y)
      game.here.settle()
      expect(prints()).toStrictEqual(['6,6', '5,6'])
      // They go on before the door, and then the shoes are clean.
      await game.go('village')
      const outside = game.here.tileOf()
      await game.walkOnto(23, 12)
      await game.walkOnto(18, 12)
      const left = prints()
      expect([left[0], left.length > 2, left.length < 8]).toStrictEqual([
        `${outside.tileX},${outside.tileY}`,
        true,
        true,
      ])
      await game.go('bakery')
      expect(prints()).toContain('6,6')
      expect(prints()).toContain('5,6')
      // Out of the flour once more: the prints begin anew.
      await game.walkOnto(6, 5)
      await game.walkOnto(6, 6)
      await game.walkOnto(5, 6)
      game.here.settle()
      expect(prints().at(-1)).toBe('6,6')
      // Somebody swept meanwhile.
      await game.saveAndLoad()
      expect(prints()).toStrictEqual([])
      game.here.dispose()
    })

    await it('opens a game that was saved when the footprints were things on the floor', async () => {
      const game = await enter('bakery')
      await game.saveAndLoad(({ world }) => {
        for (const id of ['p-white-steps-6-4', 'p-white-steps-6-6']) world.things[id] = { 'white-steps': true }
        world.flags['flour-steps'] = 3
      })
      expect(printsIn(game.here.scene)).toStrictEqual([])
      for (const [x, y] of [
        [6, 5],
        [6, 6],
        [5, 6],
      ])
        await game.walkOnto(x, y)
      game.here.settle()
      expect(printsIn(game.here.scene).at(-1)).toBe('6,6')
      await game.go('village')
      game.here.dispose()
    })

    await it('shows a guest the same footprints, also one who comes later', async () => {
      const game = await enter('bakery')
      const rig = await twoDevices(GAME, { mapId: 'bakery', record: game.here.saveFile(), at: { x: 7, y: 4 } })
      const early = rig.device()
      early.join()
      for (const [x, y] of [
        [6, 5],
        [6, 6],
        [5, 6],
      ])
        await rig.played.walkOnto(x, y)
      rig.played.here.settle()
      rig.rest()
      const late = rig.device()
      late.join()
      rig.rest()
      const seen = [rig.scene, early.stage?.scene, late.stage?.scene].map((scene) => scene && printsIn(scene))
      expect(seen).toStrictEqual(Array(3).fill(['6,6']))
      for (const one of [early, late]) rig.drop(one)
      for (const one of [rig.played, game]) one.here.dispose()
    })

    await it('has the bread one wished for on the table, once the cake is done and one comes in again', async () => {
      for (const shape of [...SHAPES, null]) {
        const game = await enter('bakery')
        const breads = () => SHAPES.filter((one) => game.here.isThere(`p-bread-${one}-1`))
        if (shape) game.talk('baker', shape, 'bag-close-0')
        await game.go('village')
        await game.go('bakery')
        expect(breads()).toStrictEqual([])
        game.here.remember({ 'cake-begun': true, 'feast-cake-done': true })
        // Nothing appears before one's eyes.
        expect(breads()).toStrictEqual([])
        await game.go('village')
        await game.go('bakery')
        expect(breads()).toStrictEqual(shape ? [shape] : [])
        if (shape) expect(game.talk('baker')).toStrictEqual([BAKED])
        await game.saveAndLoad()
        expect(breads()).toStrictEqual(shape ? [shape] : [])
        game.here.remember({ 'feast-on': true })
        expect(breads()).toStrictEqual([])
        game.here.dispose()
      }
    })

    await it('has a slide into the cellar, from both its sides, where two cookies came down first', async () => {
      for (const side of ['p-slide-left', 'p-slide-right']) {
        const game = await enter('bakery')
        game.talk(side, 'no')
        expect(game.here.door()).toBe(null)
        game.talk(side, 'yes')
        const { targetMapId: mapId, targetTileX: x, targetTileY: y } = game.here.door() ?? {}
        expect([mapId, x, y]).toStrictEqual(['bakery-cellar', 2, 3])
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

  await describe('Runaway Harvest: the cellar of the bakery', async () => {
    await it('has steps beside the bakery, down and up again, and its cookies only once', async () => {
      const game = await enter('bakery-cellar')
      expect(game.talk('p-slide-end-1')).toStrictEqual(['Down only! Up here I bake!'])
      expect(game.talk('p-flour-sacks-1')).toStrictEqual(['Flour sacks. One of them has just sneezed.'])
      game.take('p-two-cookies')
      for (const steps of ['p-steps-up-1', 'p-steps-up-2']) {
        const [x, y] = game.here.tileOfThing(steps)
        game.here.walkTo((tx, ty) => tx === x && ty === y)
        const { targetMapId, targetTileX, targetTileY } = game.here.door() ?? {}
        expect([targetMapId, targetTileX, targetTileY]).toStrictEqual(['village', 25, 10])
        await game.go('village')
        const [doorX, doorY] = game.here.tileOfThing('p-cellar-way-down')
        expect([doorX, doorY]).toStrictEqual([25, 9])
        await game.go('bakery-cellar')
      }
      await game.saveAndLoad()
      expect([game.here.isThere('p-two-cookies'), game.here.bag()]).toStrictEqual([false, { cookie: 2 }])
      game.here.dispose()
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
      // The one on the roof goes again, too, and at the feast it is later.
      const roof = ['0-0', '1-0', '0-1', '1-1'].map((at) => `p-roof-clock-${at}`)
      const late = roof.map(game.here.pictureOf)
      expect(late.every((picture) => typeof picture === 'number')).toBe(true)
      await game.saveAndLoad()
      expect(roof.map(game.here.pictureOf)).toStrictEqual(late)
      game.here.remember({ 'feast-on': true, 'feast-seen': true })
      game.here.frame(3)
      expect(roof.map(game.here.pictureOf)).toStrictEqual(late.map((picture) => Number(picture) + 2))
      game.here.remember({ 'feast-on': false, 'feast-seen': false })
      game.here.frame(3)
      await game.go('town-hall')
      await game.saveAndLoad()
      expect(game.here.save()?.world.mapMood?.['town-hall']).toBe('clear')
      expect(['p-potato', 'p-guard-potato', 'p-cobweb'].filter(game.here.isThere)).toStrictEqual([])
      expect(game.talk('p-clock-awake-2')).toStrictEqual(['Tick, tock! I will tell you when it is time for cake.'])
      game.here.dispose()
    })
  })

  await describe('Runaway Harvest: a game saved where the slide came out before', async () => {
    await it('opens there and goes on', async () => {
      const game = await enter('town-hall')
      const record = game.here.saveFile()
      for (const at of [
        { x: 9, y: 3 },
        { x: 10, y: 3 },
      ]) {
        const later = await playthrough(GAME, { mapId: 'town-hall', record, at })
        expect(later.here.isThere('p-two-cookies')).toBe(false)
        await later.go('village')
        later.here.dispose()
      }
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
