import { describe, expect, it } from '@gjsify/unit'
import { Entity, EventEmitter, Logger, Scene } from 'excalibur'

import { ActionRunComponent, type FrameKind } from '../components/action-run.component.ts'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { EventActionsComponent } from '../components/event-actions.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { applyRoutineRemove, applyRoutineUpsert } from '../sync/project-operations.ts'
import { type ActionData, MAX_STEPS_PER_RUN } from '../types/data/ActionData.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import type { RoutineDefinition } from '../types/data/routines.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { heard } from '../utils/heard.fixture.ts'
import { EventActionSystem } from './event-action.system.ts'

/** A step that only reports: everything below asserts on the order of these. */
const say = (name: string): ActionData => ({ id: name, type: 'play-sfx', sound: name })
const wait: ActionData = { id: 'w', type: 'wait', ms: 10 }
const call = (routineId: string): ActionData => ({ id: `call-${routineId}`, type: 'call-routine', routineId })
const routine = (id: string, actions: ActionData[]): RoutineDefinition => ({ id, name: id, actions })
const ask = (id: string, yes: ActionData[]): ActionData => ({
  id,
  type: 'ask',
  prompt: id,
  options: [
    { id: 'yes', label: 'Yes', actions: yes },
    { id: 'no', label: 'No', actions: [] },
  ],
})

/** Collects warnings for the length of `body`. */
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

function rig(actions: ActionData[], routines: RoutineDefinition[], items: ItemDefinition[] = []) {
  // The project as the store holds it: routines are read from here, live.
  const project = { routines } as unknown as GameProjectData
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  const entity = new Entity()
  entity.addComponent(new EventActionsComponent(actions))
  scene.world.add(entity)
  const store = new GameSaveStateComponent()
  store.commit((record) => {
    const bag = Object.fromEntries(items.map((i) => [i.id, 1]))
    record.players.ana = {
      mapId: null,
      tileX: null,
      tileY: null,
      facing: null,
      bag,
      gold: 0,
      equipped: {},
      components: {},
      wentOff: [],
    }
  })
  SessionState.set(scene, store)
  const sys = new EventActionSystem(events, undefined, undefined, 'ana', items, () => project.routines ?? [])
  sys.onInitialize(scene.world, scene)
  const seen: string[] = []
  events.on(EngineEvent.PLAY_SFX_REQUESTED, (p) => seen.push(p.sound))
  const asked: string[] = []
  events.on(EngineEvent.ASK_REQUESTED, (p) => asked.push(heard(p.prompt)))
  return {
    project,
    scene,
    seen,
    asked,
    fire: () => events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button' }),
    answer: (optionId: string) => {
      events.emit(EngineEvent.ASK_ANSWERED, { optionId })
      sys.onUpdate(16)
    },
    tick: () => sys.onUpdate(16),
    running: () => entity.has(ActionRunComponent),
    frames: (): (FrameKind | undefined)[] => entity.get(ActionRunComponent)?.frames.map((f) => f.kind) ?? [],
  }
}

