/**
 * When `auto` lists start. Real trigger, sequencer and teleport systems in
 * the game's own order, on a scene without a canvas.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, Entity, type Engine, EventEmitter, Scene } from 'excalibur'

import { EntityStatesComponent } from '../components/entity-states.component.ts'
import {
  EventActionsComponent,
  SpawnOverrideComponent,
  TeleportComponent,
  TileTransformComponent,
  TriggerComponent,
} from '../components/index.ts'
import { MapResource } from '../resource/MapResource.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { EventActionSystem } from './event-action.system.ts'
import { FlagSystem } from './flag.system.ts'
import { PlayerSystem } from './player.system.ts'
import { StateSystem } from './state.system.ts'
import { TeleportSystem } from './teleport.system.ts'
import { TriggerSystem } from './trigger.system.ts'

/** The hero's placeholder picture needs a canvas; the Node leg has none, so that case skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const TICK = 100

// Every letter a thing gives here is an item of the project.
const ITEMS = ['a', 'b', 'c'].map((id) => ({ id, name: id, kind: 'thing' as const }))
const give = (itemId: string): ActionData => ({ id: itemId, type: 'give-item', itemId })
const WAIT: ActionData = { id: 'w', type: 'wait', ms: TICK * 3 }
const SET_SEEN: ActionData = { id: 's', type: 'set-flag', flag: 'seen', value: true }

interface Thing {
  on?: 'auto' | 'walk-onto'
  once?: boolean
  actions?: ActionData[]
  /** To which map; `true` = one that is there, `''` = nobody has chosen one. */
  teleport?: boolean | ''
  /** A state that empties the list once the flag `seen` is set. */
  unlessSeen?: boolean
}

function thing({ on = 'auto', once = false, actions = [], teleport = false, unlessSeen = false }: Thing): Entity {
  const entity = new Entity()
  entity.addComponent(new TileTransformComponent(1, 1, 'ground'))
  entity.addComponent(new TriggerComponent(on, once))
  if (actions.length > 0) entity.addComponent(new EventActionsComponent(actions))
  if (teleport !== false) entity.addComponent(new TeleportComponent(teleport ? 'cellar' : '', 0, 0))
  if (unlessSeen) {
    entity.addComponent(
      new EntityStatesComponent(
        [{ id: 'seen', when: { type: 'flag-is', flag: 'seen' }, components: [{ type: 'actions', actions: [] }] }],
        [{ type: 'actions', actions }],
      ),
    )
  }
  return entity
}

/** A map with `things` on it; `running` is a scene entered by a door, with the run carried along. */
function map(things: Thing[], { running = false, hero = false } = {}) {
  const scene = new Scene()
  scene.engine = { drawWidth: 640, drawHeight: 480 } as unknown as Engine
  const events = new EventEmitter<EngineEventMap>()
  const entities = things.map(thing)
  for (const entity of entities) scene.world.add(entity)
  if (running) applyRuntimeMode(scene, true)

  const given: string[] = []
  events.on(EngineEvent.ITEM_PICKED_UP, ({ itemId }) => given.push(itemId))
  let fired = 0
  events.on(EngineEvent.TRIGGER_FIRED, () => fired++)

  const mapResource = new MapResource('maps/room.json', { headless: true })
  ;(mapResource as unknown as { _mapData: unknown })._mapData = {
    id: 'room',
    name: 'room',
    columns: 8,
    rows: 8,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [],
    objectPlacements: [],
    layers: [],
  }
  if (hero) SessionState.set(scene, new SpawnOverrideComponent(4, 4))
  const systems = [
    // In the game's order: states resolve first in a frame.
    new StateSystem(),
    ...(hero ? [new PlayerSystem(mapResource, events)] : []),
    new TriggerSystem(events),
    new EventActionSystem(events, undefined, undefined, undefined, ITEMS),
    new TeleportSystem(events),
    new FlagSystem(events),
  ]
  for (const system of systems) {
    scene.world.add(system)
    system.onInitialize(scene.world, scene)
  }
  const tick = (times = 1) => {
    for (let i = 0; i < times; i++) for (const system of systems) system.onUpdate(TICK)
  }
  return {
    scene,
    events,
    entities,
    given,
    tick,
    fired: () => fired,
    play: () => applyRuntimeMode(scene, true),
    stop: () => applyRuntimeMode(scene, false),
  }
}

