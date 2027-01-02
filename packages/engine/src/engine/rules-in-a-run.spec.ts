/** Rules of the game go on and off while a friend plays, at two whole engines. */

import { describe, expect, it } from '@gjsify/unit'
import {
  CarriesComponent,
  CompanionComponent,
  ControlLockComponent,
  GameSaveStateComponent,
  HostileComponent,
  HudStateComponent,
  HurtboxComponent,
  LungeComponent,
  PlacementIdComponent,
  SitsOutComponent,
  TouchControlsComponent,
  WeaponComponent,
} from '../components/index.ts'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import {
  BUILT_IN_GAME_SYSTEMS,
  effectiveGameSystems,
  withGameSystemConfig,
  withGameSystemEnabled,
} from '../game-systems/registry.ts'
import { systemsOf } from '../game-systems/game-system-spec.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import { GOLD_SLOT } from '../systems/economy.system.ts'
import { TASK_SLOT } from '../systems/task.system.ts'
import { EngineEvent } from '../types/index.ts'
import { named } from '../utils/named.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { bodyAt, building, GUARD, hearts } from './building-rig.ts'
import { stone } from './carry-rig.ts'
import { speaks } from './library-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { GUEST, throughDoor, type TwoDevices, type TwoPlayed } from './two-devices-rig.ts'
import { ME, type Tile } from './two-heroes-rig.ts'

const FIND = { id: 't', title: 'Find it', doneWhen: { type: 'flag-is', flag: 'f' } } as const
const BO = {
  id: 'bo',
  at: [4, 4] as Tile,
  components: [
    { type: 'movement', tilesPerSec: 6 },
    { type: 'npc-route', behavior: 'static' },
    { type: 'collision' },
    { type: 'trigger', on: 'action-button' },
    { type: 'actions', actions: [{ id: 'join', type: 'friend-join', target: 'this' }] },
  ],
}

type Device = TwoPlayed['leader']
const loaderOf = ({ game }: Device) => (game.engine as unknown as { loader: ProjectLoader }).loader

async function play(friendAt?: Tile, ground: TwoDevices = {}) {
  const rig = await building(friendAt, ground)
  const { data } = rig.leader.game
  const both = <T>(ask: (device: Device) => T) => [ask(rig.leader), ask(rig.guest)]
  return {
    ...rig,
    both,
    /** Without waiting for anything. */
    say(id: string, isOn: boolean) {
      data.gameSystems = withGameSystemEnabled(data.gameSystems, id, isOn)
      rig.engine.projectChanged()
    },
    async turn(id: string, isOn: boolean) {
      this.say(id, isOn)
      await rig.pass(400)
    },
    async set(id: string, key: string, value: unknown) {
      data.gameSystems = withGameSystemConfig(data.gameSystems, id, key, value)
      rig.engine.projectChanged()
      await rig.pass(400)
    },
    isOn: (id: string) =>
      both((device) => effectiveGameSystems(loaderOf(device).runProject).some((system) => system.id === id)),
    putFriend([tileX, tileY]: Tile) {
      const scene = rig.leader.game.scene()
      const hero = heroOf(scene, GUEST)
      if (hero) arriveAt({ scene, mapResource: scene.mapResource, events: scene.mapEvents }, hero, { tileX, tileY })
    },
  }
}

const namesOf = ({ game }: Device) => game.scene().world.systemManager.systems.map((one) => one.constructor.name)
/** What a scene with the same part has that begins with these rules. */
const wantedOf = (device: Device) => {
  const scene = device.game.scene()
  const looksOn = device.game.engine.together.guestCount === 0
  return effectiveGameSystems(loaderOf(device).runProject)
    .flatMap((spec) => systemsOf(spec, scene.systemContext(spec.id), { looksOn }))
    .map((one) => one.constructor.name)
}

const slot = ({ game }: Device, id: string) => SessionState.get(game.scene(), HudStateComponent)?.values.get(id) ?? null

