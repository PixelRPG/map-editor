/**
 * What a hero throws meets an enemy, in a project that is really played: whom it hits and what they
 * feel, and that the thing, or what was in it, still lies where one gets to it.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import {
  CompanionComponent,
  FigureLayersComponent,
  FliesComponent,
  GameSaveStateComponent,
  HudStateComponent,
  KnockbackComponent,
  SeesStarsComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { carriedBy } from '../services/carrying.ts'
import { groundFor } from '../services/set-down.ts'
import { throwGoal } from '../services/throw-way.ts'
import { ACTION_PROMPT_SLOT } from '../systems/action-prompt.system.ts'
import { STARS_MS } from '../systems/thrown-hit.system.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { carryField, pot, stone } from './carry-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND } from './seated-rig.ts'
import { type Field, ME, type Tile, tileOf } from './two-heroes-rig.ts'

const TILE = 16
const FRAME_MS = 16
const STARS_FRAMES = Math.ceil(STARS_MS / FRAME_MS)
const at = ([x, y]: Tile) => ({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE })

type Thing = NonNullable<Field['things']>[number]
interface Enemy {
  readonly at?: Tile
  readonly hearts?: number
  readonly hostile?: object
  readonly more?: readonly object[]
}
const wolf = ({ at: tile = [5, 5], hearts = 3, hostile = {}, more = [{ type: 'hurtbox' }] }: Enemy = {}) => ({
  id: 'wolf',
  at: tile,
  components: [
    { type: 'movement', tilesPerSec: 2 },
    { type: 'stats', maxHp: hearts },
    { type: 'collision' },
    { type: 'hostile', behaviour: 'stationary', aggroTiles: 9, contactDamage: 1, respawn: false, ...hostile },
    ...more,
  ],
})
const hitting = (hit: string) => {
  const thing = stone('stone', [2, 4])
  return { ...thing, components: [...thing.components.slice(0, 2), { type: 'carriable', hit }] }
}

/** Somebody at (2, 5) who looks to the right with a thing over the head, and a wolf three tiles away. */
async function aiming({
  thing = stone('stone', [2, 4]) as Thing,
  enemy = {} as Enemy,
  others = [] as string[],
  things = [] as readonly Thing[],
} = {}) {
  const game = await carryField(others, { start: [8, 9], things: [thing, wolf(enemy), ...things] })
  game.stand(ME, [2, 5], 'up')
  game.use(ME)
  game.stand(ME, [2, 5], 'right')
  game.frame(20)
  const said = { hits: [] as unknown[], beaten: [] as unknown[] }
  game.engine.events.on(EngineEvent.THING_HIT, (event) => void said.hits.push(event))
  game.engine.events.on(EngineEvent.ENTITY_DEFEATED, (event) => void said.beaten.push(event))
  const enemyNow = () => game.thing('wolf') as Actor
  return {
    ...game,
    said,
    wolf: enemyNow,
    hearts: () => enemyNow().get(StatsRuntimeComponent)?.hp,
    seesStars: () => enemyNow().has(SeesStarsComponent),
    apples: () => SessionState.get(game.scene(), GameSaveStateComponent)?.players[ME]?.bag.apple ?? 0,
    /** The wolf is there from now on, as if it had run. */
    put(tile: Tile) {
      Object.assign(enemyNow().pos, at(tile))
      game.frame()
    },
    /** Frames till it has hit somebody or lies on the ground. */
    fly(id = 'stone') {
      let frames = 0
      while (game.thing(id)?.has(FliesComponent) && frames < 60) {
        game.frame()
        frames++
      }
      return frames
    },
  }
}