export default async () => {
  await describe('call-routine', async () => {
    await it('runs the routine and carries on after the call', async () => {
      const r = rig([say('before'), call('greet'), say('after')], [routine('greet', [say('hello')])])
      r.fire()
      expect(r.seen).toStrictEqual(['before', 'hello', 'after'])
      expect(r.running()).toBe(false)
    })

    await it('walks the list as a frame of its own kind, and holds the controls while it waits', async () => {
      const r = rig([call('greet'), say('after')], [routine('greet', [wait, say('hello')])])
      r.fire()
      expect(r.frames()).toStrictEqual(['list', 'routine'])
      expect(!!SessionState.get(r.scene, ControlLockComponent)).toBe(true)
      r.tick()
      expect(r.seen).toStrictEqual(['hello', 'after'])
      expect(!!SessionState.get(r.scene, ControlLockComponent)).toBe(false)
    })

    await it('runs the same routine again once the first call is over', async () => {
      const list: ActionData[] = [call('greet'), { id: 'r', type: 'repeat', times: 2, actions: [call('greet')] }]
      const r = rig(list, [routine('greet', [say('hello')])])
      const logged = warnings(r.fire)
      expect(r.seen).toStrictEqual(['hello', 'hello', 'hello'])
      expect(logged).toStrictEqual([])
    })

    await it('pushes no frame for an empty routine', async () => {
      const r = rig([call('empty'), wait], [routine('empty', [])])
      r.fire()
      expect(r.frames()).toStrictEqual(['list'])
    })

    await it('ends the whole run on a stop inside the routine, like a stop inside any block', async () => {
      const r = rig([call('greet'), say('after')], [routine('greet', [say('hello'), { id: 's', type: 'stop' }])])
      r.fire()
      expect(r.seen).toStrictEqual(['hello'])
      expect(r.running()).toBe(false)
    })
  })

  await describe('call-routine — calls that are skipped', async () => {
    await it('skips an unknown and an unpicked routine, says so once each, and goes on', async () => {
      const loop: ActionData = { id: 'r', type: 'repeat', times: 5, actions: [call('gone'), call('')] }
      const r = rig([loop, say('after')], [])
      const logged = warnings(r.fire)
      expect(r.seen).toStrictEqual(['after'])
      expect(logged.length).toBe(2)
      expect(logged[0].includes('"gone"')).toBe(true)
    })

    await it('refuses a routine that calls itself, once, and finishes the outer one', async () => {
      const self = routine('self', [say('in'), call('self'), call('self'), say('out')])
      const r = rig([call('self'), say('after')], [self])
      const logged = warnings(r.fire)
      expect(r.seen).toStrictEqual(['in', 'out', 'after'])
      expect(logged.length).toBe(1)
      expect(logged[0].includes('already running')).toBe(true)
    })

    await it('refuses a routine that reaches itself through another, also from inside a block', async () => {
      const back: ActionData = { id: 'r', type: 'repeat', times: 3, actions: [call('a')] }
      const r = rig(
        [call('a'), say('after')],
        [routine('a', [say('a'), call('b')]), routine('b', [say('b'), back, say('b-end')])],
      )
      const logged = warnings(r.fire)
      expect(r.seen).toStrictEqual(['a', 'b', 'b-end', 'after'])
      expect(logged.length).toBe(1)
    })

    await it('leaves a pile of calls that never recurs to the step budget', async () => {
      // Each routine calls the next one 99 times: no ring, yet 99³ steps.
      const nine9 = (id: string): ActionData => ({ id: 'r', type: 'repeat', times: 99, actions: [call(id)] })
      const inert: ActionData = { id: 'n', type: 'wait', ms: 0 }
      const r = rig(
        [nine9('a'), say('after')],
        [routine('a', [nine9('b')]), routine('b', [nine9('c')]), routine('c', [inert])],
      )
      const logged = warnings(() => {
        r.fire()
        for (let i = 0; i < 200 && r.running(); i++) r.tick()
      })
      expect(r.running()).toBe(false)
      expect(r.seen).toStrictEqual([])
      expect(logged.length).toBe(1)
      expect(logged[0].includes(String(MAX_STEPS_PER_RUN))).toBe(true)
    })
  })

  await describe('call-routine — edits while a run is in progress', async () => {
    await it('finishes the run on the lists it began with and starts the next one on the new ones', async () => {
      const r = rig([call('a'), call('b')], [routine('a', [wait, say('a-old')]), routine('b', [say('b-old')])])
      r.fire()
      applyRoutineUpsert(r.project, routine('a', [say('a-new')]))
      applyRoutineUpsert(r.project, routine('b', [say('b-new')]))
      r.tick()
      // `b` was not entered yet when the edit came, and still runs as it was.
      expect(r.seen).toStrictEqual(['a-old', 'b-old'])
      r.fire()
      expect(r.seen.slice(2)).toStrictEqual(['a-new', 'b-new'])
    })

    await it('finishes a routine that is removed under it', async () => {
      const r = rig([call('a')], [routine('a', [wait, say('a')])])
      r.fire()
      applyRoutineRemove(r.project, 'a')
      r.tick()
      expect(r.seen).toStrictEqual(['a'])
    })

    await it('finds the first routine of a project that had none when the scene was built', async () => {
      const r = rig([call('a')], [])
      r.project.routines = undefined
      applyRoutineUpsert(r.project, routine('a', [say('a')]))
      r.fire()
      expect(r.seen).toStrictEqual(['a'])
    })
  })

  await describe('call-routine — questions', async () => {
    const inn = routine('inn', [say('pay'), ask('Which bed?', [say('sleep')]), say('bye')])

    await it('lets a routine ask where a question is allowed', async () => {
      const r = rig([call('inn'), say('after')], [inn])
      r.fire()
      expect(r.asked).toStrictEqual(['Which bed?'])
      r.answer('yes')
      expect(r.seen).toStrictEqual(['pay', 'sleep', 'bye', 'after'])
    })

    await it('lets it ask inside an answer too, called directly or by another', async () => {
      const outer = routine('outer', [call('inn')])
      for (const id of ['inn', 'outer']) {
        const r = rig([ask('Rest?', [call(id), say('answered')]), say('after')], [inn, outer])
        r.fire()
        r.answer('yes')
        expect(r.asked).toStrictEqual(['Rest?', 'Which bed?'])
        r.answer('yes')
        expect(r.seen).toStrictEqual(['pay', 'sleep', 'bye', 'answered', 'after'])
        expect(r.running()).toBe(false)
      }
    })

    await it('runs a routine without questions inside an answer', async () => {
      const r = rig([ask('Rest?', [call('greet')])], [routine('greet', [say('hello')])])
      r.fire()
      r.answer('yes')
      expect(r.seen).toStrictEqual(['hello'])
    })

    await it('opens the bag again for an item whose use calls for it', async () => {
      const horn: ItemDefinition = {
        id: 'horn',
        name: 'Horn',
        kind: 'thing',
        use: { actions: [say('toot'), call('bag'), call('greet')] },
      }
      const bag = routine('bag', [{ id: 'o', type: 'open-bag' }])
      const open: ActionData = { id: 'open', type: 'open-bag' }
      const r = rig([open, say('after')], [bag, routine('greet', [say('hello')])], [horn])
      r.fire()
      expect(r.asked.length).toBe(1)
      r.answer('bag-horn')
      expect(r.asked.length).toBe(2)
      r.answer('bag-close-0')
      expect(r.seen).toStrictEqual(['toot', 'hello', 'after'])
    })
  })
}