export default async () => {
  await describe('a rule of the game while a friend plays', async () => {
    if (!DOM_AVAILABLE) return

    await it('goes off and on again, and each device has what a run with these rules has', async () => {
      const rig = await play([7, 5], { canCarry: true, hasEconomy: true, tasks: [FIND as never] })
      const before = rig.both(namesOf)
      const { scene } = rig.leader.game
      const ofRules = new Set(
        Object.values(BUILT_IN_GAME_SYSTEMS).flatMap((spec) =>
          systemsOf(spec, scene().systemContext(spec.id)).map((one) => one.constructor.name),
        ),
      )
      for (const id of [
        'combat-action',
        'carrying',
        'economy',
        'swimming',
        'tasks',
        'companion',
        'atmosphere',
        'audio',
      ]) {
        const was = rig.isOn(id)[0]
        for (const isOn of [!was, was]) {
          await rig.turn(id, isOn)
          expect([id, ...rig.isOn(id)]).toStrictEqual([id, isOn, isOn])
          for (const device of [rig.leader, rig.guest]) {
            const has = namesOf(device).filter((name) => ofRules.has(name))
            expect([id, isOn, ...has.sort()]).toStrictEqual([id, isOn, ...wantedOf(device).sort()])
          }
        }
        expect(rig.both(namesOf)).toStrictEqual(before)
      }
    })

    await it('takes the fight out of a guard and of the heroes, and brings it back', async () => {
      const rig = await play([7, 5], { things: [{ id: 'guard', at: [9, 9], components: GUARD }] })
      rig.hurt('guard', 2)
      const hero = heroOf(rig.leader.game.scene(), GUEST)
      if (hero) rig.leader.game.scene().mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: named(hero), amount: 1 })
      await rig.pass(600)
      const fights = () =>
        rig.both((device) => [
          bodyAt(device, 'guard')?.has(HostileComponent),
          bodyAt(device, 'guard')?.has(HurtboxComponent),
          heroesIn(device.game.scene()).some((hero) => hero.has(WeaponComponent)),
          SessionState.get(device.game.scene(), TouchControlsComponent)?.declared.includes('attack'),
          hearts(device, 'guard'),
          heroOf(device.game.scene(), GUEST)?.get(StatsRuntimeComponent)?.hp,
        ])
      const hp = (hero?.get(StatsRuntimeComponent)?.hp ?? 0) as number
      expect(hp < (hero?.get(StatsRuntimeComponent)?.maxHp ?? 0)).toBe(true)
      const all = [true, true, true, true, 3, hp]
      const none = [false, false, false, false, 3, hp]
      expect(fights()).toStrictEqual([all, all])
      await rig.turn('combat-action', false)
      expect(fights()).toStrictEqual([none, none])
      await rig.turn('combat-action', true)
      expect(fights()).toStrictEqual([all, all])
    })

    await it('waits until a talk is over, and its settings do not', async () => {
      const rig = await play([7, 5], { things: [{ id: 'ann', at: [8, 5], components: speaks('Hello') }] })
      const scene = rig.leader.game.scene()
      const hero = heroOf(scene, GUEST)
      const ann = bodyAt(rig.leader, 'ann')
      if (hero && ann)
        scene.mapEvents.emit(EngineEvent.TRIGGER_FIRED, { entityId: ann.id, by: 'action-button', playerId: GUEST })
      await rig.pass(300)
      expect(SessionState.get(scene, ControlLockComponent) !== null).toBe(true)
      await rig.turn('combat-action', false)
      await rig.set('combat-action', 'heroGetsUp', false)
      expect(rig.isOn('combat-action')).toStrictEqual([true, true])
      const settings = () => rig.both((device) => loaderOf(device).runProject?.gameSystems?.['combat-action'])
      expect(settings().map((rule) => rule?.config?.heroGetsUp)).toStrictEqual([false, false])
      for (let i = 0; i < 6 && SessionState.get(scene, ControlLockComponent); i++) {
        rig.guest.wish = { actionHeld: true }
        await rig.pass(150)
        rig.guest.wish = {}
        await rig.pass(600)
      }
      expect(rig.isOn('combat-action')).toStrictEqual([false, false])
    })

    await it('waits for whoever swims, and the deep water is a wall then', async () => {
      const rig = await play([9, 5], { waterFrom: 8, isDeep: true })
      const swims = () => rig.both(({ game }) => heroOf(game.scene(), GUEST)?.has(GroundEffectComponent))
      await rig.turn('swimming', false)
      expect([swims(), rig.isOn('swimming')]).toStrictEqual([
        [true, true],
        [true, true],
      ])
      rig.putFriend([6, 5])
      await rig.pass(400)
      expect([swims(), rig.isOn('swimming')]).toStrictEqual([
        [false, false],
        [false, false],
      ])
      const isWall = () => rig.both(({ game }) => !isTileOpen(game.scene().mapResource, 9, 5))
      expect(isWall()).toStrictEqual([true, true])
    })

    await it('lets whoever walks over flat water swim at once', async () => {
      const rig = await play([7, 5], { waterFrom: 8 })
      await rig.turn('swimming', false)
      rig.putFriend([9, 5])
      await rig.pass(400)
      const swims = () => rig.both(({ game }) => heroOf(game.scene(), GUEST)?.has(GroundEffectComponent))
      expect(swims()).toStrictEqual([false, false])
      await rig.turn('swimming', true)
      expect(swims()).toStrictEqual([true, true])
    })

    await it('waits for what somebody has over the head', async () => {
      const rig = await play([7, 5], { canCarry: true, things: [stone('stone', [8, 5])] })
      const scene = rig.leader.game.scene()
      const thing = bodyAt(rig.leader, 'stone')
      if (thing)
        scene.mapEvents.emit(EngineEvent.TRIGGER_FIRED, { entityId: thing.id, by: 'action-button', playerId: GUEST })
      await rig.pass(400)
      const carries = () => rig.both(({ game }) => heroOf(game.scene(), GUEST)?.has(CarriesComponent))
      expect(carries()).toStrictEqual([true, true])
      await rig.turn('carrying', false)
      expect([carries(), rig.isOn('carrying')]).toStrictEqual([
        [true, true],
        [true, true],
      ])
      // A hit takes it out of their hands.
      const hero = heroOf(scene, GUEST)
      if (hero) scene.mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: named(hero), amount: 1 })
      await rig.pass(900)
      expect([carries(), rig.isOn('carrying')]).toStrictEqual([
        [false, false],
        [false, false],
      ])
      expect(rig.both((device) => bodyAt(device, 'stone') !== undefined)).toStrictEqual([true, true])
    })

    await it('waits for a blow, and for whoever sits out', async () => {
      const rig = await play()
      const hero = heroOf(rig.leader.game.scene(), GUEST)
      const isOn = () => rig.isOn('combat-action')
      hero?.addComponent(new LungeComponent(0, 1e6, 'down', null))
      await rig.turn('combat-action', false)
      expect([hero?.has(LungeComponent), isOn()]).toStrictEqual([true, [true, true]])
      hero?.removeComponent(LungeComponent, true)
      await rig.pass(300)
      expect(isOn()).toStrictEqual([false, false])

      // Who falls alone ends the game.
      rig.leader.game.engine.buildInRun(false)
      await rig.turn('combat-action', true)
      const fall = async () => {
        const body = heroOf(rig.leader.game.scene(), GUEST)
        if (body)
          rig.leader.game.scene().mapEvents.emit(EngineEvent.ENTITY_DEFEATED, { who: named(body), playerId: GUEST })
        await rig.pass(100)
        return body?.get(SitsOutComponent) ?? null
      }
      // Whether they stand up again at once is asked when they fall.
      await rig.set('combat-action', 'heroGetsUp', true)
      expect(await fall()).toBe(null)
      await rig.set('combat-action', 'heroGetsUp', false)
      const rest = await fall()
      expect(rest === null).toBe(false)
      await rig.turn('combat-action', false)
      expect(isOn()).toStrictEqual([true, true])
      if (rest) rest.leftMs = 50
      await rig.pass(600)
      expect(isOn()).toStrictEqual([false, false])
    })

    await it('sends whoever came along home, and brings them back to their hero', async () => {
      const rig = await play([7, 5], { things: [BO] })
      const scene = rig.leader.game.scene()
      const bo = bodyAt(rig.leader, 'bo')
      if (bo) scene.mapEvents.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId: bo.id, playerId: GUEST })
      await rig.pass(300)
      rig.guest.wish = { moveX: 1, moveY: 0 }
      await rig.pass(700)
      rig.guest.wish = {}
      await rig.pass(400)
      const where = () =>
        rig.both(({ game }) =>
          game
            .scene()
            .world.entities.filter((one) => one.isActive && one.get(PlacementIdComponent)?.id === 'bo')
            .map((one) => one.has(CompanionComponent)),
        )
      const known = () => SessionState.get(scene, GameSaveStateComponent)?.record.players[GUEST]?.friend?.placementId
      expect([where(), known()]).toStrictEqual([[[true], [true]], 'bo'])
      await rig.turn('companion', false)
      expect([where(), known()]).toStrictEqual([[[false], [false]], 'bo'])
      await rig.turn('companion', true)
      expect([where(), known()]).toStrictEqual([[[true], [true]], 'bo'])
    })

    await it('takes the coins and the tasks off the picture, and keeps them', async () => {
      const rig = await play([7, 5], { hasEconomy: true, tasks: [FIND as never] })
      const scene = rig.leader.game.scene()
      const store = SessionState.get(scene, GameSaveStateComponent)
      scene.mapEvents.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: 7, playerId: GUEST })
      await rig.pass(400)
      const gold = () =>
        rig.both(({ game }) => SessionState.get(game.scene(), GameSaveStateComponent)?.record.players[GUEST]?.gold)
      expect(gold()).toStrictEqual([7, 7])
      await rig.turn('economy', false)
      await rig.turn('tasks', false)
      expect(gold()).toStrictEqual([7, 7])
      expect(slot(rig.guest, GOLD_SLOT)).toBe(null)
      expect(slot(rig.guest, TASK_SLOT)).toBe(null)
      await rig.turn('economy', true)
      expect([gold(), store?.record.players[GUEST]?.gold]).toStrictEqual([[7, 7], 7])
    })

    await it('draws what it has to show, also where it was off as the game began', async () => {
      const rig = await play()
      const isDrawn = () => rig.both(({ game }) => game.scene().actors.some(({ name }) => name === `hud-${GOLD_SLOT}`))
      rig.leader.game.engine.buildInRun(false)
      expect([rig.isOn('economy'), isDrawn()]).toStrictEqual([
        [false, false],
        [false, false],
      ])
      await rig.turn('economy', true)
      rig.leader.game.scene().mapEvents.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: 7, playerId: GUEST })
      await rig.pass(400)
      expect(isDrawn()).toStrictEqual([true, true])
    })

    await it('counts on every map of the run, and at whoever comes through a door', async () => {
      const rig = await play([7, 5], {})
      await throughDoor(rig, 'cave')
      await rig.turn('combat-action', false)
      expect(rig.isOn('combat-action')).toStrictEqual([false, false])
      expect(namesOf(rig.guest).includes('LungeSystem')).toBe(false)
      const cave = rig.leader.game.engine.together && loaderOf(rig.leader).mapElsewhere('cave')
      expect(cave?.world.systemManager.systems.some((one) => one.constructor.name === 'DefeatSystem')).toBe(false)
      // In the middle of the door.
      const door = throughDoor(rig, 'room')
      rig.say('combat-action', true)
      await door
      await rig.pass(600)
      expect(rig.isOn('combat-action')).toStrictEqual([true, true])
      expect(
        rig.both((device) => namesOf(device).includes('KnockbackSystem') || namesOf(device).includes('LungeSystem')),
      ).toStrictEqual([true, true])
      expect(rig.both(({ game }) => heroOf(game.scene(), ME)?.has(WeaponComponent) ?? null)[1]).toBe(null)
    })

    await it('does not change how many can play', async () => {
      const rig = await play()
      await rig.set('game-ui', 'players', 2)
      const players = () => rig.both((device) => loaderOf(device).runProject?.gameSystems?.['game-ui']?.config?.players)
      expect(players()).toStrictEqual([4, 4])
      await rig.turn('audio', true)
      expect([players(), rig.isOn('audio')]).toStrictEqual([
        [4, 4],
        [true, true],
      ])
    })

    await it('is there for a friend who comes in after somebody built alone', async () => {
      const rig = await play([7, 5], { things: [{ id: 'guard', at: [9, 9], components: GUARD }] })
      rig.leave()
      await rig.pass(300)
      await rig.turn('combat-action', false)
      await rig.turn('tasks', true)
      const line = rig.newLine()
      rig.engine.together.lead(line.host, { name: 'Fox', place: 1 })
      const along = rig.guest.game.engine.together.playAlong(line.guest)
      await rig.pass(1500)
      expect([along.problem, rig.isOn('combat-action'), rig.isOn('tasks')]).toStrictEqual([
        null,
        [false, false],
        [true, true],
      ])
      const has = (name: string) => rig.both((device) => namesOf(device).includes(name))
      expect([has('LungeSystem'), has('TaskSystem')]).toStrictEqual([
        [false, false],
        [true, true],
      ])
      expect(rig.both((device) => bodyAt(device, 'guard')?.has(HostileComponent))).toStrictEqual([false, false])
    })

    await it('ends the music everywhere, and begins it again', async () => {
      const song = { id: 'song', name: 'song', path: 'song.ogg', kind: 'music' } as const
      const heard: string[][] = []
      const rig = await play([7, 5], {
        onOpened: ({ data, maps, engine }) => {
          data.sounds = [song]
          data.gameSystems = withGameSystemEnabled(data.gameSystems, 'audio', true)
          maps.room.music = { soundId: 'song' }
          const said: string[] = []
          heard.push(said)
          const service = {
            isReady: true,
            play() {},
            holdMusic() {},
            currentMusic: () => null,
            startMusic: ({ id }: { id: string }) => void said.push(id),
            stopMusic: () => void said.push('stop'),
          }
          const { sounds } = (engine as unknown as { loader: { sounds: object } }).loader
          Object.assign(sounds, { service, load: async () => {}, take: async () => {}, dispose: async () => {} })
        },
      })
      for (const said of heard) said.length = 0
      await rig.turn('audio', false)
      // Whoever builds hears nothing.
      expect(heard).toStrictEqual([['stop'], ['stop']])
      await rig.turn('audio', true)
      expect(heard).toStrictEqual([['stop'], ['stop', 'song']])
    })
  })
}
