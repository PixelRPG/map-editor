/**
 * The Skip control: when it is there, and that asking with it asks once and
 * does nothing else. Real input, sequencer, walk, text box and question
 * systems, in the game's own order.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons, Entity, type Engine, EventEmitter, Keys, Scene, type ScreenElement, type Vector } from 'excalibur'

import {
  ActionRunComponent,
  AskStateComponent,
  DialogueStateComponent,
  EventActionsComponent,
  SkipOfferComponent,
} from '../components/index.ts'
import { watchGamepads } from '../services/gamepads.ts'
import { standInPad } from '../services/pad-for-specs.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { SKIP_MIN_TARGET } from '../services/skip-layout.ts'
import { SKIP_OFFER_DELAY_MS } from '../services/skip-offer.ts'
import { setUiInset } from '../services/ui-inset.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { AskSystem } from './ask.system.ts'
import { DialogueSystem } from './dialogue.system.ts'
import { EventActionSystem } from './event-action.system.ts'
import { InputSystem } from './input.system.ts'
import { SkipControlSystem } from './skip-control.system.ts'

/** The control and the text box need a canvas; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'
const TICK = 100
const DELAY_TICKS = SKIP_OFFER_DELAY_MS / TICK

const text = (words = 'Hello'): ActionData => ({ id: `t-${words}`, type: 'show-text', text: words })
const wait = (ms: number): ActionData => ({ id: `w-${ms}`, type: 'wait', ms })
const flag: ActionData = { id: 'f', type: 'set-flag', flag: 'seen', value: true }
const door: ActionData = { id: 'd', type: 'teleport', targetMapId: 'cave', targetTileX: 1, targetTileY: 1 }
const ask: ActionData = {
  id: 'q',
  type: 'ask',
  prompt: 'Sure?',
  options: [
    { id: 'yes', label: 'Yes', actions: [] },
    { id: 'no', label: 'No', actions: [] },
  ],
  cancelOptionId: 'no',
}
const LONG = Array.from({ length: 80 }, () => 'word').join(' ')

async function game(actions: ActionData[], locale?: string) {
  await loadPixelFont()
  const keys = new Set<Keys>()
  const buttons = new Set<Buttons>()
  const scene = new Scene()
  scene.engine = {
    screen: {
      resolution: { width: 360, height: 720 },
      pixelRatio: 1,
      contentAreaOffset: { x: 0, y: 0 },
      worldToScreenCoordinates: (at: Vector) => at,
    },
    input: { keyboard: { isHeld: (key: Keys) => keys.has(key) } },
  } as unknown as Engine
  watchGamepads(scene.engine, () => [standInPad(buttons)])
  const events = new EventEmitter<EngineEventMap>()
  const control = new SkipControlSystem(events, undefined, locale)
  const systems = [
    new InputSystem(),
    new EventActionSystem(events),
    new DialogueSystem(events, () => true),
    new AskSystem(events),
    control,
  ]
  for (const system of systems) {
    scene.world.add(system)
    system.onInitialize(scene.world, scene)
  }
  applyRuntimeMode(scene, true)

  const things: Entity[] = []
  const start = (list: ActionData[] = actions) => {
    const thing = new Entity()
    thing.addComponent(new EventActionsComponent(list))
    scene.world.add(thing)
    things.push(thing)
    events.emit(EngineEvent.TRIGGER_FIRED, { entityId: thing.id, by: 'action-button' })
  }
  start()

  const heard = { requests: 0, flags: 0, answers: [] as string[], closed: 0 }
  events.on(EngineEvent.SKIP_REQUESTED, () => void heard.requests++)
  events.on(EngineEvent.FLAG_SET, () => void heard.flags++)
  events.on(EngineEvent.DIALOGUE_CLOSED, () => void heard.closed++)
  events.on(EngineEvent.ASK_ANSWERED, ({ optionId }) => void heard.answers.push(optionId))

  const tick = (times = 1) => {
    for (let i = 0; i < times; i++) for (const system of systems) system.onUpdate(TICK)
  }
  const drawn = () =>
    scene.world.entityManager.entities.filter((e) => e.name === 'skip-control' && e.isActive) as ScreenElement[]
  /** On screen, and the host is told the same. */
  const offered = () => {
    const shown = drawn().length
    expect(shown <= 1).toBe(true)
    expect(SessionState.get(scene, SkipOfferComponent) !== null).toBe(shown === 1)
    return shown === 1
  }
  const run = () => things.map((t) => t.get(ActionRunComponent)).find((r) => r !== undefined)
  const tap = (x: number, y: number) => events.emit(EngineEvent.POINTER_TAP, { screenPos: { x, y } })
  const tapControl = () => {
    const { pos, graphics } = drawn()[0]
    tap(pos.x + graphics.localBounds.width / 2, pos.y + graphics.localBounds.height / 2)
  }
  const box = () => SessionState.get(scene, DialogueStateComponent)
  const question = () => SessionState.get(scene, AskStateComponent)
  return {
    scene,
    events,
    keys,
    buttons,
    control,
    start,
    heard,
    tick,
    drawn,
    offered,
    run,
    tap,
    tapControl,
    box,
    question,
  }
}

