import { describe, expect, it } from '@gjsify/unit'
import { Entity, EventEmitter, Scene } from 'excalibur'

import {
  ActionRunComponent,
  CameraFocusComponent,
  ControlLockComponent,
  EventActionsComponent,
} from '../components/index.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { EventActionSystem, MAX_STEPS_PER_TICK, type StepOutcome } from './event-action.system.ts'

function setup(actions: ActionData[] | null) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  const entity = new Entity()
  if (actions) entity.addComponent(new EventActionsComponent(actions))
  scene.world.add(entity)
  const items = ['potion', 'key'].map((id) => ({ id, name: id, kind: 'thing' as const }))
  const sys = new EventActionSystem(events, undefined, undefined, undefined, items)
  sys.onInitialize(scene.world, scene)
  const seen: string[] = []
  events.on(EngineEvent.SHOW_TEXT_REQUESTED, (p) => {
    seen.push(`text:${p.text}`)
    // No text box in this rig: close at once, as a dismissed one would.
    events.emit(EngineEvent.DIALOGUE_CLOSED, {})
  })
  events.on(EngineEvent.TELEPORT_REQUESTED, (p) => seen.push(`tp:${p.targetMapId}`))
  events.on(EngineEvent.ITEM_PICKED_UP, (p) => seen.push(`item:${p.itemId}x${p.qty}`))
  events.on(EngineEvent.FLAG_SET, (p) => seen.push(`flag:${p.flag}=${String(p.value)}`))
  events.on(EngineEvent.PLAY_SFX_REQUESTED, (p) => seen.push(`sfx:${p.sound}`))
  return { events, entity, seen }
}

