/** Somebody who plays on a map beside the screen goes through a door there. */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor, Scene } from 'excalibur'
import {
  CompanionComponent,
  DoorTakenComponent,
  GameSaveStateComponent,
  PlacementIdComponent,
  SaveSessionComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { friendsOf } from '../format/save-record.ts'
import { sayHit } from '../services/body-name.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { whose } from '../services/hero-arrival.ts'
import { isPutAway } from '../services/scene-life.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { type Apart, apart, WHERE } from './apart-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { door, FOURTH, later, SECOND, THIRD } from './seated-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

const leadsAway = (id: string, targetMapId: string, ...before: unknown[]) => ({
  id,
  at: [1, 1] as const,
  components: [
    { type: 'trigger', on: 'action-button' },
    {
      type: 'actions',
      actions: [...before, { id: 'go', type: 'teleport', targetMapId, targetTileX: 8, targetTileY: 8 }],
    },
  ],
})
const ANN = {
  id: 'ann',
  at: [9, 9] as const,
  components: [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'movement', tilesPerSec: 4 },
  ],
}
const flag = (value: boolean) => ({ id: `flag-${value}`, type: 'set-flag', flag: 'found', value })
/** Two lists of the map itself: the second waits for the text of the first. */
const BY_ITSELF = [[{ id: 'hm', type: 'show-text', text: 'Hm.' }], [flag(true)]].map((actions, i) => ({
  id: `auto-${i}`,
  at: [10, i] as const,
  components: [
    { type: 'trigger', on: 'auto' },
    { type: 'actions', actions },
  ],
}))
const SPOT = {
  id: 'spot',
  at: [3, 3] as const,
  components: [
    { type: 'trigger', on: 'walk-onto' },
    { type: 'actions', actions: [flag(true)] },
  ],
}
const THINGS = [
  door('up', [WHERE[0], WHERE[1] - 2], 'room', [8, 8]),
  door('down', [1, 3], 'cellar', [8, 8]),
  door('round', [1, 5], 'cave', [3, 9]),
  // One reads first, and goes then.
  {
    id: 'slow',
    at: [1, 9] as const,
    components: [
      { type: 'trigger', on: 'action-button' },
      { type: 'actions', actions: [{ id: 'read', type: 'show-text', text: 'Mind the step.' }] },
      { type: 'teleport', targetMapId: 'cellar', targetTileX: 8, targetTileY: 8 },
    ],
  },
  door('nowhere', [1, 7], 'nowhere', [8, 8]),
  leadsAway('all', 'room'),
  leadsAway('told', 'room', { id: 'come', type: 'show-text', text: 'Come.' }),
  ANN,
]

const whoIsOn = (scene?: Scene) => (scene ? heroesIn(scene).map(whose).sort() : null)
const annsIn = (scene: Scene) =>
  scene.world.entities.filter((one) => one.isActive && one.get(PlacementIdComponent)?.id === 'ann')

async function inTheCave(options: Apart = {}) {
  const game = await apart({ things: THINGS, ...options })
  const { loader, frame, cave } = game
  return {
    ...game,
    cellar: () => loader.mapElsewhere('cellar'),
    /** Until every way that was begun is over. */
    async arrived() {
      for (let i = 0; i < 40 && loader.isChanging; i++) await later()
      expect(loader.isChanging).toBe(false)
      frame(2)
    },
    joins(playerId: string) {
      const [ann] = annsIn(cave)
      cave.mapEvents.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId: ann.id, playerId } as never)
      frame(2)
    },
    isFound: () => SessionState.get(cave, GameSaveStateComponent)?.record.world.flags.found === true,
    friends: (playerId: string) => friendsOf(game.player(playerId) ?? ({} as never)).length,
  }
}

