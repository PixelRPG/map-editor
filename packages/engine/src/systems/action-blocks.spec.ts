import { describe, expect, it } from '@gjsify/unit'
import { Entity, EventEmitter, Scene } from 'excalibur'

import { ActionRunComponent } from '../components/action-run.component.ts'
import { EventActionsComponent } from '../components/event-actions.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { MAX_STEPS_PER_RUN } from '../types/data/ActionData.ts'
import type { Condition } from '../types/data/Condition.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { EventActionSystem } from './event-action.system.ts'

/** A step that only reports: everything below asserts on the order of these. */
const say = (name: string): ActionData => ({ id: name, type: 'play-sfx', sound: name })

/** A step that costs a step and does nothing at all (`wait 0` never pends). */
const noop = (id: string): ActionData => ({ id, type: 'wait', ms: 0 })

interface RigOptions {
  /** What the one placement remembers, by flag id. */
  flags?: Record<string, boolean | number | string>
  /** Bags by player id, so a spec can show a condition reads ONE player's. */
  bags?: Record<string, Record<string, number>>
  /** The placement id the run is attached to; a thing-scoped flag is filed under it. */
  placementId?: string
}

function rig(actions: ActionData[], options: RigOptions = {}) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  const entity = new Entity()
  entity.addComponent(new EventActionsComponent(actions))
  if (options.placementId) entity.addComponent(new PlacementIdComponent(options.placementId))
  scene.world.add(entity)

  const store = new GameSaveStateComponent()
  store.commit((record) => {
    Object.assign(record.world.flags, options.flags ?? {})
    for (const [playerId, bag] of Object.entries(options.bags ?? {})) {
      record.players[playerId] = {
        mapId: null,
        tileX: null,
        tileY: null,
        facing: null,
        bag: { ...bag },
        gold: 0,
        equipped: {},
        components: {},
        wentOff: [],
      }
    }
  })
  SessionState.set(scene, store)

  const sys = new EventActionSystem(events)
  sys.onInitialize(scene.world, scene)
  const seen: string[] = []
  events.on(EngineEvent.PLAY_SFX_REQUESTED, (p) => seen.push(p.sound))
  let asked = 0
  events.on(EngineEvent.ASK_REQUESTED, () => {
    asked++
  })
  const fire = (playerId?: string) =>
    events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button', playerId })
  const answer = (optionId: string) => events.emit(EngineEvent.ASK_ANSWERED, { optionId })
  const running = () => entity.has(ActionRunComponent)
  const depth = () => entity.get(ActionRunComponent)?.frames.length ?? 0
  return { events, scene, entity, sys, seen, fire, answer, running, depth, asked: () => asked }
}

const hasKey: Condition = { type: 'has-item', itemId: 'key' }

/**
 * An `if` block, its branches given positionally. One builder rather than
 * a literal per case: the `then` key lints as a would-be thenable wherever
 * it is written with a value, and a parameter passed through is not.
 */
function ifBlock(condition: Condition, then: ActionData[], otherwise?: ActionData[]): ActionData {
  return {
    id: 'q',
    type: 'if',
    condition,
    then,
    ...(otherwise === undefined ? {} : { otherwise }),
  }
}