/** `it`, on the leg that has a canvas. */
const inGame = (name: string, body: () => Promise<void>) =>
  it(name, async () => {
    if (DOM_AVAILABLE) await body()
  })

export default async () => {
  await describe('skip control — when it is there', async () => {
    await inGame('comes after the delay, not before', async () => {
      const g = await game([wait(60_000), flag])
      g.tick(DELAY_TICKS - 1)
      expect(g.offered()).toBe(false)
      g.tick()
      expect(g.offered()).toBe(true)
    })

    await inGame('never comes for a sign with one short text', async () => {
      const g = await game([text(), flag])
      g.tick(DELAY_TICKS * 10)
      expect(g.box() !== null).toBe(true)
      expect(g.offered()).toBe(false)
    })

    await inGame('comes for a conversation and leaves with its last line', async () => {
      const g = await game([text('One'), text('Two')])
      g.tick(DELAY_TICKS)
      expect(g.offered()).toBe(true)
      g.tap(10, 10)
      g.tick(3)
      expect(g.box()?.pages[0][0]).toBe('Two')
      expect(g.offered()).toBe(false)
    })

    await inGame('comes for a long text and leaves with its last page', async () => {
      const g = await game([text(LONG)])
      g.tick(DELAY_TICKS)
      expect(g.offered()).toBe(true)
      const pages = g.box()?.pages.length ?? 0
      expect(pages > 1).toBe(true)
      for (let i = 1; i < pages; i++) {
        g.tap(10, 10)
        g.tick(2)
      }
      expect(g.box()?.page).toBe(pages - 1)
      expect(g.offered()).toBe(false)
    })

    await inGame('is not there while a question is open, and back when the scene goes on', async () => {
      const g = await game([wait(2000), ask, wait(60_000)])
      g.tick(DELAY_TICKS)
      expect(g.offered()).toBe(true)
      g.tick(DELAY_TICKS)
      expect(g.question() !== null).toBe(true)
      expect(g.offered()).toBe(false)
      g.tick(DELAY_TICKS)
      expect(g.offered()).toBe(false)
      g.events.emit(EngineEvent.ASK_ANSWERED, { optionId: 'yes' })
      g.events.emit(EngineEvent.DIALOGUE_CLOSED, {})
      g.tick(2)
      expect(g.offered()).toBe(true)
    })

    await inGame('leaves when a door is entered', async () => {
      const g = await game([wait(60_000)])
      g.tick(DELAY_TICKS)
      g.events.emit(EngineEvent.TELEPORT_REQUESTED, { targetMapId: 'cave', targetTileX: 1, targetTileY: 1 })
      g.tick()
      expect(g.run() !== undefined).toBe(true)
      expect(g.offered()).toBe(false)
    })

    await inGame('is not there for a text before a door', async () => {
      const g = await game([text(), door])
      g.tick(DELAY_TICKS * 2)
      expect(g.offered()).toBe(false)
    })

    await inGame('never comes for a run that leaves the player the controls', async () => {
      const g = await game([wait(60_000)])
      const run = g.run()
      if (run) run.blocking = false
      g.tick(DELAY_TICKS * 2)
      expect(g.offered()).toBe(false)
    })

    await inGame('is gone while the scene is being skipped', async () => {
      const g = await game([wait(60_000)])
      g.tick(DELAY_TICKS)
      const run = g.run()
      if (run) run.skipping = true
      g.control.onUpdate()
      expect(g.offered()).toBe(false)
    })

    await inGame('goes with Stop, with Restart and with the map', async () => {
      for (const end of ['stop', 'restart', 'map'] as const) {
        const g = await game([wait(60_000)])
        g.tick(DELAY_TICKS)
        expect(g.offered()).toBe(true)
        if (end === 'map') g.control.dispose()
        else applyRuntimeMode(g.scene, false)
        expect(g.offered()).toBe(false)
        if (end !== 'restart') continue
        applyRuntimeMode(g.scene, true)
        g.tick(DELAY_TICKS)
        expect(g.offered()).toBe(false)
      }
    })

    await inGame('gives the next scene its own delay', async () => {
      const g = await game([wait(60_000)])
      g.tick(DELAY_TICKS)
      g.tapControl()
      g.tick(2)
      expect(g.run()).toBe(undefined)
      g.start([wait(60_000)])
      g.tick(DELAY_TICKS - 1)
      expect(g.offered()).toBe(false)
      g.tick()
      expect(g.offered()).toBe(true)
    })
  })

  await describe('skip control — asking', async () => {
    await inGame('a tap asks once and closes nothing else', async () => {
      const g = await game([text('One'), text('Two'), flag, ask])
      g.tick(DELAY_TICKS)
      g.tapControl()
      // Gone with the tap, not a frame later.
      expect(g.offered()).toBe(false)
      expect(g.box()).toBe(null)
      expect(g.heard.requests).toBe(1)
      g.tick()
      expect(g.heard.flags).toBe(1)
      // The question the skip stopped at is untouched by the tap that asked.
      g.tick(5)
      expect(g.question() !== null).toBe(true)
      expect(g.heard.answers).toStrictEqual([])
      expect(g.heard.requests).toBe(1)
    })

    await inGame('a tap beside it turns the page and does not ask', async () => {
      const g = await game([text('One'), text('Two'), text('Three')])
      g.tick(DELAY_TICKS)
      const { pos } = g.drawn()[0]
      g.tap(pos.x - 4, pos.y + 4)
      g.tick(2)
      expect(g.heard.requests).toBe(0)
      expect(g.box()?.pages[0][0]).toBe('Two')
    })

    await inGame('Escape asks once however long it is held, and does not answer the question after', async () => {
      const g = await game([wait(60_000), ask])
      g.tick(DELAY_TICKS + 1)
      g.keys.add(Keys.Escape)
      g.tick(10)
      expect(g.heard.requests).toBe(1)
      expect(g.question() !== null).toBe(true)
      expect(g.heard.answers).toStrictEqual([])
    })

    await inGame('Escape does nothing before the control is there', async () => {
      const g = await game([wait(60_000)])
      g.tick(DELAY_TICKS - 2)
      g.keys.add(Keys.Escape)
      // Held across the moment the control appears.
      g.tick(5)
      expect(g.offered()).toBe(true)
      expect(g.heard.requests).toBe(0)
      g.keys.clear()
      g.tick()
      g.keys.add(Keys.Escape)
      g.tick()
      expect(g.heard.requests).toBe(1)
    })

    await inGame('Escape on a sign is not taken', async () => {
      const g = await game([text()])
      g.tick(DELAY_TICKS * 2)
      g.keys.add(Keys.Escape)
      g.tick(2)
      expect(g.heard.requests).toBe(0)
    })

    await inGame('a controller does not ask', async () => {
      const g = await game([wait(60_000)])
      g.tick(DELAY_TICKS + 1)
      g.buttons.add(Buttons.Face2)
      g.tick(2)
      expect(g.heard.requests).toBe(0)
    })
  })

  await describe('skip control — how it is drawn', async () => {
    await inGame('is drawn once and again only when the surface changes', async () => {
      const g = await game([wait(60_000)])
      g.tick(DELAY_TICKS)
      const element = g.drawn()[0]
      const first = element.graphics.current
      const y = element.pos.y
      g.tick(20)
      expect(element.graphics.current === first).toBe(true)
      setUiInset(g.scene.engine, { bottom: 88 })
      g.tick()
      expect(element.graphics.current === first).toBe(false)
      expect(element.pos.y).toBe(y - 88)
      expect(g.drawn().length).toBe(1)
    })

    await inGame('speaks the language the game is played in', async () => {
      const english = await game([wait(60_000)])
      const german = await game([wait(60_000)], 'de')
      english.tick(DELAY_TICKS)
      german.tick(DELAY_TICKS)
      const width = (g: typeof english) => g.drawn()[0].graphics.localBounds.width
      expect(width(english) >= SKIP_MIN_TARGET).toBe(true)
      expect(width(german) > width(english)).toBe(true)
      english.control.setLocale('de')
      english.tick()
      expect(width(english)).toBe(width(german))
    })
  })

  await describe('a host backing out of a question', async () => {
    await inGame('picks the way out, rows on screen or not', async () => {
      const g = await game([ask, flag])
      g.tick()
      expect(g.question() !== null).toBe(true)
      g.events.emit(EngineEvent.ASK_LEAVE_REQUESTED, {})
      expect(g.question()).toBe(null)
      expect(g.heard.answers).toStrictEqual(['no'])
      g.events.emit(EngineEvent.ASK_LEAVE_REQUESTED, {})
      expect(g.heard.answers.length).toBe(1)
    })

    await inGame('leaves a question without a way out open', async () => {
      const g = await game([{ ...ask, cancelOptionId: undefined }])
      g.tick()
      g.events.emit(EngineEvent.ASK_LEAVE_REQUESTED, {})
      expect(g.question() !== null).toBe(true)
      expect(g.heard.answers).toStrictEqual([])
    })
  })
}