export default async () => {
  await describe('a thing thrown at an enemy', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }

    await it('takes a heart, leaves it seeing stars, and lies before it', async () => {
      const game = await aiming()
      const { x } = game.wolf().pos
      game.use(ME)
      // From the moment of the throw it is on a tile one gets to, and so is the record.
      const lies = () => [game.tileOfThing('stone'), game.recorded('stone')]
      expect(lies()).toStrictEqual([
        [4, 5],
        [4, 5],
      ])
      expect([game.hearts(), game.seesStars()]).toStrictEqual([3, false])
      game.fly()
      expect(game.said.hits).toStrictEqual([
        { playerId: ME, placementId: 'stone', target: { placementId: 'wolf' }, hit: 'heart' },
      ])
      expect([game.hearts(), game.seesStars(), game.wolf().has(KnockbackComponent)]).toStrictEqual([2, true, false])
      expect(game.wolf().get(FigureLayersComponent)?.layers.stars !== undefined).toBe(true)
      game.frame(40)
      expect([game.wolf().pos.x, ...lies()]).toStrictEqual([x, [4, 5], [4, 5]])
      expect(game.thing('stone')?.get(FigureLayersComponent)).toBeUndefined()
      game.frame(STARS_FRAMES)
      expect([game.seesStars(), game.wolf().get(FigureLayersComponent)]).toStrictEqual([false, undefined])
      game.stand(ME, [3, 5], 'right')
      game.use(ME)
      expect(game.carried(ME)).toBe('stone')
    })

    await it('does what the author chose, and the usual for a choice nobody here knows', async () => {
      for (const [hit, hearts, stars, tile] of [
        ['heart', 2, true, '4,5'],
        ['stars', 3, true, '4,5'],
        ['nothing', 3, false, '4,5'],
        ['a new one', 2, true, '4,5'],
      ] as const) {
        const game = await aiming({ thing: hitting(hit) })
        game.use(ME)
        game.fly()
        expect([hit, game.hearts(), game.seesStars(), `${game.tileOfThing('stone')}`]).toStrictEqual([
          hit,
          hearts,
          stars,
          tile,
        ])
      }
    })

    await it('misses an enemy that steps away in mid flight, and goes on to where it was', async () => {
      for (const isPot of [false, true]) {
        const id = isPot ? 'pot' : 'stone'
        // Not on the tile it comes back to: that one is kept free for it.
        const game = await aiming({ thing: (isPot ? pot : stone)(id, [2, 4]), enemy: { at: [5, 8] } })
        game.put([5, 5])
        game.use(ME)
        game.frame(5)
        expect(game.tileOfThing(id)).toStrictEqual([4, 5])
        game.put([5, 8])
        game.fly(id)
        expect([game.said.hits, game.hearts(), game.seesStars()]).toStrictEqual([[], 3, false])
        // As if nobody had ever been there.
        if (isPot) expect([game.thing(id), game.tileOfThing('drop:pot')]).toStrictEqual([null, [5, 5]])
        else
          expect([game.tileOfThing(id), game.recorded(id)]).toStrictEqual([
            [5, 5],
            [5, 5],
          ])
      }
    })

    await it('hits one that runs into its way, and falls before it and not behind', async () => {
      const game = await aiming({ enemy: { at: [4, 8] } })
      game.use(ME)
      expect(game.tileOfThing('stone')).toStrictEqual([5, 5])
      game.frame(3)
      game.put([4, 5])
      game.fly()
      expect([game.hearts(), `${game.tileOfThing('stone')}`, `${game.recorded('stone')}`]).toStrictEqual([
        2,
        '3,5',
        '3,5',
      ])
    })

    await it('hits one right in front, where there is no tile between, and lies beside whoever threw it', async () => {
      const game = await aiming({ enemy: { at: [3, 5], hostile: { contactDamage: 0 } } })
      expect(game.word()).toBe('Throw')
      game.use(ME)
      game.fly()
      const [x, y] = game.tileOfThing('stone') ?? []
      expect([game.hearts(), Math.abs(x - 2) + Math.abs(y - 5)]).toStrictEqual([2, 1])
      // `null` = where the map has it.
      expect([x, y]).toStrictEqual(game.recorded('stone') ?? [2, 4])
    })

    await it('leaves one that walks beside it alone', async () => {
      const game = await aiming({ enemy: { at: [4, 6] } })
      game.use(ME)
      game.fly()
      expect([game.said.hits, game.hearts(), game.tileOfThing('stone')]).toStrictEqual([[], 3, [5, 5]])
    })

    await it('is seen from close by, too: the word at the thing keeps clear of whoever sees stars', async () => {
      const game = await aiming({ enemy: { at: [4, 5] } })
      const inSight = () => SessionState.get(game.scene(), HudStateComponent)?.about.get(ACTION_PROMPT_SLOT) ?? []
      expect(inSight().includes(game.wolf())).toBe(false)
      game.use(ME)
      game.frame(30)
      expect([game.said.hits.length, game.tileOfThing('stone')?.join(), game.word()]).toStrictEqual([1, '3,5', 'Lift'])
      expect(inSight()[0] === game.thing('stone')).toBe(true)
      expect(inSight().includes(game.wolf())).toBe(true)
    })

    await it('gives time: an enemy that sees stars comes no nearer and hurts nobody, and then it does again', async () => {
      const game = await aiming({ enemy: { at: [5, 5], hostile: { behaviour: 'chase' } } })
      const hearts = game.hp(ME) ?? 0
      // On its way here for as long as they took aim.
      expect(game.wolf().pos.x < at([5, 5]).x).toBe(true)
      game.use(ME)
      game.fly()
      expect(game.seesStars()).toBe(true)
      const [{ x }, [column]] = [game.wolf().pos, tileOf(game.wolf())]
      game.stand(ME, [column, 4], 'down')
      // So near that it would hurt.
      Object.assign(game.heroOf(ME).pos, { x, y: at([column, 5]).y - 10 })
      game.frame(STARS_FRAMES - 20)
      expect([game.seesStars(), game.wolf().pos.x, game.hp(ME)]).toStrictEqual([true, x, hearts])
      game.frame(60)
      expect([game.seesStars(), game.hp(ME)]).toStrictEqual([false, hearts - 1])
    })

    await it('makes one that cannot be hurt see stars all the same', async () => {
      const game = await aiming({ enemy: { more: [] } })
      game.use(ME)
      game.fly()
      expect([game.hearts(), game.seesStars()]).toStrictEqual([3, true])
    })

    await it('beats one with its last heart for whoever threw it', async () => {
      const game = await aiming({ enemy: { hearts: 1 } })
      game.use(ME)
      game.fly()
      game.frame(2)
      expect(game.said.beaten).toStrictEqual([{ who: { placementId: 'wolf' }, playerId: ME }])
      expect([game.thing('wolf'), game.tileOfThing('stone')]).toStrictEqual([null, [4, 5]])
    })

    await it('is not aimed at an enemy that has become a friend', async () => {
      const game = await aiming()
      const home = { mapId: 'room', placementId: 'wolf', entityId: 'wolf' }
      const aims = () => {
        const thing = carriedBy(game.heroOf(ME))
        const from = { tileX: 2, tileY: 5, facing: 'right' } as const
        return thing && throwGoal(groundFor(game.scene(), game.scene().mapResource, thing), from)
      }
      expect(aims()).toStrictEqual({ tileX: 4, tileY: 5, steps: 3, aim: { tileX: 5, tileY: 5 } })
      game.wolf().addComponent(new CompanionComponent(home, 'Wolf', 0, { tileX: 5, tileY: 5 }, ME))
      expect(aims()).toStrictEqual({ tileX: 4, tileY: 5, steps: 2 })
    })
  })

  await describe('a pot thrown at an enemy', async () => {
    if (!DOM_AVAILABLE) return
    const thing = pot('pot', [2, 4])

    await it('breaks at it, and what was in it lies before it, in every save once', async () => {
      const game = await aiming({ thing })
      game.use(ME)
      const files: SaveFile[] = []
      const broke: unknown[] = []
      game.engine.events.on(EngineEvent.THING_BROKE, (event) => void broke.push(event))
      for (let frame = 0; frame < 40; frame++) {
        files.push(await game.save())
        game.frame()
      }
      expect([broke.length, game.said.hits.length, game.hearts()]).toStrictEqual([1, 1, 2])
      expect([game.thing('pot'), game.tileOfThing('drop:pot')]).toStrictEqual([null, [4, 5]])
      game.step(ME, [4, 5])
      game.frame(2)
      files.push(await game.save())
      const found = files.map(({ record }) => {
        const [isGone, apples] = [record.world.removedThings.includes('pot'), record.players[ME]?.bag.apple ?? 0]
        expect(apples).toBe(isGone ? 1 : 0)
        return apples
      })
      expect([found[0], found.at(-1)]).toStrictEqual([0, 1])
      await game.load(files[2])
      expect([game.tileOfThing('pot'), game.tileOfThing('drop:pot'), game.apples()]).toStrictEqual([[4, 5], null, 0])
    })
  })

  await describe('two things thrown at the same enemy at once', async () => {
    if (!DOM_AVAILABLE) return
    const both = async (enemy: Enemy) => {
      const game = await aiming({ enemy: { ...enemy, at: [4, 5] }, others: [SECOND], things: [pot('pot', [6, 4])] })
      game.stand(SECOND, [6, 5], 'up')
      game.use(SECOND)
      game.stand(SECOND, [6, 5], 'left')
      game.frame(20)
      expect([game.carried(ME), game.carried(SECOND)]).toStrictEqual(['stone', 'pot'])
      const press = (playerId: string, x: number, facing: 'left' | 'right') =>
        game.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId, tileX: x, tileY: 5, facing })
      press(ME, 2, 'right')
      press(SECOND, 6, 'left')
      game.frame(60)
      return game
    }

    await it('both hit, and each lies on a tile of its own', async () => {
      const game = await both({})
      expect([game.said.hits.length, game.hearts()]).toStrictEqual([2, 1])
      expect([game.tileOfThing('stone'), game.tileOfThing('drop:pot')]).toStrictEqual([
        [3, 5],
        [5, 5],
      ])
      expect(game.recorded('stone')).toStrictEqual([3, 5])
    })

    await it('beat it once, and nothing of either is lost', async () => {
      const game = await both({ hearts: 1 })
      expect([game.said.beaten.length, game.thing('wolf')]).toStrictEqual([1, null])
      expect([game.tileOfThing('stone') !== null, game.thing('pot')]).toStrictEqual([true, null])
      const inside = game.tileOfThing('drop:pot')
      expect(inside !== null && `${inside}` !== `${game.tileOfThing('stone')}`).toBe(true)
      game.step(ME, [inside?.[0] ?? 0, inside?.[1] ?? 0])
      game.frame(2)
      expect(game.apples()).toBe(1)
    })
  })
}
