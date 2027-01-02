/** Whoever leads a run changes the heroes while friends play them: how they look at once, what they can do when it breaks nothing off. */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor, Scene } from 'excalibur'
import {
  CarriesComponent,
  ControlLockComponent,
  LungeComponent,
  PlayerActorComponent,
  StatsComponent,
  StatsRuntimeComponent,
  WeaponComponent,
} from '../components/index.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { ComponentData, EntityDefinition, GameProjectData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { combatSession } from '../utils/combat.ts'
import { named } from '../utils/named.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { friendBefore, speaks } from './library-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { ME } from './two-heroes-rig.ts'
import { GUEST, type TwoDevices } from './two-devices-rig.ts'

type Game = Parameters<NonNullable<TwoDevices['onOpened']>>[0]

const nowOf = (hero: Actor) => combatSession(hero.scene as Scene).nowMs

/** The hero of everybody has these parts instead of those of the same kind. */
function heroWith(data: GameProjectData, ...parts: readonly Record<string, unknown>[]): void {
  const hero = data.entityLibrary?.find(({ id }) => id === data.playerActorId) as EntityDefinition
  const types = new Set(parts.map(({ type }) => type))
  const components = [...hero.components.filter(({ type }) => !types.has(type)), ...(parts as ComponentData[])]
  applyEntityUpsert(data, { ...hero, components })
}
const moves = (tilesPerSec: number) => ({ type: 'movement', tilesPerSec })
const hearts = (maxHp: number) => ({ type: 'stats', maxHp })

