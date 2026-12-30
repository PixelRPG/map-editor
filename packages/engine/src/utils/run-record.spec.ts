/** One memory for all maps of a run: what one map writes the others see, and a map that is left writes for itself. */

import { describe, expect, it } from '@gjsify/unit'
import { Entity, EventEmitter, Scene } from 'excalibur'
import { EntityStatesComponent } from '../components/entity-states.component.ts'
import { GameSaveStateComponent, initialSaveRecord } from '../components/game-save-state.component.ts'
import { HudStateComponent } from '../components/hud-state.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { DOM_AVAILABLE, open } from '../engine/played-project.ts'
import { EconomySystem, GOLD_SLOT } from '../systems/economy.system.ts'
import { FlagSystem } from '../systems/flag.system.ts'
import { StateSystem } from '../systems/state.system.ts'
import type { EntityState, FlagData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { RunRecord } from './run-record.ts'
import { SessionState } from './session-state.ts'

const FLAGS: FlagData[] = [{ id: 'lever', name: 'lever', kind: 'yes-no', initial: false, scope: 'game' }]
const PLACE = { mapId: 'forest', tileX: 1, tileY: 1, facing: 'down' }

/** A map with a gate that opens with the lever, and events of its own. */
function mapOf(run: RunRecord) {
  const scene = new Scene()
  const events = new EventEmitter<EngineEventMap>()
  SessionState.set(scene, new RuntimeModeComponent())
  SessionState.set(scene, new GameSaveStateComponent(run))
  const hero = new Entity()
  hero.addComponent(new PlayerComponent('ana'))
  scene.world.add(hero)
  const gate = new Entity()
  const open = { id: 'open', when: { flag: 'lever' }, components: [] } as EntityState
  gate.addComponent(new EntityStatesComponent([open], []))
  scene.world.add(gate)
  const systems = [new FlagSystem(events, FLAGS), new StateSystem(), new EconomySystem(events, [], 'ana')]
  for (const system of systems) system.onInitialize(scene.world, scene)
  const store = () => SessionState.get(scene, GameSaveStateComponent) as GameSaveStateComponent
  return {
    scene,
    events,
    store,
    tick: () => {
      for (const system of systems) system.onUpdate(16)
    },
    gate: () => gate.get(EntityStatesComponent)?.activeStateId ?? null,
    purse: () => SessionState.get(scene, HudStateComponent)?.values.get(GOLD_SLOT),
  }
}

export default async () => {
  await describe('one memory for all maps of a run', async () => {
    await it('opens a gate on one map with the lever of another', async () => {
      const run = new RunRecord(initialSaveRecord(FLAGS))
      const [village, forest] = [mapOf(run), mapOf(run)]
      forest.tick()
      expect(forest.gate()).toBe(null)
      village.events.emit(EngineEvent.FLAG_SET, { flag: 'lever', value: true })
      forest.tick()
      expect(forest.gate()).toBe('open')
    })

    await it('shows on every map what is in the purse', async () => {
      const run = new RunRecord(initialSaveRecord(FLAGS))
      const [village, forest] = [mapOf(run), mapOf(run)]
      village.store().commit(({ players }) => {
        players.ana = { ...village.store().playerRecord('ana'), gold: 7 }
      })
      forest.tick()
      expect(forest.purse()).toBe(7)
    })

    await it('counts who plays for all of them', async () => {
      const run = new RunRecord()
      const [village, forest] = [mapOf(run), mapOf(run)]
      const { revision } = forest.store()
      village.store().countPlaying(3)
      expect(forest.store().playing).toBe(3)
      expect(forest.store().revision === revision).toBe(false)
    })

    await it('begins anew on all of them', async () => {
      const run = new RunRecord(initialSaveRecord(FLAGS))
      const [village, forest] = [mapOf(run), mapOf(run)]
      village.events.emit(EngineEvent.FLAG_SET, { flag: 'lever', value: true })
      forest.tick()
      run.begin(initialSaveRecord(FLAGS))
      forest.tick()
      expect(forest.gate()).toBe(null)
      expect(village.store().flags.lever).toBe(false)
    })

    await it('hears nothing more of a map that is left', async () => {
      const run = new RunRecord(initialSaveRecord(FLAGS))
      const [village, forest] = [mapOf(run), mapOf(run)]
      forest.store().placePlayer('ana', PLACE)
      village.store().leaveRun()
      village.store().placePlayer('ana', { ...PLACE, tileX: 5 })
      village.events.emit(EngineEvent.FLAG_SET, { flag: 'lever', value: true })
      expect(forest.store().record.players.ana.tileX).toBe(1)
      expect(forest.store().flags.lever).toBe(false)
      // It goes on with what it knew, and with what it writes.
      expect(village.store().flags.lever).toBe(true)
      forest.store().placePlayer('ana', { ...PLACE, tileX: 2 })
      expect(village.store().record.players.ana.tileX).toBe(5)
    })
  })

  await describe('one memory for all maps of a run, in a game', async () => {
    await it('is the same through a door and a new game, and a scene that is left has no say in it', async () => {
      if (!DOM_AVAILABLE) return
      const game = await open()
      const { engine } = game
      const store = () => SessionState.get(game.scene(), GameSaveStateComponent) as GameSaveStateComponent
      engine.setRuntimeMode(true)
      game.frame(2)
      const [room, inRoom] = [game.scene(), store()]
      const { run } = inRoom
      await engine.loadMap('cave', { keepRuntimeMode: true })
      expect(game.scene() === room).toBe(false)
      expect(store().run === run).toBe(true)
      expect(inRoom.run === run).toBe(false)
      inRoom.commit(({ world }) => void Object.assign(world.flags, { count: 99 }))
      expect(store().flags.count === 99).toBe(false)

      const inCave = store()
      store().commit(({ world }) => void Object.assign(world.flags, { count: 50 }))
      await engine.newGame('cave')
      expect(store().run === run).toBe(true)
      expect(store().flags.count === 50).toBe(false)
      // Whoever tells a run from the next one goes by the component.
      expect(store() === inCave).toBe(false)
    })
  })
}