export default async () => {
  await describe('a door on a map beside the screen', async () => {
    if (!DOM_AVAILABLE) return

    await it('leads whoever walks through it onto the screen, as they are, and ends the map nobody is on', async () => {
      const { cave, steer, frame, arrived, scene, hurtThere, hp, player } = await inTheCave()
      const room = scene()
      hurtThere(SECOND, 2)
      steer(SECOND, [0, -1])
      frame(30)
      steer(SECOND, [0, 0])
      await arrived()
      expect([scene() === room, isPutAway(cave)]).toStrictEqual([true, true])
      expect(whoIsOn(room)).toStrictEqual([ME, SECOND].sort())
      expect(tileOf(heroOf(room, SECOND) as Actor)).toStrictEqual([8, 8])
      expect([hp(SECOND), player(SECOND)?.mapId]).toStrictEqual([3, 'room'])
    })

    await it('leads to a map nobody has seen yet, and the others stay and play on', async () => {
      const { cave, cellar, setOff, arrived, scene, there, steer, frame } = await inTheCave({ others: [SECOND, THIRD] })
      setOff('down', SECOND)
      await arrived()
      expect([whoIsOn(scene()), whoIsOn(cave), whoIsOn(cellar())]).toStrictEqual([[ME], [THIRD], [SECOND]])
      const { x } = there(THIRD).pos
      steer(THIRD, [1, 0])
      frame(10)
      expect(there(THIRD).pos.x > x).toBe(true)
    })

    await it('leads to a map somebody plays on already, and that one goes on', async () => {
      const { cave, cellar, setOff, arrived } = await inTheCave({ others: [SECOND, THIRD] })
      setOff('down', SECOND)
      await arrived()
      const there = cellar()
      setOff('down', THIRD)
      await arrived()
      expect([cellar() === there, isPutAway(cave)]).toStrictEqual([true, true])
      expect(whoIsOn(cellar())).toStrictEqual([SECOND, THIRD])
    })

    await it('leads from the map it led to, too', async () => {
      const { cellar, setOff, arrived, scene } = await inTheCave()
      setOff('down', SECOND)
      await arrived()
      cellar()?.mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, {
        targetMapId: 'room',
        targetTileX: 8,
        targetTileY: 8,
        playerId: SECOND,
      })
      await arrived()
      expect([cellar(), whoIsOn(scene())]).toStrictEqual([undefined, [ME, SECOND].sort()])
    })

    await it('leads to another place of the same map, which goes on', async () => {
      const { cave, setOff, arrived, there, loader } = await inTheCave()
      setOff('round', SECOND)
      await arrived()
      expect([loader.mapElsewhere('cave') === cave, isPutAway(cave)]).toStrictEqual([true, false])
      expect([whoIsOn(cave), tileOf(there(SECOND))]).toStrictEqual([[SECOND], [3, 9]])
      expect(SessionState.get(cave, SaveSessionComponent)?.leaving).toBe(false)
    })

    await it('is the only one until they are there', async () => {
      const { cave, setOff, arrived } = await inTheCave()
      setOff('round', SECOND)
      setOff('down', SECOND)
      await arrived()
      expect(whoIsOn(cave)).toStrictEqual([SECOND])
    })

    await it('leads them alone also when the map is on the screen', async () => {
      const { cave, engine, setOff, arrived, scene, loader } = await inTheCave({ here: [THIRD] })
      const errors: string[] = []
      engine.events.on(EngineEvent.ERROR, ({ message }) => void errors.push(message))
      await engine.loadMap('cave', { keepRuntimeMode: true })
      setOff('nowhere', SECOND)
      await arrived()
      expect([scene() === cave, errors.length]).toStrictEqual([true, 1])
      setOff('up', SECOND)
      await arrived()
      expect([scene() === cave, whoIsOn(cave)]).toStrictEqual([true, [ME, THIRD].sort()])
      expect(whoIsOn(loader.mapElsewhere('room'))).toStrictEqual([SECOND])
    })

    await it('takes two who go two ways to where each of them goes', async () => {
      const { cellar, setOff, arrived, scene } = await inTheCave({ others: [SECOND, THIRD] })
      setOff('down', SECOND)
      setOff('up', THIRD)
      await arrived()
      expect([whoIsOn(cellar()), whoIsOn(scene())]).toStrictEqual([[SECOND], [ME, THIRD].sort()])
    })

    await it('leaves the way of somebody open who is still reading before they go', async () => {
      const { cave, cellar, setOff, arrived, scene, frame } = await inTheCave({ others: [SECOND, THIRD] })
      setOff('slow', SECOND)
      frame(2)
      setOff('up', THIRD)
      await arrived()
      expect([whoIsOn(cave), whoIsOn(scene())]).toStrictEqual([[SECOND], [ME, THIRD].sort()])
      cave.mapEvents.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
      frame(3)
      await arrived()
      expect(whoIsOn(cellar())).toStrictEqual([SECOND])
    })

    await it('takes everybody who is there when a list leads away', async () => {
      const { cave, setOff, arrived, scene, frame } = await inTheCave({ others: [SECOND, THIRD], here: [FOURTH] })
      setOff('all', SECOND)
      frame()
      await arrived()
      expect([whoIsOn(scene()), isPutAway(cave)]).toStrictEqual([[ME, SECOND, THIRD, FOURTH].sort(), true])
    })

    await it('takes along who walks with them, once, and nobody else’s friend', async () => {
      for (const [goes, isWith] of [
        [SECOND, true],
        [THIRD, false],
      ] as const) {
        const { cave, joins, setOff, arrived, scene, friends } = await inTheCave({ others: [SECOND, THIRD] })
        joins(SECOND)
        setOff('up', goes)
        await arrived()
        const [here] = annsIn(scene())
        expect([annsIn(scene()).length, annsIn(cave).length]).toStrictEqual(isWith ? [1, 0] : [0, 1])
        expect(here?.get(CompanionComponent)?.playerId).toBe(isWith ? SECOND : undefined)
        expect(friends(SECOND)).toBe(1)
      }
    })

    await it('keeps from harm who is on the way, and nobody else', async () => {
      const { cave, setOff, there, arrived } = await inTheCave({ others: [SECOND, THIRD] })
      setOff('down', SECOND)
      for (const playerId of [SECOND, THIRD]) {
        sayHit(cave.mapEvents, { target: there(playerId), source: there(playerId), amount: 1 })
      }
      expect([SECOND, THIRD].map((id) => there(id).get(StatsRuntimeComponent)?.hp)).toStrictEqual([5, 4])
      await arrived()
      expect(SessionState.get(cave, DoorTakenComponent)).toBe(null)
    })

    await it('lets nothing begin for who is on the way, and all of it for who stays', async () => {
      const [tileX, tileY] = SPOT.at
      const step = [EngineEvent.PLAYER_TILE_CHANGED, { tileX, tileY, previous: { tileX: 4, tileY } }] as const
      const press = [EngineEvent.PLAYER_ACTION_PRESSED, { tileX, tileY: tileY + 1, facing: 'up' }] as const
      for (const [[type, event], on] of [
        [step, 'walk-onto'],
        [press, 'action-button'],
      ] as const) {
        const spot = { ...SPOT, components: [{ type: 'trigger', on }, SPOT.components[1]] }
        const game = await inTheCave({ others: [SECOND, THIRD], things: [...THINGS, spot] })
        const { cave, setOff, arrived, frame, isFound } = game
        setOff('down', SECOND)
        for (const [playerId, isHeard] of [
          [SECOND, false],
          [THIRD, true],
        ] as const) {
          cave.mapEvents.emit(type, { ...event, playerId } as never)
          frame()
          expect(isFound()).toBe(isHeard)
        }
        await arrived()
      }
    })

    await it('takes no list from the others that still waits', async () => {
      const game = await inTheCave({ others: [SECOND, THIRD], things: [...THINGS, ...BY_ITSELF] })
      const { cave, setOff, arrived, frame, text, isFound } = game
      expect([text() === null, isFound()]).toStrictEqual([false, false])
      setOff('down', SECOND)
      await arrived()
      cave.mapEvents.emit(EngineEvent.SKIP_REQUESTED, {})
      frame(4)
      expect(isFound()).toBe(true)
    })

    await it('takes everybody a list leads away also when nobody is there any more to see it', async () => {
      const others = [SECOND, THIRD]
      const { cave, setOff, away, frame, player } = await inTheCave({ others })
      setOff('told', SECOND)
      frame(2)
      for (const playerId of others) away(playerId)
      frame(2)
      expect(cave.endWhatIsUnderWay('first')).toBe(true)
      expect(SessionState.get(cave, DoorTakenComponent)).toBe(null)
      expect(others.map((id) => player(id)?.mapId)).toStrictEqual(['room', 'room'])
    })

    await it('is a reason to save, and keeps nobody from saving after it', async () => {
      const { setOff, arrived, saved, frame, cave } = await inTheCave({ others: [SECOND, THIRD] })
      frame(400)
      await saved()
      setOff('down', SECOND)
      await arrived()
      expect(SessionState.get(cave, SaveSessionComponent)?.leaving).toBe(false)
      frame(400)
      const files = await saved()
      expect(files.map(({ mapName, record }) => [mapName, record.players[SECOND].mapId])).toStrictEqual([
        ['Room', 'cellar'],
      ])
    })

    await it('that leads nowhere leaves them where they are, and the next one works', async () => {
      const { cave, setOff, arrived, engine, scene, there } = await inTheCave()
      const errors: string[] = []
      engine.events.on(EngineEvent.ERROR, ({ message }) => void errors.push(message))
      setOff('nowhere', SECOND)
      await arrived()
      expect([errors.length, whoIsOn(cave), tileOf(there(SECOND))]).toStrictEqual([1, [SECOND], [...WHERE]])
      setOff('up', SECOND)
      await arrived()
      expect(whoIsOn(scene())).toStrictEqual([ME, SECOND].sort())
    })

    await it('to a map that cannot be built gives them back where they were, with their friend', async () => {
      const { cave, setOff, arrived, engine, there, joins, hurtThere } = await inTheCave()
      joins(SECOND)
      hurtThere(SECOND, 2)
      const { plugins } = engine.excalibur as unknown as { plugins: object[] }
      plugins.push({
        onScenePreInitialize() {
          throw new Error('no room')
        },
      })
      setOff('down', SECOND)
      await arrived()
      plugins.pop()
      expect([whoIsOn(cave), tileOf(there(SECOND)), annsIn(cave).length]).toStrictEqual([[SECOND], [...WHERE], 1])
      expect(there(SECOND).get(StatsRuntimeComponent)?.hp).toBe(3)
    })

    await it('leads nobody anywhere once the run is over', async () => {
      const { setOff, engine, cellar, arrived } = await inTheCave()
      setOff('down', SECOND)
      engine.setRuntimeMode(false)
      await arrived()
      expect(cellar()).toBe(undefined)
    })

    await it('takes the others along when one of them is gone on the way', async () => {
      const { setOff, sit, arrived, scene, cave } = await inTheCave({ others: [SECOND, THIRD] })
      setOff('all', SECOND)
      cave.update(scene().engine, 0)
      sit(SECOND)
      cave.update(scene().engine, 0)
      await arrived()
      expect(whoIsOn(scene())).toStrictEqual([ME, SECOND].sort())
    })
  })
}
