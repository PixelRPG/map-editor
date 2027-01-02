/**
 * What a hero throws falls into water, in a project that is really played: how far it goes, what
 * sinks and what swims back, and that it is never lost, whatever comes between.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import { FigureLayersComponent, FliesComponent, GameSaveStateComponent } from '../components/index.ts'
import { howAway } from '../services/away-things.ts'
import { standOn } from '../services/carrying.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { carryField, note, pot, stone } from './carry-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { later, SECOND } from './seated-rig.ts'
import { type Field, ME, type Tile, tileOf } from './two-heroes-rig.ts'

type Ground = Partial<Field> & { readonly from?: Tile }
type Make = (id: string, at: Tile) => NonNullable<Field['things']>[number]

/** So many frames till anything that was thrown is where it stays. */
const ALL_OVER = 120
const RAFT = (at: Tile) => ({ id: 'raft', at, components: [{ type: 'collision' }] })
/** It only goes off when somebody gets there. */
const SPOT = (at: Tile) => ({
  id: 'spot',
  at,
  components: [
    { type: 'trigger', on: 'walk-onto' },
    { type: 'actions', actions: [] },
  ],
})

const WOLF = (at: Tile) => ({
  id: 'wolf',
  at,
  components: [
    { type: 'movement', tilesPerSec: 2 },
    { type: 'stats', maxHp: 3 },
    { type: 'hurtbox' },
    { type: 'collision' },
    { type: 'hostile', behaviour: 'stationary', aggroTiles: 1, contactDamage: 0, respawn: false },
  ],
})
/** It would break on the ground, and has something to say. */
const tablet: Make = (id, at) => pot(id, at, { type: 'dialogue', lines: ['Mind the geese'] })

/** Somebody at (3, 5) with a thing over the head looks along their row, in which all is water from column 5 on. */
async function thrower(
  { from = [3, 5], things = [], ...ground }: Ground = {},
  make: Make = stone,
  others: string[] = [],
) {
  const wet = ground.ponds ? {} : { waterFrom: 5 }
  const game = await carryField(others, {
    start: [1, 9],
    isDeep: true,
    ...wet,
    ...ground,
    things: [make('thing', [2, 2]), ...things],
  })
  const fell: EngineEventMap[typeof EngineEvent.THING_SPLASHED][] = []
  const broke: string[] = []
  game.engine.events.on(EngineEvent.THING_SPLASHED, (event) => void fell.push(event))
  game.engine.events.on(EngineEvent.THING_BROKE, ({ placementId }) => void broke.push(placementId))
  const take = () => {
    game.stand(ME, [2, 3], 'up')
    if (make === note || make === tablet) game.putDown(ME)
    else game.use(ME)
    expect(game.carried(ME)).toBe('thing')
    game.stand(ME, from, 'right')
  }
  take()
  const world = () => SessionState.get(game.scene(), GameSaveStateComponent)
  return {
    ...game,
    fell,
    broke,
    take,
    at: () => game.tileOfThing('thing'),
    /** Where the water closed over it, `null` = it fell into none. */
    splash: () => (fell[0] ? [fell[0].tileX, fell[0].tileY] : null),
    how: () => howAway(game.scene(), 'thing'),
    apples: () => world()?.players[ME]?.bag.apple ?? 0,
    splashes: () => game.entities().filter(({ name }) => name === 'splash').length,
    /** Till it touches the water, and no longer. */
    fallsIn() {
      for (let i = 0; i < ALL_OVER && fell.length === 0; i++) game.frame()
      expect(fell).toHaveLength(1)
    },
    async comeBack() {
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.frame(2)
      await game.engine.loadMap('room', { keepRuntimeMode: true, spawnOverride: { tileX: 1, tileY: 8 } })
      game.frame(2)
    },
  }
}

/** Where it falls into the water, and where it lies after. */
async function falls(...args: Parameters<typeof thrower>) {
  const game = await thrower(...args)
  game.use(ME)
  game.frame(ALL_OVER)
  return [game.splash()?.join() ?? null, game.at()?.join() ?? null]
}

