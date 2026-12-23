import { describe, expect, it } from '@gjsify/unit'
import { Actor, Entity, EventEmitter, Logger, Scene, vec } from 'excalibur'

import { ActionRunComponent } from '../components/action-run.component.ts'
import { CameraFocusComponent } from '../components/camera-focus.component.ts'
import { EventActionsComponent } from '../components/event-actions.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import type { MapData } from '../types/data/MapData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { EventActionSystem } from './event-action.system.ts'

type Look = Extract<ActionData, { type: 'camera-look-at' }>

const MAP = { id: 'village', columns: 20, rows: 10, tileWidth: 16, tileHeight: 16 } as MapData

const look = (fields: Partial<Look>): Look => ({ id: 'look', type: 'camera-look-at', target: 'placement', ...fields })
const chest = look({ targetPlacementId: 'chest', easeMs: 20, holdMs: 30 })
/** A step that only reports, so a spec can see how far the run got. */
const say = (name: string): ActionData => ({ id: name, type: 'play-sfx', sound: name })

function warnings(body: () => void): string[] {
  const logger = Logger.getInstance()
  const original = logger.warn
  const seen: string[] = []
  logger.warn = (...args: unknown[]) => void seen.push(args.join(' '))
  try {
    body()
  } finally {
    logger.warn = original
  }
  return seen
}

function rig(
  actions: ActionData[],
  { items = [], routine = [] }: { items?: ItemDefinition[]; routine?: ActionData[] } = {},
) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  applyRuntimeMode(scene, true)
  const trigger = new Entity()
  trigger.addComponent(new EventActionsComponent(actions))
  scene.world.add(trigger)
  // Two tiles in from the left, four down: tile (2, 3).
  const thing = new Actor({ pos: vec(2 * 16 + 8, 3 * 16 + 8) })
  thing.addComponent(new PlacementIdComponent('chest'))
  scene.world.add(thing)
  const sys = new EventActionSystem(
    events,
    undefined,
    undefined,
    'ana',
    items,
    () => [{ id: 'r', name: 'r', actions: routine }],
    () => MAP,
  )
  sys.onInitialize(scene.world, scene)
  const seen: string[] = []
  events.on(EngineEvent.PLAY_SFX_REQUESTED, (p) => seen.push(p.sound))
  return {
    scene,
    thing,
    seen,
    events,
    fire: () => events.emit(EngineEvent.TRIGGER_FIRED, { entityId: trigger.id, by: 'action-button' }),
    tick: (ms = 10) => sys.onUpdate(ms),
    running: () => trigger.has(ActionRunComponent),
    focus: () => {
      const f = SessionState.get(scene, CameraFocusComponent)
      return f ? [f.mapId, f.tileX, f.tileY, f.easeMs] : null
    },
  }
}