export default async () => {
  await describe('action blocks — if', async () => {
    const block = (condition: Condition, otherwise?: ActionData[]): ActionData =>
      ifBlock(condition, [say('then')], otherwise)

    await it('runs the then branch when the condition holds, and carries on after the block', async () => {
      const { fire, seen, running } = rig([block({ flag: 'open' }, [say('else')]), say('after')], {
        flags: { open: true },
      })
      fire()
      expect(seen).toStrictEqual(['then', 'after'])
      expect(running()).toBe(false)
    })

    await it('runs the otherwise branch when it does not', async () => {
      const { fire, seen } = rig([block({ flag: 'open' }, [say('else')]), say('after')], { flags: { open: false } })
      fire()
      expect(seen).toStrictEqual(['else', 'after'])
    })

    await it('skips a block with no otherwise instead of ending the run', async () => {
      const { fire, seen } = rig([block({ flag: 'open' }), say('after')], { flags: { open: false } })
      fire()
      expect(seen).toStrictEqual(['after'])
    })

    await it('treats an empty branch as a step done, pushing no frame', async () => {
      const empty = ifBlock({ flag: 'open' }, [], [say('else')])
      const { fire, seen, running } = rig([empty, say('after')], { flags: { open: true } })
      fire()
      expect(seen).toStrictEqual(['after'])
      expect(running()).toBe(false)
    })

    await it('reads a thing-scoped flag through the placement the run is attached to', async () => {
      const { scene, fire, seen } = rig([block({ flag: 'lit' }, [say('else')])], { placementId: 'lamp-1' })
      SessionState.get(scene, GameSaveStateComponent)!.commit((record) => {
        record.world.flags.lit = false
        record.world.things['lamp-1'] = { lit: true }
      })
      fire()
      expect(seen).toStrictEqual(['then'])
    })

    await it('asks about all bags together, whoever began', async () => {
      const list = [block(hasKey, [say('else')])]
      for (const [bags, says] of [
        [{ ana: { key: 1 }, bo: {} }, 'then'],
        [{ ana: {}, bo: {} }, 'else'],
      ] as const) {
        for (const who of ['ana', 'bo']) {
          const played = rig(list, { bags })
          played.fire(who)
          expect(played.seen).toStrictEqual([says])
        }
      }
    })
  })

  await describe('action blocks — repeat', async () => {
    const loop = (times: number, actions: ActionData[]): ActionData => ({ id: 'r', type: 'repeat', times, actions })

    await it('runs its body once per turn and then carries on', async () => {
      const { fire, seen, running } = rig([loop(3, [say('tick')]), say('after')])
      fire()
      expect(seen).toStrictEqual(['tick', 'tick', 'tick', 'after'])
      expect(running()).toBe(false)
    })

    await it('runs nothing for 0 turns and once for 1', async () => {
      const none = rig([loop(0, [say('tick')]), say('after')])
      none.fire()
      expect(none.seen).toStrictEqual(['after'])

      const one = rig([loop(1, [say('tick')]), say('after')])
      one.fire()
      expect(one.seen).toStrictEqual(['tick', 'after'])
    })

    await it('keeps one frame for the whole loop however many turns are left', async () => {
      const { fire, sys, depth, seen } = rig([loop(4, [{ id: 'w', type: 'wait', ms: 10 }, say('tick')])])
      fire()
      // Paused inside the first turn: the root list plus the loop's one frame.
      expect(depth()).toBe(2)
      sys.onUpdate(10)
      expect(depth()).toBe(2)
      sys.onUpdate(10)
      expect(seen).toStrictEqual(['tick', 'tick'])
      expect(depth()).toBe(2)
    })

    await it('resumes on the right turn when its body asks a question', async () => {
      const ask: ActionData = {
        id: 'q',
        type: 'ask',
        prompt: 'Again?',
        options: [
          { id: 'yes', label: 'yes', actions: [say('yes')] },
          { id: 'no', label: 'no', actions: [say('no')] },
        ],
      }
      const { fire, sys, answer, seen, asked, running } = rig([loop(2, [ask]), say('after')])
      fire()
      expect(asked()).toBe(1)
      answer('yes')
      sys.onUpdate(16)
      // The second turn asks again rather than falling out of the loop.
      expect(seen).toStrictEqual(['yes'])
      expect(asked()).toBe(2)
      answer('no')
      sys.onUpdate(16)
      expect(seen).toStrictEqual(['yes', 'no', 'after'])
      expect(running()).toBe(false)
    })
  })

  await describe('action blocks — stop', async () => {
    const stop: ActionData = { id: 's', type: 'stop' }

    await it('ends the whole run from inside a branch, not just that branch', async () => {
      const block = ifBlock({ flag: 'open' }, [say('then'), stop])
      const { fire, seen, running } = rig([block, say('after')], { flags: { open: true } })
      fire()
      expect(seen).toStrictEqual(['then'])
      expect(running()).toBe(false)
    })

    await it('ends a repeat on its first turn', async () => {
      const list: ActionData[] = [{ id: 'r', type: 'repeat', times: 9, actions: [say('tick'), stop] }, say('after')]
      const { fire, seen, running } = rig(list)
      fire()
      expect(seen).toStrictEqual(['tick'])
      expect(running()).toBe(false)
    })
  })

  await describe('action blocks — the run budget', async () => {
    await it('ends a repeat of repeats instead of running it to its authored end', async () => {
      // 99³ turns of an inert step: far past the budget, so finishing it
      // would mean the fence does not hold.
      const inner: ActionData = { id: 'r3', type: 'repeat', times: 99, actions: [noop('w')] }
      const middle: ActionData = { id: 'r2', type: 'repeat', times: 99, actions: [inner] }
      const outer: ActionData = { id: 'r1', type: 'repeat', times: 99, actions: [middle] }
      const { fire, sys, running, seen } = rig([outer, say('after')])
      fire()
      // Enough ticks to spend the budget several times over, nowhere near
      // enough to walk 99³ turns.
      for (let i = 0; i < 200 && running(); i++) sys.onUpdate(16)
      expect(running()).toBe(false)
      // The run ENDED: it did not fall through to the step after the loop.
      expect(seen.length).toBe(0)
      expect(MAX_STEPS_PER_RUN).toBe(20000)
    })

    await it('lets a long but finite loop finish, counting steps across ticks', async () => {
      const list: ActionData[] = [{ id: 'r', type: 'repeat', times: 99, actions: [noop('w')] }, say('after')]
      const { fire, sys, seen, running } = rig(list)
      fire()
      for (let i = 0; i < 20 && running(); i++) sys.onUpdate(16)
      expect(seen).toStrictEqual(['after'])
    })
  })
}