export default async () => {
  await describe('EventActionSystem', async () => {
    await it('runs each action in order on TRIGGER_FIRED, mapped to engine events', async () => {
      const { events, entity, seen } = setup([
        { id: '1', type: 'show-text', text: 'hi' },
        { id: '2', type: 'give-item', itemId: 'potion', qty: 2 },
        { id: '3', type: 'set-flag', flag: 'opened', value: true },
        { id: '4', type: 'play-sfx', sound: 'chime' },
        // Last on purpose: a teleport step ends the run.
        { id: '5', type: 'teleport', targetMapId: 'dungeon', targetTileX: 3, targetTileY: 4 },
      ])
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button' })
      expect(seen).toStrictEqual(['text:hi', 'item:potionx2', 'flag:opened=true', 'sfx:chime', 'tp:dungeon'])
    })

    await it('says which music and mood the map has from now on, and passes over what it cannot', async () => {
      const { events, entity, seen } = setup([
        { id: '1', type: 'change-music', to: 'sound', soundId: 'sad' },
        { id: '2', type: 'change-music', to: 'sound', soundId: '' },
        { id: '3', type: 'change-music', to: 'silence', soundId: 'sad' },
        { id: '4', type: 'change-music', to: 'map' },
        { id: '5', type: 'change-mood', mood: 'night' },
        { id: '6', type: 'change-mood', mood: 'a mood of a newer app' as never },
        { id: '7', type: 'change-mood', mood: 'map' },
      ])
      events.on(EngineEvent.MUSIC_CHANGE_REQUESTED, ({ music }) => seen.push(JSON.stringify(music)))
      events.on(EngineEvent.MOOD_CHANGE_REQUESTED, ({ mood }) => seen.push(mood))
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button' })
      expect(seen).toStrictEqual(['{"soundId":"sad"}', 'null', '"map"', 'night', 'map'])
    })

    await it('gives no item it was not told about, says so and goes on', async () => {
      const { events, entity, seen } = setup([
        { id: '1', type: 'give-item', itemId: '' },
        { id: '2', type: 'give-item', itemId: 'gone', qty: 2 },
        { id: '3', type: 'set-flag', flag: 'opened', value: true },
      ])
      events.on(EngineEvent.ITEM_MISSING, (p) => seen.push(`missing:${p.itemId}`))
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button' })
      expect(seen).toStrictEqual(['missing:', 'missing:gone', 'flag:opened=true'])
    })

    await it('maps change-counter onto COUNTER_CHANGED with its signed amount', async () => {
      const { events, entity, seen } = setup([
        { id: '1', type: 'change-counter', flag: 'coins', amount: 2 },
        { id: '2', type: 'change-counter', flag: 'coins', amount: -1 },
      ])
      const changes: string[] = []
      events.on(EngineEvent.COUNTER_CHANGED, (p) => changes.push(`${p.flag}${p.amount > 0 ? '+' : ''}${p.amount}`))
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button' })
      expect(changes).toStrictEqual(['coins+2', 'coins-1'])
      expect(seen.length).toBe(0)
    })

    await it('defaults give-item qty to 1', async () => {
      const { events, entity, seen } = setup([{ id: '1', type: 'give-item', itemId: 'key' }])
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button' })
      expect(seen).toStrictEqual(['item:keyx1'])
    })

    await it('maps take-item and change-gold onto the acting player', async () => {
      const { events, entity } = setup([
        { id: '1', type: 'take-item', itemId: 'potion' },
        { id: '2', type: 'change-gold', amount: -3 },
        { id: '3', type: 'give-item', itemId: 'key', qty: 2 },
      ])
      const seen: string[] = []
      events.on(EngineEvent.ITEM_TAKEN, (p) => seen.push(`take:${p.itemId}x${p.qty}@${p.playerId}`))
      events.on(EngineEvent.GOLD_CHANGE_REQUESTED, (p) => seen.push(`gold:${p.amount}@${p.playerId}`))
      events.on(EngineEvent.ITEM_PICKED_UP, (p) => seen.push(`give:${p.itemId}x${p.qty}@${p.playerId}`))
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button', playerId: 'bo' })
      expect(seen).toStrictEqual(['take:potionx1@bo', 'gold:-3@bo', 'give:keyx2@bo'])
    })

    await it('starts a run for the local player when the trigger names none', async () => {
      const { events, entity } = setup([{ id: '1', type: 'take-item', itemId: 'potion' }])
      const who: Array<string | undefined> = []
      events.on(EngineEvent.ITEM_TAKEN, (p) => who.push(p.playerId))
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button' })
      expect(who).toStrictEqual(['local'])
    })

    await it('ignores a trigger from an entity without an actions component', async () => {
      const { events, entity, seen } = setup(null)
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'walk-onto' })
      expect(seen.length).toBe(0)
    })
  })

  await describe('EventActionSystem — ask', async () => {
    const opt = (id: string, actions: ActionData[]) => ({ id, label: { en: id, de: `${id}-de` }, actions })
    const list: ActionData[] = [
      {
        id: 'q',
        type: 'ask',
        prompt: { en: 'Sure?', de: 'Sicher?' },
        options: [
          opt('yes', [{ id: 'f', type: 'set-flag', flag: 'said', value: 'yes' }]),
          opt('no', [{ id: 'g', type: 'set-flag', flag: 'said', value: 'no' }]),
        ],
        cancelOptionId: 'no',
      },
      { id: 'after', type: 'play-sfx', sound: 'done' },
    ]

    function rig(locale?: string) {
      const events = new EventEmitter<EngineEventMap>()
      const scene = new Scene()
      const entity = new Entity()
      entity.addComponent(new EventActionsComponent(list))
      scene.world.add(entity)
      const sys = new EventActionSystem(events, { default: 'en', others: ['de'] }, locale)
      sys.onInitialize(scene.world, scene)
      const seen: string[] = []
      let requested: EngineEventMap[EngineEvent.ASK_REQUESTED] | null = null
      events.on(EngineEvent.ASK_REQUESTED, (p) => {
        requested = p
        seen.push('ask')
      })
      events.on(EngineEvent.FLAG_SET, (p) => seen.push(`flag:${String(p.value)}`))
      events.on(EngineEvent.PLAY_SFX_REQUESTED, (p) => seen.push(`sfx:${p.sound}`))
      const fire = () => events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button' })
      return { events, scene, sys, entity, seen, fire, request: () => requested }
    }

    await it('asks, waits with the controls locked, then enters the picked list and continues after it', async () => {
      const { events, scene, sys, entity, seen, fire, request } = rig()
      fire()
      expect(seen).toStrictEqual(['ask'])
      expect(request()?.prompt).toBe('Sure?')
      expect(request()?.cancelId).toBe('no')
      expect(entity.has(ActionRunComponent)).toBe(true)
      expect(SessionState.get(scene, ControlLockComponent) !== null).toBe(true)
      sys.onUpdate(16)
      expect(seen).toStrictEqual(['ask']) // no timer, no progress without an answer
      events.emit(EngineEvent.ASK_ANSWERED, { optionId: 'yes' })
      sys.onUpdate(16)
      expect(seen).toStrictEqual(['ask', 'flag:yes', 'sfx:done'])
      expect(entity.has(ActionRunComponent)).toBe(false)
      expect(SessionState.get(scene, ControlLockComponent) === null).toBe(true)
    })

    await it('resolves prompt and labels in the active language', async () => {
      const { fire, request } = rig('de')
      fire()
      expect(request()?.prompt).toBe('Sicher?')
      expect(request()?.options.map((o) => o.label)).toStrictEqual(['yes-de', 'no-de'])
    })

    await it('takes the cancel answer through the same path', async () => {
      const { events, sys, seen, fire } = rig()
      fire()
      events.emit(EngineEvent.ASK_ANSWERED, { optionId: 'no' })
      sys.onUpdate(16)
      expect(seen).toStrictEqual(['ask', 'flag:no', 'sfx:done'])
    })

    await it('drops a re-trigger and an unknown answer while the question is open', async () => {
      const { events, sys, seen, fire } = rig()
      fire()
      fire()
      events.emit(EngineEvent.ASK_ANSWERED, { optionId: 'nope' })
      sys.onUpdate(16)
      expect(seen).toStrictEqual(['ask'])
    })
  })

  await describe('EventActionSystem — localized text', async () => {
    function run(locale: string | undefined, languages = { default: 'en', others: ['de'] }, switchTo?: string) {
      const events = new EventEmitter<EngineEventMap>()
      const scene = new Scene()
      const entity = new Entity()
      entity.addComponent(
        new EventActionsComponent([
          {
            id: '1',
            type: 'show-text',
            text: { en: 'Hello', de: 'Hallo' },
            speaker: { en: 'Mido', de: 'Mido (Wächter)' },
          },
        ]),
      )
      scene.world.add(entity)
      const sys = new EventActionSystem(events, languages, locale)
      sys.onInitialize(scene.world, scene)
      if (switchTo !== undefined) sys.setLocale(switchTo)
      const seen: string[] = []
      events.on(EngineEvent.SHOW_TEXT_REQUESTED, (p) => seen.push(`${p.speaker}: ${p.text}`))
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button' })
      return seen
    }

    await it('shows the project default language when no locale is given', async () => {
      expect(run(undefined)).toStrictEqual(['Mido: Hello'])
    })

    await it('shows the requested language for text and speaker', async () => {
      expect(run('de')).toStrictEqual(['Mido (Wächter): Hallo'])
    })

    await it('falls back to the default language for an unknown locale', async () => {
      expect(run('fr')).toStrictEqual(['Mido: Hello'])
    })

    await it('switches language on a running system', async () => {
      expect(run(undefined, undefined, 'de')).toStrictEqual(['Mido (Wächter): Hallo'])
    })
  })

  await describe('EventActionSystem — sequencing', async () => {
    const flag = (n: number): ActionData => ({ id: `f${n}`, type: 'set-flag', flag: `f${n}`, value: true })
    const wait = (ms: number): ActionData => ({ id: `w${ms}`, type: 'wait', ms })
    const fire = (
      events: EventEmitter<EngineEventMap>,
      entity: Entity,
      by: 'action-button' | 'auto' = 'action-button',
    ) => events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by })

    function rig(
      actions: ActionData[],
      make: (events: EventEmitter<EngineEventMap>) => EventActionSystem = (e) => new EventActionSystem(e),
    ) {
      const events = new EventEmitter<EngineEventMap>()
      const scene = new Scene()
      const entity = new Entity()
      entity.addComponent(new EventActionsComponent(actions))
      scene.world.add(entity)
      const sys = make(events)
      sys.onInitialize(scene.world, scene)
      const seen: string[] = []
      events.on(EngineEvent.FLAG_SET, (p) => seen.push(p.flag))
      events.on(EngineEvent.SHOW_TEXT_REQUESTED, (p) => seen.push(`text:${p.text}`))
      const locked = () => SessionState.get(scene, ControlLockComponent) !== null
      const running = () => entity.has(ActionRunComponent)
      return { events, scene, entity, sys, seen, locked, running }
    }

    await it('resumes after wait at the step after it', async () => {
      const { events, entity, sys, seen, running } = rig([flag(1), wait(100), flag(2)])
      fire(events, entity)
      expect(seen).toStrictEqual(['f1'])
      expect(running()).toBe(true)
      sys.onUpdate(60)
      expect(seen).toStrictEqual(['f1'])
      sys.onUpdate(60)
      expect(seen).toStrictEqual(['f1', 'f2'])
      expect(running()).toBe(false)
    })

    await it('holds a show-text step until the text box closes', async () => {
      const text: ActionData = { id: 't', type: 'show-text', text: 'hi' }
      const { events, entity, sys, seen, locked, running } = rig([text, flag(1)])
      fire(events, entity)
      sys.onUpdate(16)
      expect(seen).toStrictEqual(['text:hi'])
      expect(running()).toBe(true)
      expect(locked()).toBe(true)
      events.emit(EngineEvent.DIALOGUE_CLOSED, {})
      sys.onUpdate(16)
      expect(seen).toStrictEqual(['text:hi', 'f1'])
      expect(running()).toBe(false)
      expect(locked()).toBe(false)
    })

    await it('does not wait when the text box closes inside the request', async () => {
      const text: ActionData = { id: 't', type: 'show-text', text: '' }
      const { events, entity, seen, running } = rig([text, flag(1)])
      events.on(EngineEvent.SHOW_TEXT_REQUESTED, () => events.emit(EngineEvent.DIALOGUE_CLOSED, {}))
      fire(events, entity)
      expect(seen).toStrictEqual(['text:', 'f1'])
      expect(running()).toBe(false)
    })

    await it('drops a trigger during a run instead of queueing or restarting it', async () => {
      const { events, entity, sys, seen } = rig([flag(1), wait(100), flag(2)])
      fire(events, entity)
      fire(events, entity)
      sys.onUpdate(100)
      sys.onUpdate(100)
      expect(seen).toStrictEqual(['f1', 'f2'])
    })

    await it('refuses a run on another entity while a blocking run waits', async () => {
      const { events, scene, entity, sys, seen } = rig([wait(100)])
      const other = new Entity()
      other.addComponent(new EventActionsComponent([flag(9)]))
      scene.world.add(other)
      fire(events, entity)
      fire(events, other, 'auto')
      expect(seen.length).toBe(0)
      sys.onUpdate(100)
      fire(events, other)
      expect(seen).toStrictEqual(['f9'])
    })

    await it('holds the control lock only while a blocking run waits', async () => {
      const { events, entity, sys, locked } = rig([wait(50)])
      expect(locked()).toBe(false)
      fire(events, entity)
      expect(locked()).toBe(true)
      sys.onUpdate(50)
      expect(locked()).toBe(false)
    })

    await it('never takes the lock for a list that finishes inside the trigger', async () => {
      const { events, entity, locked } = rig([flag(1)])
      fire(events, entity)
      expect(locked()).toBe(false)
    })

    await it('ends the run and releases the lock at a teleport step', async () => {
      const { events, entity, sys, seen, locked, running } = rig([
        wait(10),
        { id: 't', type: 'teleport', targetMapId: 'm', targetTileX: 1, targetTileY: 1 },
        flag(1),
      ])
      fire(events, entity)
      expect(locked()).toBe(true)
      sys.onUpdate(10)
      expect(seen.length).toBe(0)
      expect(running()).toBe(false)
      expect(locked()).toBe(false)
    })

    await it('passes over a teleport nobody picked a map for', async () => {
      const { events, entity, seen } = rig([
        { id: 't', type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0 },
        flag(1),
      ])
      let left = false
      events.on(EngineEvent.TELEPORT_REQUESTED, () => {
        left = true
      })
      let told = 0
      events.on(EngineEvent.TARGET_MISSING, () => told++)
      fire(events, entity)
      expect(left).toBe(false)
      // To whoever builds it: a player would take the silence for a broken game, and so would they.
      expect(told).toBe(1)
      expect(seen.length).toBe(1)
    })

    await it('gives the camera back with the controls, however the blocking run ends', async () => {
      const endings: ActionData[][] = [
        [wait(50), flag(1)],
        [wait(50), { id: 's', type: 'stop' }, wait(50)],
        [wait(50), { id: 't', type: 'teleport', targetMapId: 'm', targetTileX: 1, targetTileY: 1 }],
      ]
      for (const actions of endings) {
        const { events, scene, entity, sys, locked } = rig(actions)
        const looking = () => SessionState.get(scene, CameraFocusComponent) !== null
        fire(events, entity)
        SessionState.set(scene, new CameraFocusComponent('m', 3, 4, 400))
        sys.onUpdate(20)
        expect(looking()).toBe(true) // the run still waits: the camera stays
        sys.onUpdate(30)
        expect(looking()).toBe(false)
        expect(locked()).toBe(false)
      }
    })

    await it('keeps the lock with the scene it belongs to', async () => {
      const { events, entity } = rig([wait(50)])
      fire(events, entity)
      expect(SessionState.get(new Scene(), ControlLockComponent)).toBe(null)
    })

    await it('yields at the step budget so a self-entering list cannot hang the frame', async () => {
      class Looping extends EventActionSystem {
        public entered = 0
        protected override step(run: ActionRunComponent): StepOutcome {
          this.entered++
          return { kind: 'enter', actions: run.frames[0].actions }
        }
      }
      let sys: Looping | null = null
      const { events, entity } = rig([flag(1)], (e) => {
        sys = new Looping(e)
        return sys
      })
      fire(events, entity)
      expect(sys!.entered).toBe(MAX_STEPS_PER_TICK)
      sys!.onUpdate(16)
      expect(sys!.entered).toBe(MAX_STEPS_PER_TICK * 2)
    })

    await it('does no work when idle', async () => {
      const { sys, running } = rig([flag(1)])
      sys.onUpdate(16)
      expect(running()).toBe(false)
    })
  })
}
