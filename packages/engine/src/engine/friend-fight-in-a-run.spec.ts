/**
 * A friend who helps in a fight, in a played project: there and back, how much
 * it is, when they stay with the hero, and that a beaten enemy counts the same.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import {
  EnemyHeartsComponent,
  FriendFightComponent,
  InvulnerableUntilComponent,
  KnockbackComponent,
  PlayerActorComponent,
} from '../components/index.ts'
import { FRIEND_HIT_EVERY_MS } from '../systems/friend-fight.system.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import { type BodyName, EngineEvent } from '../types/index.ts'
import { at, type Cast, JOIN, play, say } from './friend-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'

const HELP = { ...JOIN, helps: true }
const DRAGON = { type: 'hostile', behaviour: 'stationary', aggroTiles: 9, contactDamage: 1, respawn: false }

interface Fight extends Cast {
  /** Where the dragon is; the hero stands at (1, 2). */
  dragon?: [number, number]
  hp?: number
  hostile?: object
  more?: unknown[]
  walls?: [number, number][]
  /** Whether the game has fighting switched on. */
  isOn?: boolean
}

/** The hero is in the cave with Ann, and with a dragon three tiles away. */
async function fight({
  dragon = [4, 2],
  hp = 3,
  hostile = {},
  more = [],
  walls = [],
  isOn = true,
  ...cast
}: Fight = {}) {
  const game = await play({ actions: [HELP], fighting: true, ...cast })
  game.define('dragon', [
    { type: 'movement', tilesPerSec: 2 },
    { type: 'stats', maxHp: hp },
    { type: 'hurtbox' },
    { type: 'collision' },
    { ...DRAGON, ...hostile },
    ...more,
  ])
  game.maps.cave.objectPlacements?.push(at('p-dragon', ...dragon, 'dragon'))
  for (const [x, y] of walls) game.maps.cave.objectPlacements?.push(at(`p-wall-${x}-${y}`, x, y, 'crate'))
  if (!isOn) applyGameSystemsSet(game.data, { companion: { enabled: true } })
  game.engine.projectChanged()
  if (!isOn) await game.engine.loadMap('room')
  game.start()
  game.talk()
  game.engine.mapEvents?.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
  const hits: string[] = []
  const nameOf = (who?: BodyName) =>
    who && 'playerId' in who ? 'hero' : who?.placementId === 'p-ann' ? 'ann' : (who?.placementId ?? '').slice(2)
  game.engine.events.on(EngineEvent.DAMAGE_DEALT, ({ target, source, amount }) => {
    hits.push(`${nameOf(source)} > ${nameOf(target)} ${amount}`)
  })
  await game.go('cave', 1, 2)
  return {
    ...game,
    hits,
    theDragon: () => game.thing('p-dragon')[0],
    secs: (n: number) => game.frame(Math.ceil((n * 1000) / 16)),
  }
}