export default async () => {
  await describe('a thing thrown into water', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }

    await it('goes three tiles in all, whether one can swim there or wade', async () => {
      for (const isDeep of [true, false]) {
        expect(await falls({ isDeep })).toStrictEqual(['6,5', null])
        expect(await falls({ isDeep, from: [4, 5] })).toStrictEqual(['7,5', null])
        expect(await falls({ isDeep, from: [2, 5] })).toStrictEqual(['5,5', null])
        // Too far away.
        expect(await falls({ isDeep, from: [1, 5] })).toStrictEqual([null, '4,5'])
      }
    })

    await it('never lands on the other shore, where nobody may get to', async () => {
      const river = (...columns: number[]) => columns.flatMap((x) => [4, 5, 6].map((y): Tile => [x, y]))
      expect(await falls({ from: [4, 5], ponds: river(5) })).toStrictEqual(['5,5', null])
      expect(await falls({ from: [4, 5], ponds: river(5, 6) })).toStrictEqual(['6,5', null])
      expect(await falls({ from: [3, 5], ponds: river(5) })).toStrictEqual(['5,5', null])
      // And what swims comes back to the side it was thrown from.
      expect(await falls({ from: [3, 5], ponds: river(5) }, note)).toStrictEqual(['5,5', '4,5'])
      const game = await thrower({ from: [3, 5], ponds: river(5) }, note)
      game.use(ME)
      expect([game.at(), game.recorded('thing')]).toStrictEqual([
        [4, 5],
        [4, 5],
      ])
    })

    await it('stays dry on a bridge, and ends before whatever stands in the water, and at the edge', async () => {
      const beside: Tile[] = [3, 4, 5, 6, 7, 8].flatMap((x): Tile[] => [
        [x, 4],
        [x, 6],
      ])
      expect(await falls({ ponds: beside })).toStrictEqual([null, '6,5'])
      expect(await falls({ things: [RAFT([6, 5])] })).toStrictEqual(['5,5', null])
      expect(await falls({ things: [RAFT([5, 5])] })).toStrictEqual([null, '4,5'])
      expect(await falls({ from: [10, 5], waterFrom: 11 })).toStrictEqual(['11,5', null])
      // Only solid things are in its way, not what goes off when somebody walks there.
      expect(await falls({ things: [SPOT([6, 5])] })).toStrictEqual(['6,5', null])
    })

    await it('flies past somebody who swims, and never onto their head', async () => {
      for (const [swims, splash] of [
        [[5, 5], '6,5'],
        [[6, 5], '5,5'],
      ] as const) {
        const game = await thrower({}, stone, [SECOND])
        game.stand(SECOND, swims, 'down')
        game.use(ME)
        game.frame(ALL_OVER)
        expect([game.splash()?.join(), game.hp(SECOND)]).toStrictEqual([splash, 5])
      }
    })

    await it('hits an enemy in the way, as over land, and lies on dry ground then', async () => {
      const game = await thrower({ things: [WOLF([5, 5])] })
      const hits: string[] = []
      game.engine.events.on(EngineEvent.THING_HIT, ({ placementId }) => void hits.push(placementId))
      game.use(ME)
      game.frame(ALL_OVER)
      expect([hits, game.splash(), game.at()]).toStrictEqual([['thing'], null, [4, 5]])
    })

    await it('says Throw at the shore before the press, and the other button still puts it down', async () => {
      const game = await thrower({ from: [4, 5] })
      expect(game.word()).toMatch(/Throw$/)
      game.putDown(ME)
      const at = game.at()
      expect([game.carried(ME), game.splash(), (at?.[0] ?? 9) < 5]).toStrictEqual([null, null, true])
    })

    await it('has no word while it is in the air or in the water, and can be lifted again after', async () => {
      const game = await thrower({ from: [3, 5] }, note)
      game.use(ME)
      // Right in front of them, by the record.
      expect(game.at()).toStrictEqual([4, 5])
      const words = new Set<string | null>()
      for (let i = 0; i < ALL_OVER && game.thing('thing')?.has(FliesComponent); i++) {
        words.add(game.word())
        game.frame()
      }
      expect([...words]).toStrictEqual([null])
      game.frame(30)
      expect(game.word()).toMatch(/Read$/)
      game.putDown(ME)
      expect(game.carried(ME)).toBe('thing')
    })
  })

  await describe('a thing that goes under', async () => {
    if (!DOM_AVAILABLE) return

    await it('is gone for this visit, and at home on the next one', async () => {
      const game = await thrower()
      game.use(ME)
      // Till it is in the water it is on the shore, for a save and a door.
      expect([game.at(), game.recorded('thing')]).toStrictEqual([
        [4, 5],
        [4, 5],
      ])
      game.frame(ALL_OVER)
      expect([game.thing('thing'), game.how(), game.recorded('thing')]).toStrictEqual([null, 'sank', null])
      expect([game.fell, game.splashes()]).toStrictEqual([[{ placementId: 'thing', tileX: 6, tileY: 5 }], 0])
      expect([game.isSolid([4, 5]), game.broke]).toStrictEqual([false, []])
      await game.comeBack()
      expect([game.at(), game.how()]).toStrictEqual([[2, 2], null])
    })

    await it('takes along what is in it, whole, and brings it back', async () => {
      const game = await thrower({}, pot)
      game.use(ME)
      game.frame(ALL_OVER)
      expect([game.thing('thing'), game.thing('drop:thing'), game.broke]).toStrictEqual([null, null, []])
      await game.comeBack()
      game.take()
      game.stand(ME, [1, 7], 'right')
      game.use(ME)
      game.frame(ALL_OVER)
      const [x, y] = game.tileOfThing('drop:thing') ?? [0, 0]
      game.step(ME, [x, y])
      game.frame(2)
      expect([game.broke, game.apples()]).toStrictEqual([['thing'], 1])
    })

    await it('is in a save of any moment: on the shore while it flies, and at home after', async () => {
      const game = await thrower()
      game.use(ME)
      const inAir = await game.save()
      game.fallsIn()
      game.frame()
      const sinking = await game.save()
      game.frame(ALL_OVER)
      const after = await game.save()
      for (const [file, tile] of [
        [inAir, '4,5'],
        [sinking, '2,2'],
        [after, '2,2'],
      ] as const) {
        await game.load(file)
        game.frame(2)
        expect([game.at()?.join(), game.splashes(), game.how()]).toStrictEqual([tile, 0, null])
        expect(game.thing('thing')?.graphics.isVisible).toBe(true)
      }
    })

    await it('is there again for who leaves the map while it flies or sinks', async () => {
      for (const isInWater of [false, true]) {
        const game = await thrower()
        game.use(ME)
        if (isInWater) {
          game.fallsIn()
          game.frame(3)
        }
        await game.comeBack()
        expect([isInWater, game.at(), game.splashes()]).toStrictEqual([isInWater, isInWater ? [2, 2] : [4, 5], 0])
        expect(game.thing('thing')?.graphics.isVisible).toBe(true)
      }
    })

    await it('is there again as soon as somebody builds on, and no splash is left', async () => {
      for (const make of [stone, note]) {
        const game = await thrower({}, make)
        game.use(ME)
        game.fallsIn()
        game.frame(3)
        expect(game.splashes()).toBe(1)
        game.engine.setRuntimeMode(false)
        game.frame(2)
        expect([game.at(), game.splashes(), game.how()]).toStrictEqual([[2, 2], 0, null])
        const thing = game.thing('thing')
        expect([thing?.graphics.isVisible, thing?.get(FigureLayersComponent)?.move ?? null]).toStrictEqual([true, null])
      }
    })

    await it('lies on the ground where somebody has painted the water away while it flew', async () => {
      const game = await thrower({ canPaint: true })
      game.use(ME)
      for (const x of [5, 6, 7]) game.engine.paintTileAt('ground', x, 5, 1)
      game.frame(ALL_OVER)
      expect([game.how(), game.thing('thing')?.graphics.isVisible]).toStrictEqual([null, true])
      expect(game.at()).toStrictEqual([6, 5])
    })

    await it('does not wait for another one that was thrown a moment before', async () => {
      const game = await thrower({ things: [stone('other', [2, 8])] }, stone, [SECOND])
      game.stand(SECOND, [1, 8], 'right')
      game.use(SECOND)
      game.stand(SECOND, [4, 8], 'right')
      game.use(ME)
      game.frame(6)
      game.use(SECOND)
      game.frame(ALL_OVER)
      expect(game.fell.map(({ placementId, tileX, tileY }) => [placementId, tileX, tileY])).toStrictEqual([
        ['thing', 6, 5],
        ['other', 7, 8],
      ])
      expect([game.thing('thing'), game.thing('other'), game.splashes()]).toStrictEqual([null, null, 0])
    })
  })

  await describe('a sign that swims back', async () => {
    if (!DOM_AVAILABLE) return

    await it('lies on the shore again, where one can read it', async () => {
      const game = await thrower({}, note)
      game.use(ME)
      game.fallsIn()
      game.frame(5)
      // One sees it in the water and not on the shore.
      expect(game.thing('thing')?.graphics.isVisible).toBe(false)
      game.frame(ALL_OVER)
      expect([game.at(), game.how(), game.thing('thing')?.graphics.isVisible]).toStrictEqual([[4, 5], null, true])
      expect([game.recorded('thing'), game.splashes()]).toStrictEqual([[4, 5], 0])
    })

    await it('is on its tile at once when somebody else has seen it hit an enemy', async () => {
      const game = await thrower({}, note)
      game.use(ME)
      game.fallsIn()
      const hit = { playerId: ME, placementId: 'thing', target: { placementId: 'wolf' }, hit: 'heart' } as const
      game.engine.mapEvents?.emit(EngineEvent.THING_HIT, hit)
      expect([game.thing('thing')?.graphics.isVisible, game.at()]).toStrictEqual([true, [4, 5]])
    })

    await it('hits nobody who wades there while it swims, and does not break', async () => {
      const game = await thrower({ isDeep: false, things: [WOLF([9, 1])] }, tablet)
      const hits: string[] = []
      game.engine.events.on(EngineEvent.THING_HIT, ({ placementId }) => void hits.push(placementId))
      game.use(ME)
      game.fallsIn()
      game.frame()
      const wolf = game.thing('wolf') as Actor
      standOn(game.scene().mapResource, wolf, { tileX: 6, tileY: 5 }, 'ground')
      game.frame(5)
      expect(tileOf(wolf)).toStrictEqual([6, 5])
      game.frame(ALL_OVER)
      expect([hits, game.broke, game.at()]).toStrictEqual([[], [], [4, 5]])
    })

    await it('comes ashore beside whoever stands there meanwhile, and beside another thing', async () => {
      const landsBeside = async (taken: (game: Awaited<ReturnType<typeof thrower>>) => void) => {
        const game = await thrower({ things: [stone('other', [1, 1])] }, note, [SECOND])
        game.use(ME)
        game.fallsIn()
        taken(game)
        game.frame(ALL_OVER)
        const at = game.at() ?? [99, 99]
        expect(at.join() === '4,5').toBe(false)
        expect([at[0] < 5, Math.abs(at[0] - 3) + Math.abs(at[1] - 5)]).toStrictEqual([true, 1])
        expect([game.recorded('thing'), game.thing('thing')?.graphics.isVisible]).toStrictEqual([at, true])
        return game
      }
      const stood = await landsBeside((game) => game.put(SECOND, [4, 5]))
      expect(stood.places()[1]).toStrictEqual([4, 5])
      const lies = await landsBeside((game) => {
        standOn(game.scene().mapResource, game.thing('other') as Actor, { tileX: 4, tileY: 5 }, 'ground')
      })
      expect(lies.tileOfThing('other')).toStrictEqual([4, 5])
    })

    await it('is on the shore for who saves, loads or leaves the map while it swims', async () => {
      const game = await thrower({}, note)
      game.use(ME)
      game.fallsIn()
      game.frame(5)
      const file = await game.save()
      await later()
      await game.comeBack()
      expect([game.at(), game.splashes()]).toStrictEqual([[4, 5], 0])
      await game.load(file)
      game.frame(2)
      expect([game.at(), game.thing('thing')?.graphics.isVisible]).toStrictEqual([[4, 5], true])
    })
  })
}