export default async () => {
  await describe('TriggerSystem — auto', async () => {
    await it('starts nothing while editing', async () => {
      const game = map([{ actions: [give('a')] }])
      game.tick(5)
      expect(game.fired()).toBe(0)
    })

    await it('starts once a run begins, after one frame', async () => {
      const game = map([{ actions: [give('a')] }])
      game.tick()
      game.play()
      game.tick()
      expect(game.given).toStrictEqual([])
      game.tick()
      expect(game.given).toStrictEqual(['a'])
      game.tick(5)
      expect(game.given).toStrictEqual(['a'])
    })

    await it('starts on a map entered during a run', async () => {
      const game = map([{ actions: [give('a')] }], { running: true })
      game.tick(5)
      expect(game.given).toStrictEqual(['a'])
    })

    await it('starts with the hero standing there', async () => {
      if (!DOM_AVAILABLE) return
      const game = map([{ actions: [give('a')] }], { running: true, hero: true })
      let hero: { visible: boolean; x: number } | null = null
      game.events.on(EngineEvent.TRIGGER_FIRED, () => {
        const actor = game.scene.world.entityManager.entities.find((e) => e.name === 'player')
        if (actor instanceof Actor) hero = { visible: actor.graphics.isVisible, x: actor.pos.x }
      })
      game.tick(2)
      expect(hero).toStrictEqual({ visible: true, x: 72 })
    })

    await it('starts again after Stop and Play and after Restart, `once` or not', async () => {
      const game = map([{ once: true, actions: [give('a')] }])
      game.play()
      game.tick(3)
      game.stop()
      game.tick()
      game.play()
      game.tick(3)
      expect(game.given).toStrictEqual(['a', 'a'])
      // Restart leaves and re-enters within one tick.
      game.stop()
      game.play()
      game.tick(3)
      expect(game.given).toStrictEqual(['a', 'a', 'a'])
    })

    await it('runs several lists one after another, in the order of the map', async () => {
      const game = map([{ actions: [WAIT, give('a')] }, { actions: [give('b')] }, { actions: [WAIT, give('c')] }])
      game.play()
      game.tick(2)
      expect(game.fired()).toBe(1)
      game.tick(20)
      expect(game.given).toStrictEqual(['a', 'b', 'c'])
    })

    for (const [name, first] of Object.entries({
      'at once': [SET_SEEN, give('a')],
      'after a wait': [WAIT, SET_SEEN, give('a')],
    })) {
      await it(`leaves out a waiting list whose state a flag set ${name} switched off`, async () => {
        const game = map([{ actions: first }, { unlessSeen: true, actions: [give('b')] }])
        game.play()
        game.tick(20)
        expect(game.given).toStrictEqual(['a'])
      })
    }

    await it('leaves out a list whose flag was set before the map was entered', async () => {
      const game = map([{ unlessSeen: true, actions: [give('b')] }], { running: true })
      game.events.emit(EngineEvent.FLAG_SET, { flag: 'seen', value: true })
      game.tick(5)
      expect(game.given).toStrictEqual([])
    })

    await it('drops a waiting thing that is no longer `auto`', async () => {
      const game = map([{ actions: [WAIT, give('a')] }, { actions: [give('b')] }])
      game.play()
      game.tick(2)
      game.entities[1].get(TriggerComponent)!.on = 'action-button'
      game.tick(20)
      expect(game.fired()).toBe(1)
      expect(game.given).toStrictEqual(['a'])
    })

    await it('forgets the waiting lists when a run ends', async () => {
      const game = map([{ actions: [WAIT, give('a')] }, { actions: [give('b')] }])
      game.play()
      game.tick(2)
      game.stop()
      game.tick(10)
      expect(game.given).toStrictEqual([])
    })

    for (const [name, door] of Object.entries<Thing>({
      'a teleport step': {
        actions: [{ id: 't', type: 'teleport', targetMapId: 'cellar', targetTileX: 0, targetTileY: 0 }],
      },
      'a teleport thing': { teleport: true },
    })) {
      await it(`drops the waiting lists when ${name} leaves the map`, async () => {
        const game = map([door, { actions: [give('b')] }])
        game.play()
        game.tick(10)
        expect(game.fired()).toBe(1)
        expect(game.given).toStrictEqual([])
      })
    }

    await it('lets the hero through a door only when its list did not stop', async () => {
      const doors = [
        [],
        [give('a')],
        [WAIT],
        [{ id: 'e', type: 'stop' }],
        [WAIT, { id: 'e', type: 'stop' }],
        [{ id: 'r', type: 'repeat', times: 2, actions: [{ id: 'e', type: 'stop' }] }],
      ] as ActionData[][]
      const left = doors.map((actions) => {
        const game = map([{ on: 'walk-onto', actions, teleport: true }])
        let count = 0
        game.events.on(EngineEvent.TELEPORT_REQUESTED, () => count++)
        game.play()
        game.events.emit(EngineEvent.PLAYER_TILE_CHANGED, {
          playerId: 'local',
          tileX: 1,
          tileY: 1,
          previous: null,
          facing: 'down',
        })
        game.tick(10)
        return count
      })
      expect(left).toStrictEqual([1, 1, 1, 0, 0, 0])
    })

    await it('says that a door leads nowhere yet, but not of one that is locked', async () => {
      const told = ([[], [give('a')], [{ id: 'e', type: 'stop' }]] as ActionData[][]).map((actions) => {
        const game = map([{ on: 'walk-onto', actions, teleport: '' }])
        const heard: string[] = []
        game.events.on(EngineEvent.TARGET_MISSING, () => heard.push('nowhere'))
        game.events.on(EngineEvent.TELEPORT_REQUESTED, () => heard.push('left'))
        game.play()
        game.events.emit(EngineEvent.PLAYER_TILE_CHANGED, {
          playerId: 'local',
          tileX: 1,
          tileY: 1,
          previous: null,
          facing: 'down',
        })
        game.tick(10)
        return heard.join()
      })
      expect(told).toStrictEqual(['nowhere', 'nowhere', ''])
    })

    await it('lets nobody through a door that could not run its list', async () => {
      const game = map([
        { on: 'walk-onto', actions: [WAIT] },
        { on: 'walk-onto', actions: [give('a')], teleport: true },
      ])
      let count = 0
      game.events.on(EngineEvent.TELEPORT_REQUESTED, () => count++)
      const step = () =>
        game.events.emit(EngineEvent.PLAYER_TILE_CHANGED, {
          playerId: 'local',
          tileX: 1,
          tileY: 1,
          previous: null,
          facing: 'down',
        })
      game.play()
      step()
      game.tick(10)
      expect([count, game.given]).toStrictEqual([0, []])
    })

    await it('lets a `once` trigger fire again in a new run', async () => {
      const game = map([{ on: 'walk-onto', once: true, actions: [give('a')] }])
      const step = () =>
        game.events.emit(EngineEvent.PLAYER_TILE_CHANGED, {
          playerId: 'local',
          tileX: 1,
          tileY: 1,
          previous: null,
          facing: 'down',
        })
      game.play()
      step()
      step()
      expect(game.given).toStrictEqual(['a'])
      game.stop()
      game.play()
      step()
      expect(game.given).toStrictEqual(['a', 'a'])
    })
  })
}