export default async () => {
  await describe('a friend who helps', async () => {
    if (!DOM_AVAILABLE) return

    await it('goes for an enemy near the hero, hits now and then, and comes back', async () => {
      const game = await fight()
      game.secs(1.5)
      expect([game.where('p-ann'), game.hits]).toStrictEqual([[[3, 2]], ['ann > dragon 1']])
      game.secs(2)
      expect(game.hits.length).toBe(2)
      game.secs(4)
      expect([game.hits.length, game.where('p-dragon'), game.where('p-ann')]).toStrictEqual([3, [], [[0, 2]]])
      game.steer('down', 2)
      game.rest()
      expect([game.heroAt(), game.where('p-ann')]).toStrictEqual([[1, 4], [[1, 3]]])
    })

    await it('shows the hearts of the enemy for a moment after a hit', async () => {
      const game = await fight({ hp: 3 })
      const isShown = () => game.theDragon().has(EnemyHeartsComponent)
      const seen: boolean[] = [isShown()]
      for (let i = 0; i < 20 && game.hits.length === 0; i++) game.secs(0.1)
      seen.push(isShown())
      game.secs(1.6)
      seen.push(isShown())
      expect([game.hits.length, ...seen]).toStrictEqual([1, false, true, false])
    })

    await it('comes back to a hero who walks away', async () => {
      const game = await fight({ hp: 99 })
      game.secs(1)
      game.steer('down', 3)
      game.steer('left', 1)
      game.secs(1.5)
      expect([game.heroAt(), game.where('p-ann')]).toStrictEqual([[0, 5], [[1, 5]]])
    })

    await it('hits as often on a slow device', async () => {
      for (const ms of [16, 100, 250]) {
        const game = await fight({ hp: 99 })
        game.frame(Math.round((FRIEND_HIT_EVERY_MS * 4.5) / ms), ms)
        expect([ms, game.hits.length]).toStrictEqual([ms, 5])
      }
    })

    await it('stays with the hero where the enemy is far, behind a wall, or where nobody asked for help', async () => {
      const cases: Fight[] = [
        { dragon: [5, 2] },
        { walls: [2, 3].flatMap((x) => [1, 2, 3].map((y): [number, number] => [x, y])) },
        { actions: [JOIN] },
        { actions: [{ ...JOIN, helps: false }] },
      ]
      for (const [i, one] of cases.entries()) {
        const game = await fight(one)
        game.secs(3)
        expect([i, game.where('p-ann'), game.hits]).toStrictEqual([i, [[0, 2]], []])
      }
    })

    await it('does nothing in a game without fighting', async () => {
      const game = await fight({ isOn: false })
      game.secs(3)
      expect([game.follows(), game.where('p-ann'), game.hits]).toStrictEqual([['p-ann'], [[0, 2]], []])
    })

    await it('neither pushes nor shields the enemy, and is neither hunted nor hurt', async () => {
      const game = await fight({
        hp: 99,
        more: [{ type: 'invulnerable', afterHitMs: 1500 }],
        hostile: { behaviour: 'chase' },
      })
      for (let i = 0; i < 400; i++) {
        game.frame()
        const dragon = game.theDragon()
        expect([dragon.has(InvulnerableUntilComponent), dragon.has(KnockbackComponent)]).toStrictEqual([false, false])
      }
      expect(game.hits.some((hit) => hit.startsWith('ann > dragon'))).toBe(true)
      expect(game.hits.some((hit) => hit.startsWith('dragon > hero'))).toBe(true)
      expect(game.hits.some((hit) => hit.includes('> ann'))).toBe(false)
      const [x, y] = game.where('p-dragon')[0] as number[]
      expect(Math.abs(x - 1) + Math.abs(y - 2) <= 1).toBe(true)
    })

    await it('beats an enemy the way the hero does', async () => {
      const more = [
        { type: 'trigger', on: 'defeated' },
        { type: 'actions', actions: [say('beaten')] },
      ]
      const told = async (who: 'hero' | 'ann') => {
        const game = await fight({ hp: 1, more, hostile: { expReward: 4 }, actions: who === 'ann' ? [HELP] : [JOIN] })
        const news: unknown[] = []
        const { events } = game.engine
        events.on(EngineEvent.EXPERIENCE_GAINED, ({ playerId, amount }) => {
          news.push(['exp', playerId, amount])
        })
        events.on(EngineEvent.THING_REMOVED, ({ placementId }) => void news.push(['gone', placementId]))
        events.on(EngineEvent.ENTITY_DEFEATED, () => void news.push('defeated'))
        if (who === 'hero') {
          const actor = game.hero().get(PlayerActorComponent)
          if (actor) actor.facing = 'right'
          game.hero().pos.x += 32
          game.frame()
          game.press({ attackHeld: true })
        }
        game.secs(2)
        game.read()
        const { world } = (await game.save()).record
        return { news, said: game.said, gone: world.removedThings, once: world.defeatedOnce, hits: game.hits.length }
      }
      const byHero = await told('hero')
      expect([byHero.said, byHero.gone]).toStrictEqual([['beaten'], ['p-dragon']])
      expect(await told('ann')).toStrictEqual(byHero)
    })

    await it('holds still while somebody talks, so the list of a beaten enemy is not lost', async () => {
      const more = [
        { type: 'trigger', on: 'defeated' },
        { type: 'actions', actions: [say('beaten')] },
      ]
      const game = await fight({ hp: 1, more, actions: [HELP, say('hi')] })
      game.said.length = 0
      game.engine.mapEvents?.emit(EngineEvent.TRIGGER_FIRED, { entityId: game.ann().id, by: 'action-button' })
      game.secs(3)
      expect([game.said, game.hits, game.where('p-ann')]).toStrictEqual([['hi'], [], [[0, 2]]])
      game.read()
      game.secs(2)
      expect([game.said, game.where('p-dragon')]).toStrictEqual([['hi', 'beaten'], []])
    })

    await it('is not talked to while busy with an enemy', async () => {
      const game = await fight({ hp: 99, dragon: [3, 2], actions: [HELP, say('hi')] })
      game.secs(1)
      game.said.length = 0
      const press = () =>
        game.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, {
          playerId: 'local',
          tileX: 1,
          tileY: 2,
          facing: 'right',
        })
      press()
      game.secs(0.1)
      expect([game.where('p-ann'), game.said]).toStrictEqual([[[2, 2]], []])
      game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(game.theDragon()), amount: 99 })
      game.secs(2)
      press()
      game.secs(0.1)
      expect(game.said).toStrictEqual(['hi'])
    })

    await it('takes turns with another friend, each at a side of their own', async () => {
      const game = await fight({ hp: 99, dragon: [3, 2] })
      await game.go('room', 3, 4)
      const [target] = game.thing('p-ben')
      game.engine.mapEvents?.emit(EngineEvent.FRIEND_JOIN_REQUESTED, {
        entityId: target.id,
        playerId: 'local',
        helps: true,
      })
      await game.go('cave', 1, 2)
      game.secs(2)
      // Both are in place and have had their pause.
      for (const one of [...game.thing('p-ann'), ...game.thing('p-ben')]) {
        const fight = one.get(FriendFightComponent)
        if (fight) fight.nextHitAtMs = 0
      }
      const together: number[] = []
      for (let i = 0; i < 12; i++) {
        const before = game.hits.length
        game.secs(0.25)
        together.push(game.hits.length - before)
      }
      expect(Math.max(...together)).toBe(1)
      const tiles = [...game.where('p-ann'), ...game.where('p-ben')].map(String)
      expect(new Set([...tiles, '1,2']).size).toBe(3)
      expect(game.hits.length >= 4).toBe(true)
      // Both come back also while the hero stands still, whatever their place in the line.
      game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(game.theDragon()), amount: 99 })
      game.rest()
      expect([...game.where('p-ann'), ...game.where('p-ben')]).toStrictEqual([
        [0, 2],
        [1, 1],
      ])
    })

    await it('is asked again with another answer, and the save knows it', async () => {
      const game = await fight({ hp: 99 })
      expect((await game.save()).record.players.local.friend?.helps).toBe(true)
      const ask = (helps?: boolean) =>
        game.engine.mapEvents?.emit(EngineEvent.FRIEND_JOIN_REQUESTED, {
          entityId: game.ann().id,
          playerId: 'local',
          helps,
        })
      ask()
      game.secs(2)
      expect([game.where('p-ann'), 'helps' in (game.friend() ?? {}), game.follows()]).toStrictEqual([
        [[0, 2]],
        false,
        ['p-ann'],
      ])
      ask(true)
      await game.load(await game.save())
      game.secs(2)
      expect(game.hits.length > 0).toBe(true)
    })
  })
}