export default async () => {
  await describe('camera-look-at', async () => {
    await it('looks at where the thing stands now and waits ease plus hold', async () => {
      const r = rig([chest, say('after'), { id: 'w', type: 'wait', ms: 10 }])
      r.thing.pos = vec(7 * 16 + 1, 5 * 16 + 15)
      r.fire()
      expect(r.focus()).toStrictEqual(['village', 7, 5, 20])
      r.thing.pos = vec(8, 8)
      for (let i = 0; i < 4; i++) r.tick()
      expect(r.seen).toStrictEqual([])
      r.tick()
      expect(r.seen).toStrictEqual(['after'])
      // It stays on that tile until the next look or the end of the run.
      expect(r.focus()).toStrictEqual(['village', 7, 5, 20])
      r.tick()
      expect(r.running()).toBe(false)
      expect(r.focus()).toBe(null)
    })

    await it('takes 400 ms there and 600 ms standing when it names neither', async () => {
      const r = rig([look({ target: 'tile', tileX: 19, tileY: 9 }), say('after')])
      r.fire()
      expect(r.focus()).toStrictEqual(['village', 19, 9, 400])
      r.tick(999)
      expect(r.seen).toStrictEqual([])
      r.tick(1)
      expect(r.seen).toStrictEqual(['after'])
    })

    await it('eases back to the hero as a focus without a tile', async () => {
      const r = rig([chest, look({ id: 'back', target: 'player', easeMs: 10, holdMs: 0 }), say('after')])
      r.fire()
      r.tick(50)
      expect(r.focus()).toStrictEqual(['village', null, null, 10])
      r.tick()
      expect(r.seen).toStrictEqual(['after'])
    })

    await it('goes straight on when there is no time to wait', async () => {
      const r = rig([look({ targetPlacementId: 'chest', easeMs: 0, holdMs: 0 }), say('after')])
      r.fire()
      expect(r.seen).toStrictEqual(['after'])
    })

    await it('skips a look at nothing without waiting, and says each reason once', async () => {
      const nowhere = [
        look({ id: 'a', targetPlacementId: '' }),
        look({ id: 'b' }),
        look({ id: 'c', targetPlacementId: 'gone' }),
        look({ id: 'd', target: 'tile' }),
        look({ id: 'e', target: 'tile', tileX: 20, tileY: 0 }),
        look({ id: 'f', target: 'tile', tileX: 0, tileY: -1 }),
      ]
      const r = rig([{ id: 'loop', type: 'repeat', times: 3, actions: nowhere }, say('after')])
      const seen = warnings(r.fire)
      expect(r.seen).toStrictEqual(['after'])
      expect(r.running()).toBe(false)
      // `a` and `b` share a reason.
      expect(seen.length).toBe(5)
    })

    await it('skips a thing that was taken away', async () => {
      const r = rig([chest, say('after')])
      r.thing.kill()
      warnings(r.fire)
      expect(r.focus()).toBe(null)
      expect(r.seen).toStrictEqual(['after'])
    })

    await it('works inside if, repeat, an answer, an item in use and a routine', async () => {
      const inside: ActionData[] = [
        { id: 'r', type: 'repeat', times: 1, actions: [chest] },
        {
          id: 'i',
          type: 'if',
          condition: { type: 'flag-is', flag: '', equals: true },
          // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block; it holds a list, never a function.
          then: [],
          otherwise: [chest],
        },
      ]
      for (const block of [inside[0], inside[1]]) {
        const r = rig([block])
        r.fire()
        expect(r.focus()).toStrictEqual(['village', 2, 3, 20])
      }

      const answered = rig([
        {
          id: 'q',
          type: 'ask',
          prompt: 'q',
          options: [
            { id: 'yes', label: 'Yes', actions: [chest] },
            { id: 'no', label: 'No', actions: [] },
          ],
        },
      ])
      answered.fire()
      answered.events.emit(EngineEvent.ASK_ANSWERED, { optionId: 'yes' })
      answered.tick()
      expect(answered.focus()).toStrictEqual(['village', 2, 3, 20])

      const called = rig([{ id: 'c', type: 'call-routine', routineId: 'r' }], { routine: [chest] })
      called.fire()
      expect(called.focus()).toStrictEqual(['village', 2, 3, 20])

      const bag = rig([{ id: 'b', type: 'open-bag' }], {
        items: [{ id: 'glass', name: 'Glass', kind: 'thing', use: { actions: [chest] } }],
      })
      const store = new GameSaveStateComponent()
      store.commit((record) => {
        record.players.ana = {
          mapId: null,
          tileX: null,
          tileY: null,
          facing: null,
          bag: { glass: 1 },
          gold: 0,
          equipped: {},
          components: {},
          wentOff: [],
        }
      })
      SessionState.set(bag.scene, store)
      let options: string[] = []
      bag.events.on(EngineEvent.ASK_REQUESTED, (p) => {
        options = p.options.map((o) => o.id)
      })
      bag.fire()
      bag.events.emit(EngineEvent.ASK_ANSWERED, { optionId: options[0] })
      bag.tick()
      expect(bag.focus()).toStrictEqual(['village', 2, 3, 20])
    })

    await it('gives the camera back after a stop and a teleport', async () => {
      for (const end of [
        { id: 's', type: 'stop' },
        { id: 't', type: 'teleport', targetMapId: 'cave', targetTileX: 1, targetTileY: 1 },
      ] as ActionData[]) {
        const r = rig([chest, end])
        r.fire()
        r.tick(50)
        expect(r.running()).toBe(false)
        expect(r.focus()).toBe(null)
      }
    })

    await it('leaves no run behind on Stop', async () => {
      const r = rig([chest, say('after')])
      r.fire()
      applyRuntimeMode(r.scene, false)
      r.tick(100)
      expect(r.running()).toBe(false)
      expect(r.seen).toStrictEqual([])
    })
  })
}
