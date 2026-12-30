/** Two maps of one run on the one bus of the engine: what happens on one is not answered on the other. */

import { Entity, type Engine as ExcaliburEngine, Scene } from 'excalibur'
import { describe, expect, it, on } from '@gjsify/unit'
import {
  ControlLockComponent,
  DialogueStateComponent,
  EventActionsComponent,
  emptyPlayerRecord,
  GameSaveStateComponent,
  PlayerComponent,
  RuntimeModeComponent,
} from '../components/index.ts'
import { DOM_AVAILABLE as RUNS_A_GAME, open as openEngine } from '../engine/played-project.ts'
import { bringToLife } from '../services/scene-life.ts'
import { seatPlayers } from '../services/seats.ts'
import { LeftThingsSystem } from '../systems/left-things.system.ts'
import type { ActionData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { EngineBus } from '../utils/engine-bus.ts'
import { GAME } from '../utils/harvest-game.fixture.ts'
import { RunRecord } from '../utils/run-record.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open } from '../utils/shipped-game.fixture.ts'
import { twoDevices } from './two-devices.fixture.ts'

type Visit = Awaited<ReturnType<typeof open>>

const isTextOpen = ({ scene }: Pick<Visit, 'scene'>) => SessionState.get(scene, DialogueStateComponent) !== null

/** Somebody on that map says it, in a list as an author writes it. */
function letSay({ scene, events, frame }: Visit, text: string): void {
  const says = { id: 's', type: 'show-text', text } as ActionData
  const holder = new Entity([new EventActionsComponent([says])])
  scene.world.add(holder)
  events.emit(EngineEvent.TRIGGER_FIRED, { entityId: holder.id, by: 'action-button', playerId: 'me' })
  frame(2)
}

/** Two maps of one run, each with the system that hands on what somebody leaves. Ana is on the first one. */
function leavingOnTwoMaps() {
  const [run, bus, engine] = [new RunRecord(), new EngineBus(), {} as ExcaliburEngine]
  const said: string[] = []
  bus.hearAll((type) => void said.push(type))
  const heard: number[] = [0, 0]
  const maps = heard.map((_, index) => {
    const events = bus.forMap()
    const scene = new Scene()
    scene.engine = engine
    bringToLife(engine, scene)
    SessionState.set(scene, new RuntimeModeComponent())
    SessionState.set(scene, new GameSaveStateComponent(run))
    const system = new LeftThingsSystem(events, [{ id: 'apple', name: 'Apple', kind: 'thing' }], 'ana')
    system.onInitialize(scene.world, scene)
    events.on(EngineEvent.THINGS_CHANGED_HANDS, () => void heard[index]++)
    return { scene, system }
  })
  maps[0].scene.world.add(new Entity([new PlayerComponent('ana')]))
  run.commit(({ players }) => {
    players.ana = emptyPlayerRecord()
    players.ben = { ...emptyPlayerRecord(), bag: { apple: 2 }, gold: 7 }
  })
  const bags = () => ['ana', 'ben'].map((id) => [run.record.players[id].bag, run.record.players[id].gold])
  return {
    bags,
    heard,
    second: maps[1].scene,
    said: () => said.splice(0),
    sit: (...playerIds: string[]) =>
      seatPlayers(
        engine,
        playerIds.map((playerId, place) => ({ playerId, source: { kind: 'gamepad', place } })),
        'ana',
      ),
    /** A few frames, in which every map takes its turn. */
    play: () => {
      for (let frame = 0; frame < 3; frame++) for (const { system } of maps) system.onUpdate(16)
    },
  }
}

export default async () => {
  await describe('two maps of one run', async () => {
    await it('open a text only where it is said, and outside one hears the map on the screen', async () => {
      if (!DOM_AVAILABLE) return
      const bus = new EngineBus()
      const outside: unknown[] = []
      bus.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void outside.push(text))
      const inn = await open(GAME, { mapId: 'inn', events: bus })
      const garden = await open(GAME, { events: bus, isElsewhere: true })
      inn.frame(3)
      garden.frame(3)
      letSay(garden, 'Far away')
      inn.frame(2)
      expect(isTextOpen(garden)).toBe(true)
      expect(isTextOpen(inn)).toBe(false)
      expect(outside).toStrictEqual([])
      letSay(inn, 'Here')
      expect(isTextOpen(inn)).toBe(true)
      expect(outside).toStrictEqual(['Here'])
    })
  })

  await describe('the things of somebody who leaves, while two maps are played', async () => {
    await it('change hands once for the run, there and back, and every map can say so', async () => {
      const game = leavingOnTwoMaps()
      const once = [
        EngineEvent.INVENTORY_CHANGED,
        EngineEvent.INVENTORY_CHANGED,
        EngineEvent.GOLD_CHANGED,
        EngineEvent.GOLD_CHANGED,
        EngineEvent.THINGS_CHANGED_HANDS,
      ]
      game.play()
      expect(game.bags()).toStrictEqual([
        [{ apple: 2 }, 7],
        [{}, 0],
      ])
      expect(game.said()).toStrictEqual(once)
      expect(game.heard).toStrictEqual([1, 1])
      game.sit('ana', 'ben')
      game.play()
      expect(game.bags()).toStrictEqual([
        [{}, 0],
        [{ apple: 2 }, 7],
      ])
      expect(game.said()).toStrictEqual(once)
      expect(game.heard).toStrictEqual([2, 2])
    })

    await it('stay with them as long as their hero stands on another map', async () => {
      const { second, play, bags } = leavingOnTwoMaps()
      const hero = new Entity([new PlayerComponent('ben')])
      second.world.add(hero)
      play()
      expect(bags()[1]).toStrictEqual([{ apple: 2 }, 7])
      hero.removeComponent(PlayerComponent, true)
      play()
      expect(bags()[1]).toStrictEqual([{}, 0])
    })

    await it('wait for the end of a text on another map, which may count on them', async () => {
      const { second, play, bags } = leavingOnTwoMaps()
      SessionState.set(second, new ControlLockComponent())
      play()
      expect(bags()[1]).toStrictEqual([{ apple: 2 }, 7])
      SessionState.unset(second, ControlLockComponent)
      play()
      expect(bags()[1]).toStrictEqual([{}, 0])
    })
  })

  await on('Gjs', async () => {
    await describe('whoever looks on while two maps of the run are played', async () => {
      await it('is told of the map that is led, and finds no text of the other one open', async () => {
        if (!DOM_AVAILABLE) return
        const rig = await twoDevices(GAME)
        const early = rig.device()
        early.join()
        rig.rest()
        const inn = await open(GAME, { mapId: 'inn', events: rig.events, isElsewhere: true })
        inn.frame(3)
        letSay(inn, 'Far away')
        rig.rest()
        const late = rig.device()
        late.join()
        rig.rest()
        expect(isTextOpen(inn)).toBe(true)
        for (const { said, stage } of [early, late]) {
          expect(said).toStrictEqual([])
          expect(stage !== null && isTextOpen(stage)).toBe(false)
        }
        inn.dispose()
      })
    })
  })

  await describe('a map that was left', async () => {
    await it('is not heard any more, neither outside nor on the next one', async () => {
      if (!RUNS_A_GAME) return
      const game = await openEngine()
      const { engine } = game
      engine.setRuntimeMode(true)
      game.frame(2)
      const room = game.scene()
      await engine.loadMap('cave', { keepRuntimeMode: true })
      expect(game.scene() === room).toBe(false)
      const heard: string[] = []
      engine.events.on(EngineEvent.SKIP_REQUESTED, () => void heard.push('outside'))
      engine.mapEvents?.on(EngineEvent.SKIP_REQUESTED, () => void heard.push('cave'))
      room.mapEvents.on(EngineEvent.SKIP_REQUESTED, () => void heard.push('room'))
      room.mapEvents.emit(EngineEvent.SKIP_REQUESTED, {})
      expect(heard).toStrictEqual([])
      engine.skipScene()
      expect(heard).toStrictEqual(['outside', 'cave'])
    })
  })
}
