/** Those at the screen and those at other devices are on one map, and somebody goes through a door. */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor, Scene } from 'excalibur'
import {
  DialogueStateComponent,
  PlayCameraComponent,
  PlayerNewsComponent,
  SaveNewsComponent,
  SaveSessionComponent,
  StatsRuntimeComponent,
  TapWalkComponent,
} from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { whose } from '../services/hero-arrival.ts'
import { learnedIn } from '../services/hinted-players.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { isRunPaused, pauseRun, resumeRun } from '../services/run-pause.ts'
import { isPutAway } from '../services/scene-life.ts'
import { seatPlayers } from '../services/seats.ts'
import { EngineEvent } from '../types/index.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'
import { SessionState } from '../utils/session-state.ts'
import { type Apart, apart } from './apart-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { later, SECOND, THIRD } from './seated-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

const whoIsOn = (scene?: Scene) => (scene ? heroesIn(scene).map(whose).sort() : null)
const both = [ME, THIRD].sort()

/** I and the third player are in the room, the second one is in the cave, each of the others at their own device. */
async function inTheRoom(options: Apart = {}) {
  const game = await apart({ here: [THIRD], ...options })
  const { loader, frame, scene } = game
  const arrived = async () => {
    for (let i = 0; i < 60 && loader.isChanging; i++) await later()
    expect(loader.isChanging).toBe(false)
    frame(2)
  }
  return {
    ...game,
    room: scene() as MapScene,
    arrived,
    /** `playerId` takes a door on `from`, or it takes everybody. */
    takes(playerId: string | undefined, targetMapId: string, from = scene() as MapScene, takesAll = false) {
      const door = { targetMapId, targetTileX: 8, targetTileY: 8, playerId, ...(takesAll && { takesAll }) }
      from.mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, door)
    },
    map: (id: string) => loader.mapElsewhere(id),
  }
}

