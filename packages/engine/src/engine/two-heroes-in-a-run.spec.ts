/**
 * Two heroes in one played scene, and which of them is meant. Each is asked
 * with either hero as the first of the scene: who takes the first is found out.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import {
  FigureComponent,
  GroundEffectComponent,
  HudStateComponent,
  MoveRouteComponent,
  PlayerActorComponent,
  PlayerComponent,
} from '../components/index.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { HEALTH_SLOT } from '../systems/stats.system.ts'
import { ACTION_PROMPT_SLOT } from '../systems/action-prompt.system.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { ANA, ME, twoHeroes } from './two-heroes-rig.ts'

const enemy = (over: Record<string, unknown> = {}, more: readonly unknown[] = []) => [
  { type: 'stats', maxHp: 4 },
  { type: 'hurtbox' },
  { type: 'hostile', behaviour: 'stationary', aggroTiles: 9, contactDamage: 0, respawn: false, dropChance: 0, ...over },
  ...more,
]
const says = (on: string) => [
  { type: 'trigger', on },
  { type: 'actions', actions: [{ id: 'a', type: 'show-text', text: 'Hello' }] },
]
const whose = (actor: Actor) => actor.get(PlayerComponent)?.playerId

export default async () => {
  await describe('two heroes in one scene', async () => {
    if (!DOM_AVAILABLE) return

    for (const anaFirst of [false, true]) {
      const order = anaFirst ? 'mine came second' : 'mine came first'

      await it(`an enemy goes for the nearer one, ${order}`, async () => {
        for (const near of [ME, ANA]) {
          const [close, far] = [
            [5, 8],
            [5, 0],
          ] as const
          const game = await twoHeroes({
            anaFirst,
            me: near === ME ? close : far,
            ana: near === ME ? far : close,
            things: [{ id: 'wolf', at: [5, 5], components: enemy({ behaviour: 'chase' }, [{ type: 'movement' }]) }],
          })
          const from = game.thing('wolf')?.pos.y ?? 0
          game.frame(20)
          expect((game.thing('wolf')?.pos.y ?? 0) > from + 4).toBe(true)
        }
      })

      await it(`an enemy hurts the one it touches, ${order}`, async () => {
        const things = [{ id: 'wolf', at: [8, 5], components: enemy({ contactDamage: 1 }) }] as const
        const hers = await twoHeroes({ anaFirst, me: [2, 2], ana: [8, 5], things })
        hers.frame(3)
        expect([hers.hp(hers.me), hers.hp(hers.ana)]).toStrictEqual([5, 4])
        const mine = await twoHeroes({ anaFirst, me: [8, 5], ana: [2, 2], things })
        mine.frame(3)
        expect([mine.hp(mine.me), mine.hp(mine.ana)]).toStrictEqual([4, 5])
      })

      await it(`my swing goes from my hero and hits no other, ${order}`, async () => {
        const game = await twoHeroes({
          anaFirst,
          me: [5, 5],
          ana: [5, 6],
          things: [{ id: 'wolf', at: [5, 6], components: enemy() }],
        })
        const swung: string[] = []
        game.engine.events.on(EngineEvent.ATTACK_SWUNG, ({ playerId }) => void swung.push(playerId))
        game.swing()
        expect(swung).toStrictEqual([ME])
        expect([game.hp(game.me), game.hp(game.ana)]).toStrictEqual([5, 5])
        expect(game.hp(game.thing('wolf') as Actor)).toBe(3)
      })

      await it(`who struck last gets the experience and is named in the list, ${order}`, async () => {
        for (const by of [ME, ANA]) {
          const game = await twoHeroes({
            anaFirst,
            things: [{ id: 'wolf', at: [5, 5], components: enemy({}, says('defeated')) }],
          })
          const earned: string[] = []
          const named: unknown[] = []
          game.engine.events.on(EngineEvent.EXPERIENCE_GAINED, ({ playerId }) => void earned.push(playerId))
          game.engine.events.on(EngineEvent.TRIGGER_FIRED, ({ playerId }) => void named.push(playerId))
          const who = by === ME ? game.me : game.ana
          game.hit(game.thing('wolf') as Actor, who, 9)
          game.frame(2)
          expect([earned, named]).toStrictEqual([[by], [by]])
        }
      })

      await it(`where nobody struck, the nearest gets the experience, ${order}`, async () => {
        for (const near of [ME, ANA]) {
          const game = await twoHeroes({
            anaFirst,
            me: near === ME ? [5, 7] : [0, 0],
            ana: near === ME ? [0, 0] : [5, 7],
            things: [{ id: 'wolf', at: [5, 5], components: enemy() }],
          })
          const earned: string[] = []
          game.engine.events.on(EngineEvent.EXPERIENCE_GAINED, ({ playerId }) => void earned.push(playerId))
          game.hit(game.thing('wolf') as Actor, undefined, 9)
          expect(earned).toStrictEqual([near])
        }
      })

      await it(`only the defeat of the last one ends the run, ${order}`, async () => {
        const game = await twoHeroes({ anaFirst, getsUp: false })
        let over = 0
        game.engine.events.on(EngineEvent.GAME_OVER, () => void over++)
        const [first, last] = anaFirst ? [game.me, game.ana] : [game.ana, game.me]
        game.hit(first, undefined, 9)
        expect(over).toBe(0)
        game.hit(last, undefined, 9)
        expect(over).toBe(1)
      })

      await it(`what lies there goes into the bag of who steps on it, ${order}`, async () => {
        for (const by of [ME, ANA]) {
          const game = await twoHeroes({
            anaFirst,
            things: [
              {
                id: 'fruit',
                at: [5, 5],
                components: [
                  { type: 'item', itemId: 'apple', qty: 1 },
                  { type: 'trigger', on: 'walk-onto', once: true },
                ],
              },
            ],
          })
          game.step(by, [5, 5])
          game.frame()
          expect([ME, ANA].map((id) => game.player(id)?.bag.apple ?? 0)).toStrictEqual(by === ME ? [1, 0] : [0, 1])
          expect(game.thing('fruit')).toBeUndefined()
        }
      })

      await it(`a potion heals who drinks it, ${order}`, async () => {
        const game = await twoHeroes({ anaFirst })
        for (const hero of [game.me, game.ana]) game.hit(hero, undefined, 3)
        const hearts = () => [game.hp(game.me), game.hp(game.ana)]
        expect(hearts()).toStrictEqual([2, 2])
        game.engine.mapEvents?.emit(EngineEvent.HEAL_REQUESTED, { amount: 1, playerId: ANA })
        expect(hearts()).toStrictEqual([2, 3])
        game.engine.mapEvents?.emit(EngineEvent.HEAL_REQUESTED, { amount: 2, playerId: ME })
        expect(hearts()).toStrictEqual([4, 3])
      })

      await it(`the hearts on the screen are those of both, ${order}`, async () => {
        const game = await twoHeroes({ anaFirst })
        const shown = () => SessionState.get(game.scene(), HudStateComponent)?.values.get(HEALTH_SLOT)
        game.hit(game.ana, undefined, 1)
        const rows = (mine: number, hers: number) => ({
          rows: [
            { number: 1, filled: mine, total: 5 },
            { number: 2, filled: hers, total: 5 },
          ],
        })
        expect(shown()).toStrictEqual(rows(5, 4))
        game.hit(game.me, undefined, 2)
        expect(shown()).toStrictEqual(rows(3, 4))
        expect(game.engine.getRuntimeSnapshot()?.playerTile).toStrictEqual({ x: 2, y: 2 })
      })

      await it(`only who steps into the water swims, ${order}`, async () => {
        const game = await twoHeroes({ anaFirst, waterFrom: 6, me: [1, 1], ana: [2, 5] })
        const swims = () => [game.me, game.ana].filter((hero) => hero.has(GroundEffectComponent)).map(whose)
        game.step(ANA, [8, 5])
        expect(swims()).toStrictEqual([ANA])
        game.step(ME, [8, 1])
        game.step(ANA, [2, 5])
        expect(swims()).toStrictEqual([ME])
        game.engine.setRuntimeMode(false)
        game.frame()
        expect(swims()).toStrictEqual([])
      })

      await it(`a trigger says who stepped on it and who pressed, ${order}`, async () => {
        const game = await twoHeroes({
          anaFirst,
          things: [
            { id: 'plate', at: [5, 5], components: [{ type: 'trigger', on: 'walk-onto' }] },
            { id: 'sign', at: [7, 5], components: [{ type: 'trigger', on: 'action-button' }] },
          ],
        })
        const fired: unknown[] = []
        game.engine.events.on(EngineEvent.TRIGGER_FIRED, ({ by, playerId }) => void fired.push([by, playerId]))
        for (const id of [ANA, ME]) {
          game.step(id, [5, 5])
          game.press(id, [6, 5])
        }
        expect(fired).toStrictEqual([
          ['walk-onto', ANA],
          ['action-button', ANA],
          ['walk-onto', ME],
          ['action-button', ME],
        ])
      })

      await it(`who is spoken to turns to the one who speaks, ${order}`, async () => {
        for (const by of [ME, ANA]) {
          const game = await twoHeroes({
            anaFirst,
            me: [4, 5],
            ana: [6, 5],
            things: [
              {
                id: 'ben',
                at: [5, 5],
                components: [
                  { type: 'npc-route', behavior: 'route' },
                  { type: 'movement', tilesPerSec: 2 },
                  { type: 'collision' },
                  ...says('action-button'),
                ],
              },
            ],
          })
          game.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, {
            playerId: by,
            tileX: by === ME ? 4 : 6,
            tileY: 5,
            facing: by === ME ? 'right' : 'left',
          })
          game.frame(2)
          expect(game.thing('ben')?.get(FigureComponent)?.facing).toBe(by === ME ? 'left' : 'right')
        }
      })

      await it(`each walks as they are asked to, and is remembered where they went, ${order}`, async () => {
        const game = await twoHeroes({ anaFirst, me: [2, 2], ana: [8, 8] })
        const entered: unknown[] = []
        game.engine.events.on(EngineEvent.PLAYER_TILE_CHANGED, ({ playerId, tileX, tileY }) => {
          entered.push([playerId, tileX, tileY])
        })
        game.ask(ANA, { moveX: -1 })
        game.frame(12)
        expect([game.tileOf(game.me), game.tileOf(game.ana)]).toStrictEqual([
          [2, 2],
          [7, 8],
        ])
        game.ask(ANA, { moveX: 0 })
        game.ask(ME, { moveY: 1 })
        game.frame(12)
        expect([game.tileOf(game.me), game.tileOf(game.ana)]).toStrictEqual([
          [2, 3],
          [7, 8],
        ])
        expect(entered).toStrictEqual([
          [ANA, 7, 8],
          [ME, 2, 3],
        ])
        const { [ME]: mine, [ANA]: hers } = game.engine.getRuntimeSnapshot()?.players ?? {}
        expect([mine, hers].map((player) => [player?.tileX, player?.tileY, player?.facing])).toStrictEqual([
          [2, 3, 'down'],
          [7, 8, 'left'],
        ])
      })

      await it(`both walk at once, and each is stopped by their own wall, ${order}`, async () => {
        const walls = [
          [4, 2],
          [8, 5],
        ] as const
        const game = await twoHeroes({ anaFirst, me: [2, 2], ana: [8, 8], walls })
        const held: unknown[] = []
        game.engine.events.on(EngineEvent.WAY_BLOCKED, ({ tiles }) => {
          held.push(...tiles.map(({ tileX, tileY }) => [tileX, tileY]))
        })
        game.ask(ME, { moveX: 1 })
        game.ask(ANA, { moveY: -1 })
        game.frame(6)
        expect([game.me.vel.x > 0, game.me.vel.y, game.ana.vel.x, game.ana.vel.y < 0]).toStrictEqual([true, 0, 0, true])
        game.frame(60)
        expect([game.tileOf(game.me), game.tileOf(game.ana)]).toStrictEqual([
          [3, 2],
          [8, 6],
        ])
        // Once for each, however long both stand there.
        expect(held).toStrictEqual(walls)
        game.ask(ANA, { moveX: -1, moveY: 0 })
        game.frame(12)
        expect([game.tileOf(game.me), game.tileOf(game.ana)]).toStrictEqual([
          [3, 2],
          [7, 6],
        ])
        expect(held).toHaveLength(2)
      })

      await it(`a scene walks one while the other steers, ${order}`, async () => {
        for (const led of [ME, ANA]) {
          const game = await twoHeroes({ anaFirst, me: [2, 2], ana: [8, 8] })
          const [walked, free] = led === ME ? [game.me, game.ana] : [game.ana, game.me]
          const from = game.tileOf(free) ?? []
          startMoveRoute(game.scene(), walked, [{ kind: 'walk', dir: 'down', tiles: 2 }])
          game.ask(led === ME ? ANA : ME, { moveX: 1 })
          game.frame(12)
          expect(walked.has(MoveRouteComponent)).toBe(true)
          expect([walked.vel.x, free.vel.x > 0, free.vel.y]).toStrictEqual([0, true, 0])
          expect(game.tileOf(free)).toStrictEqual([from[0] + 1, from[1]])
          expect([walked, free].map((hero) => hero.get(PlayerActorComponent)?.facing)).toStrictEqual(['down', 'right'])
        }
      })

      await it(`who arrives in a wall gets out of it, and the other is still held by theirs, ${order}`, async () => {
        const [first, second] = anaFirst ? [ANA, ME] : [ME, ANA]
        const place = { [first]: [2, 2], [second]: [8, 5] } as Record<string, [number, number]>
        const game = await twoHeroes({
          anaFirst,
          me: place[ME],
          ana: place[ANA],
          walls: [
            [3, 2],
            [8, 5],
          ],
        })
        const stands = () => [first, second].map((id) => game.tileOf(id === ME ? game.me : game.ana))
        game.ask(first, { moveX: 1 })
        game.ask(second, { moveX: -1 })
        game.frame(14)
        expect(stands()).toStrictEqual([
          [2, 2],
          [7, 5],
        ])
        game.ask(second, { moveX: 1 })
        game.frame(40)
        expect(stands()).toStrictEqual([
          [2, 2],
          [7, 5],
        ])
      })

      await it(`each presses the button for themselves, ${order}`, async () => {
        const game = await twoHeroes({ anaFirst, me: [2, 2], ana: [8, 8] })
        const pressed: unknown[] = []
        game.engine.events.on(EngineEvent.PLAYER_ACTION_PRESSED, ({ playerId, tileX, tileY }) => {
          pressed.push([playerId, tileX, tileY])
        })
        // Mine stays down, which is one press, and does not swallow Ana's.
        game.ask(ME, { actionHeld: true })
        game.frame(2)
        game.ask(ANA, { actionHeld: true })
        game.frame(2)
        expect(pressed).toStrictEqual([
          [ME, 2, 2],
          [ANA, 8, 8],
        ])
      })

      await it(`each strikes from where they are, and need not wait for the other, ${order}`, async () => {
        const game = await twoHeroes({
          anaFirst,
          me: [2, 5],
          ana: [8, 5],
          things: [
            { id: 'mine', at: [2, 6], components: enemy() },
            { id: 'hers', at: [8, 6], components: enemy() },
          ],
        })
        const swung: string[] = []
        game.engine.events.on(EngineEvent.ATTACK_SWUNG, ({ playerId }) => void swung.push(playerId))
        const left = () => ['mine', 'hers'].map((id) => game.hp(game.thing(id) as Actor))
        game.ask(ANA, { attackHeld: true })
        game.frame()
        expect([swung, left()]).toStrictEqual([[ANA], [4, 3]])
        game.ask(ME, { attackHeld: true })
        game.frame()
        expect([swung, left()]).toStrictEqual([
          [ANA, ME],
          [3, 3],
        ])
      })

      await it(`who was just hurt is safe, and the other is not, ${order}`, async () => {
        const touches = enemy({ contactDamage: 1 })
        const game = await twoHeroes({
          anaFirst,
          me: [2, 2],
          ana: [8, 5],
          things: [
            { id: 'mine', at: [2, 2], components: touches },
            { id: 'hers', at: [8, 5], components: touches },
          ],
        })
        game.frame(3)
        expect([game.hp(game.me), game.hp(game.ana)]).toStrictEqual([4, 4])
      })

      await it(`neither is seen while one edits, ${order}`, async () => {
        const game = await twoHeroes({ anaFirst })
        const seen = () => game.heroes().map((hero) => (hero as Actor).graphics.isVisible)
        expect(seen()).toStrictEqual([true, true])
        game.engine.setRuntimeMode(false)
        game.frame()
        expect(seen()).toStrictEqual([false, false])
      })

      await it(`the word for the button is about my hero, ${order}`, async () => {
        const things = [{ id: 'sign', at: [5, 5], components: says('action-button') }] as const
        const prompt = async (me: readonly [number, number], ana: readonly [number, number]) => {
          const game = await twoHeroes({ anaFirst, me, ana, things })
          game.frame(2)
          return SessionState.get(game.scene(), HudStateComponent)?.values.has(ACTION_PROMPT_SLOT)
        }
        expect([await prompt([5, 4], [0, 0]), await prompt([0, 0], [5, 4])]).toStrictEqual([true, false])
      })
    }
  })
}