async function friends(components: readonly unknown[] = speaks('Hello'), more: TwoDevices = {}) {
  const onOpened = ({ data, engine }: Game) => {
    const on = { stats: { enabled: true }, 'combat-action': { enabled: true }, inventory: { enabled: true } }
    applyGameSystemsSet(data, { ...data.gameSystems, ...on })
    heroWith(data, moves(6), hearts(3))
    engine.projectChanged()
  }
  const rig = await friendBefore(components, { ...more, onOpened })
  const devices = [rig.leader, rig.guest]
  const ofGuest = <T>(ask: (hero: NonNullable<ReturnType<typeof rig.hero>>) => T) =>
    devices.map((one) => {
      const hero = rig.hero(one, GUEST)
      return hero ? ask(hero) : undefined
    })
  return {
    ...rig,
    ofGuest,
    speeds: () => ofGuest((hero) => Number(hero.get(PlayerActorComponent)?.speedPxPerSec) / 16),
    hp: () => ofGuest((hero) => [hero.get(StatsRuntimeComponent)?.hp, hero.get(StatsRuntimeComponent)?.maxHp]),
    async hurt(amount: number) {
      const target = rig.hero(rig.leader, GUEST)
      const { mapEvents } = rig.leader.game.scene()
      if (target) mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: named(target), amount })
      await rig.pass(300)
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the heroes in a run that goes on', async () => {
    await it('look at once as they do now, and are as fast and as strong when they stand still', async () => {
      const rig = await friends()
      const looks = () => rig.ofGuest((hero) => hero.get(PlayerActorComponent)?.sheetId)
      rig.guest.wish = { moveX: -1 }
      await rig.pass(200)
      await rig.edit((data) =>
        heroWith(data, moves(3), { type: 'weapon', damage: 2 }, { type: 'visual', spriteSetId: 'coat', spriteId: 0 }),
      )
      expect([looks(), rig.speeds()]).toStrictEqual([
        ['coat', 'coat'],
        [6, 6],
      ])
      rig.guest.wish = {}
      await rig.pass(600)
      expect([rig.speeds(), rig.ofGuest((hero) => hero.has(WeaponComponent))]).toStrictEqual([
        [3, 3],
        [true, true],
      ])
      expect(rig.along.problem).toBe(null)
    })

    await it('have all the hearts there are now when they were whole, and else those they had', async () => {
      const rig = await friends()
      await rig.edit((data) => heroWith(data, hearts(5)))
      expect(rig.hp()).toStrictEqual([
        [5, 5],
        [5, 5],
      ])
      await rig.hurt(2)
      await rig.edit((data) => heroWith(data, hearts(7)))
      expect(rig.hp()).toStrictEqual([
        [3, 7],
        [3, 7],
      ])
      await rig.edit((data) => heroWith(data, hearts(2)))
      expect(rig.hp()).toStrictEqual([
        [2, 2],
        [2, 2],
      ])
    })

    await it('wear what they wore when they change, which counts once', async () => {
      const rig = await friends(
        [
          { type: 'collision' },
          { type: 'trigger', on: 'action-button' },
          { type: 'actions', actions: [{ id: 'give', type: 'give-item', itemId: 'sword', qty: 1 }] },
        ],
        { items: [{ id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand', modifiers: { attack: 2, maxHp: 2 } }] },
      )
      const attack = () => rig.ofGuest((hero) => hero.get(StatsComponent)?.gear.attack)
      const both = <T>(one: T) => [one, one]
      await rig.press()
      rig.leader.game.scene().mapEvents.emit(EngineEvent.HEAL_REQUESTED, { amount: 'full', playerId: GUEST })
      await rig.pass(300)
      expect([rig.hp(), attack()]).toStrictEqual([both([5, 5]), both(2)])
      await rig.edit((data) => heroWith(data, hearts(6)))
      expect([rig.hp(), attack()]).toStrictEqual([both([8, 8]), both(2)])
      await rig.hurt(1)
      await rig.edit((data) => heroWith(data, hearts(9)))
      expect([rig.hp(), attack()]).toStrictEqual([both([7, 11]), both(2)])
      await rig.edit((data) => heroWith(data, hearts(3)))
      expect([rig.hp(), attack(), rig.along.problem]).toStrictEqual([both([5, 5]), both(2), null])
    })

    await it('can do what they could until a talk is read', async () => {
      const rig = await friends()
      await rig.press()
      expect(SessionState.get(rig.leader.game.scene(), ControlLockComponent) !== null).toBe(true)
      await rig.edit((data) => heroWith(data, moves(3)))
      expect(rig.speeds()).toStrictEqual([6, 6])
      await rig.readOn()
      await rig.pass(400)
      expect(rig.speeds()).toStrictEqual([3, 3])
    })

    await it('can do what they could while they have something over their head', async () => {
      const rig = await friends([...speaks('Hello').slice(0, 2), { type: 'carriable' }], { canCarry: true })
      const act = async () => {
        const at = { playerId: GUEST, tileX: 7, tileY: 5, facing: 'right' } as const
        rig.leader.game.scene().mapEvents.emit(EngineEvent.PLAYER_ACTION_PRESSED, at)
        await rig.pass(700)
      }
      await act()
      expect(rig.ofGuest((hero) => hero.has(CarriesComponent))).toStrictEqual([true, true])
      await rig.edit((data) => heroWith(data, moves(3)))
      expect(rig.speeds()).toStrictEqual([6, 6])
      await act()
      expect(rig.speeds()).toStrictEqual([3, 3])
    })

    await it('can do what they could until a blow is over', async () => {
      const rig = await friends()
      // What `LungeSystem` gives to whoever swings, on each device, and takes back.
      rig.ofGuest((hero) => void hero.addComponent(new LungeComponent(nowOf(hero), 1000, 'down', null)))
      await rig.edit((data) => heroWith(data, moves(3)))
      expect(rig.speeds()).toStrictEqual([6, 6])
      await rig.pass(1200)
      expect(rig.ofGuest((hero) => hero.has(LungeComponent))).toStrictEqual([false, false])
      expect(rig.speeds()).toStrictEqual([3, 3])
    })

    await it('can do it behind the next door at the latest', async () => {
      const rig = await friends()
      rig.guest.wish = { moveX: -1 }
      await rig.pass(200)
      await rig.edit((data) => heroWith(data, moves(3), hearts(5)))
      expect(rig.speeds()).toStrictEqual([6, 6])
      await rig.goTo('cave')
      const there = rig.hero(rig.guest, GUEST)
      expect(Number(there?.get(PlayerActorComponent)?.speedPxPerSec) / 16).toBe(3)
      const live = there?.get(StatsRuntimeComponent)
      expect([live?.hp, live?.maxHp, rig.along.problem]).toStrictEqual([5, 5, null])
    })

    await it('are whole again where the leader plays on after building', async () => {
      const rig = await friends()
      await rig.edit((data) => heroWith(data, hearts(5)))
      rig.engine.buildInRun(false)
      await rig.pass(800)
      const live = rig.hero(rig.leader, ME)?.get(StatsRuntimeComponent)
      expect([live?.hp, live?.maxHp]).toStrictEqual([5, 5])
    })
  })
}