export default async () => {
  await describe('a door on the map on the screen', async () => {
    if (!DOM_AVAILABLE) return

    await it('takes only whoever goes through it from another device', async () => {
      const { room, scene, takes, arrived, map, engine } = await inTheRoom()
      takes(THIRD, 'cellar')
      await arrived()
      expect([scene() === room, engine.currentMapId]).toStrictEqual([true, 'room'])
      expect([whoIsOn(room), whoIsOn(map('cellar'))]).toStrictEqual([[ME], [THIRD]])
      expect(SessionState.get(room, SaveSessionComponent)?.leaving).toBe(false)
    })

    await it('leaves me on the way I tapped when somebody else goes', async () => {
      const { room, takes, arrived, heroOf: my } = await inTheRoom()
      const walk = new TapWalkComponent({ tileX: 9, tileY: 9 })
      const isOnMyWay = () => my(ME).get(TapWalkComponent) === walk
      my(ME).addComponent(walk)
      takes(THIRD, 'cellar', room)
      expect(isOnMyWay()).toBe(true)
      await arrived()
      my(ME).addComponent(walk)
      takes(ME, 'cave', room)
      expect(my(ME).has(TapWalkComponent)).toBe(false)
      await arrived()
    })

    await it('takes the screen along with me, and the map before is played on', async () => {
      const { room, scene, takes, arrived, map, engine, steer, frame, heroOf: my } = await inTheRoom()
      const before = heroOf(room, THIRD)
      takes(ME, 'cellar')
      await arrived()
      const cellar = scene() as MapScene
      expect([engine.currentMapId, map('room') === room, map('cellar'), isPutAway(room)]).toStrictEqual([
        'cellar',
        true,
        undefined,
        false,
      ])
      expect([whoIsOn(cellar), whoIsOn(room)]).toStrictEqual([[ME], [THIRD]])
      expect([heroOf(room, THIRD) === before, tileOf(my(ME))]).toStrictEqual([true, [8, 8]])
      expect([room.isOutOfSight, cellar.isOutOfSight]).toStrictEqual([true, false])
      expect([mapEventsOf(room)?.isShown, mapEventsOf(cellar)?.isShown]).toStrictEqual([false, true])
      const { x } = (before as Actor).pos
      steer(THIRD, [1, 0])
      frame(10)
      expect((before as Actor).pos.x > x).toBe(true)
    })

    await it('leads me onto a map somebody plays on, and back to the one I left', async () => {
      const { room, cave, scene, takes, arrived, map, frame } = await inTheRoom()
      takes(ME, 'cave')
      await arrived()
      expect([scene() === cave, map('room') === room, map('cave')]).toStrictEqual([true, true, undefined])
      expect(whoIsOn(cave)).toStrictEqual([ME, SECOND].sort())
      takes(ME, 'room')
      await arrived()
      frame(4)
      expect([scene() === room, map('cave') === cave, map('room')]).toStrictEqual([true, true, undefined])
      expect([whoIsOn(room), whoIsOn(cave)]).toStrictEqual([both, [SECOND]])
      expect([room.isOutOfSight, cave.isOutOfSight, isPutAway(cave)]).toStrictEqual([false, true, false])
    })

    await it('takes all who sit at this device', async () => {
      const { room, scene, takes, arrived, engine } = await inTheRoom()
      seatPlayers(
        engine.excalibur,
        [
          { playerId: ME, source: { kind: 'keyboard', part: 'whole' } },
          { playerId: SECOND, source: { kind: 'line' } },
          { playerId: THIRD, source: { kind: 'line' } },
          { playerId: 'player-4', source: { kind: 'gamepad', place: 1 } },
        ],
        ME,
      )
      await arrived()
      takes('player-4', 'cellar')
      await arrived()
      expect([whoIsOn(scene()), whoIsOn(room)]).toStrictEqual([[ME, 'player-4'].sort(), [THIRD]])
    })

    await it('takes everybody when it is a list that leads away', async () => {
      const { room, scene, takes, arrived } = await inTheRoom()
      takes(ME, 'cellar', room, true)
      await arrived()
      expect([whoIsOn(scene()), isPutAway(room)]).toStrictEqual([both, true])
    })

    await it('leads to another place of the same map, and the others stay where they are', async () => {
      const { room, scene, takes, arrived, heroOf: my } = await inTheRoom()
      const third = heroOf(room, THIRD)
      const at = tileOf(third as Actor)
      takes(ME, 'room')
      await arrived()
      expect([scene() === room, heroOf(room, THIRD) === third, tileOf(third as Actor)]).toStrictEqual([true, true, at])
      expect(tileOf(my(ME))).toStrictEqual([8, 8])
    })

    await it('leads two one after the other, each where they went', async () => {
      const { room, scene, takes, arrived, map } = await inTheRoom()
      takes(THIRD, 'cave')
      takes(ME, 'cellar')
      await arrived()
      expect([whoIsOn(scene()), whoIsOn(map('cave')), isPutAway(room)]).toStrictEqual([[ME], [SECOND, THIRD], true])
    })

    await it('takes nobody along who has just come in when I leave a map nobody else is on', async () => {
      for (const target of ['cellar', 'cave']) {
        const { room, scene, cave, takes, arrived, map } = await inTheRoom({ here: [] })
        takes(SECOND, 'room', cave)
        takes(ME, target)
        await arrived()
        expect([whoIsOn(scene()), scene() === room, map('room') === room]).toStrictEqual([[ME], false, true])
        expect(whoIsOn(room)).toStrictEqual([SECOND])
      }
    })

    await it('that takes everybody who is left takes them, when the screen is gone', async () => {
      const { room, scene, takes, arrived, map } = await inTheRoom()
      takes(ME, 'cellar')
      takes(undefined, 'cave', room)
      await arrived()
      expect([whoIsOn(scene()), whoIsOn(map('cave')), isPutAway(room)]).toStrictEqual([[ME], [SECOND, THIRD], true])
    })

    await it('leaves me where I am when the other map cannot be shown', async () => {
      const { room, scene, takes, arrived, map, engine, heroOf: my, frame } = await inTheRoom()
      const at = tileOf(my(ME))
      const { goToScene } = engine.excalibur
      Object.assign(engine.excalibur, { goToScene: async () => Promise.reject(new Error('no picture')) })
      for (const target of ['cellar', 'cave']) {
        takes(ME, target)
        await arrived()
      }
      Object.assign(engine.excalibur, { goToScene })
      frame(2)
      expect([scene() === room, engine.currentMapId, tileOf(my(ME))]).toStrictEqual([true, 'room', at])
      expect([whoIsOn(room), whoIsOn(map('cave')), map('cellar')]).toStrictEqual([both, [SECOND], undefined])
      takes(ME, 'cave')
      await arrived()
      expect([whoIsOn(scene()), whoIsOn(map('room'))]).toStrictEqual([[ME, SECOND].sort(), [THIRD]])
    })

    await it('leads nobody anywhere when the run was stopped meanwhile', async () => {
      const { room, scene, takes, arrived, engine } = await inTheRoom()
      takes(ME, 'cellar')
      engine.setRuntimeMode(false)
      await arrived()
      expect([scene() === room, engine.currentMapId]).toStrictEqual([true, 'room'])
    })
  })

  await describe('what goes with the screen', async () => {
    if (!DOM_AVAILABLE) return

    await it('is the bag, the hearts and the time that was played, once', async () => {
      const { room, scene, takes, arrived, hurt, hp, give, player, frame } = await inTheRoom()
      hurt(ME, 2)
      give(ME, 'sword', 5)
      frame(60)
      const played = SessionState.get(room, SaveSessionComponent)?.playTimeMs ?? 0
      takes(ME, 'cave')
      await arrived()
      const session = SessionState.get(scene(), SaveSessionComponent)
      const now = session?.playTimeMs ?? 0
      expect([now >= played, now < played + 200]).toStrictEqual([true, true])
      expect([hp(ME), player(ME)?.gold, player(ME)?.mapId]).toStrictEqual([3, 5, 'cave'])
    })

    await it('is a pause, and all maps wait for it', async () => {
      const { room, scene, takes, arrived, steer, frame } = await inTheRoom()
      pauseRun(room)
      takes(ME, 'cellar')
      await arrived()
      expect([isRunPaused(scene()), isRunPaused(room)]).toStrictEqual([true, false])
      const third = heroOf(room, THIRD) as Actor
      const { x } = third.pos
      steer(THIRD, [1, 0])
      frame(10)
      expect(third.pos.x).toBe(x)
      resumeRun(scene())
      frame(10)
      expect(third.pos.x > x).toBe(true)
    })

    await it('is what the game has to say about who plays', async () => {
      const { room, scene, takes, arrived } = await inTheRoom()
      const news = [{ playerId: THIRD, number: 3, kind: 'came' }] as never
      SessionState.set(room, new PlayerNewsComponent(news))
      takes(ME, 'cellar')
      await arrived()
      expect(SessionState.get(room, PlayerNewsComponent)).toBeNull()
      expect(SessionState.get(scene(), PlayerNewsComponent) === null).toBe(false)
    })

    await it('is not a text somebody else reads there', async () => {
      const { room, scene, takes, arrived } = await inTheRoom()
      room.mapEvents.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Drip.', playerId: THIRD } as never)
      const text = SessionState.get(room, DialogueStateComponent)
      expect(text === null).toBe(false)
      takes(ME, 'cellar')
      await arrived()
      expect(SessionState.get(room, DialogueStateComponent) === text).toBe(true)
      expect(SessionState.get(scene(), DialogueStateComponent)).toBeNull()
    })

    await it('is a save, as after every door', async () => {
      const { takes, arrived, saved } = await inTheRoom()
      await saved()
      takes(ME, 'cellar')
      await arrived()
      const files = await saved()
      expect(files.at(-1)?.record.players[ME]?.mapId).toBe('cellar')
      expect(files.at(-1)?.record.players[THIRD]?.mapId).toBe('room')
    })

    await it('is what is due to be saved, what I found out, and how near I am', async () => {
      const { room, scene, takes, arrived } = await inTheRoom()
      room.mapEvents.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Drip.', playerId: THIRD } as never)
      Object.assign(SessionState.get(room, SaveSessionComponent) ?? {}, { momentDue: true })
      SessionState.set(room, new SaveNewsComponent('saved'))
      SessionState.set(room, new PlayCameraComponent(2, 3))
      learnedIn(room).swung.add(ME)
      takes(ME, 'cellar')
      await arrived()
      const kept = (map: Scene) => {
        const { autosaveDue, momentDue } = SessionState.get(map, SaveSessionComponent) ?? {}
        return [autosaveDue, momentDue, SessionState.get(map, SaveNewsComponent)?.news !== null]
      }
      expect([kept(room), kept(scene())]).toStrictEqual([
        [false, false, false],
        [true, true, true],
      ])
      const { wishK = 0, restK = 0 } = SessionState.get(scene(), PlayCameraComponent) ?? {}
      expect([learnedIn(scene()).swung.has(ME), wishK - restK]).toStrictEqual([true, 1])
    })

    await it('is nobody who was away already: they come back where they were', async () => {
      const { room, scene, takes, arrived, away, back, frame, map } = await inTheRoom()
      away(THIRD)
      frame(2)
      expect(whoIsOn(room)).toStrictEqual([ME])
      takes(ME, 'cellar')
      await arrived()
      expect([whoIsOn(scene()), map('room') === room]).toStrictEqual([[ME], true])
      back(THIRD)
      frame(3)
      expect([whoIsOn(room), whoIsOn(scene())]).toStrictEqual([[THIRD], [ME]])
    })

    await it('is not somebody who is away: their map waits for them', async () => {
      const { room, scene, takes, arrived, away, back, frame, map } = await inTheRoom({ others: [SECOND] })
      takes(ME, 'cellar')
      away(THIRD)
      await arrived()
      frame(2)
      expect([whoIsOn(scene()), map('room') === room]).toStrictEqual([[ME], true])
      back(THIRD)
      frame(3)
      expect([whoIsOn(room), whoIsOn(scene())]).toStrictEqual([[THIRD], [ME]])
    })
  })

  await describe('hearts of somebody who stays', async () => {
    if (!DOM_AVAILABLE) return

    await it('are as they were', async () => {
      const { room, takes, arrived, hurt } = await inTheRoom()
      hurt(THIRD, 1)
      takes(ME, 'cellar')
      await arrived()
      expect(heroOf(room, THIRD)?.get(StatsRuntimeComponent)?.hp).toBe(4)
    })
  })
}
