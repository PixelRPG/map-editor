/**
 * What a run leaves behind when it ends: nothing to re-trigger from and
 * nothing on screen. Real input, player, trigger, sequencer, text box and
 * question systems, in the game's own order.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons, Entity, type Engine, EventEmitter, Keys, Scene, vec, type Vector } from 'excalibur'

import {
  ActionRunComponent,
  CameraFocusComponent,
  ControlLockComponent,
  EventActionsComponent,
  SpawnOverrideComponent,
  TileTransformComponent,
  TouchInputComponent,
  TriggerComponent,
} from '../components/index.ts'
import { MapResource } from '../resource/MapResource.ts'
import { watchGamepads } from '../services/gamepads.ts'
import { standInPad } from '../services/pad-for-specs.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { AskSystem } from './ask.system.ts'
import { DialogueSystem } from './dialogue.system.ts'
import { EventActionSystem } from './event-action.system.ts'
import { InputSystem } from './input.system.ts'
import { PlayerSystem } from './player.system.ts'
import { TriggerSystem } from './trigger.system.ts'

/** The hero's placeholder picture and the text box need a canvas; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'

/** Long enough for the typewriter to finish any page here. */
const TICK = 2000

const SIGN: ActionData[] = [{ id: 't', type: 'show-text', text: 'Hi' }]
const QUESTION: ActionData[] = [
  {
    id: 'q',
    type: 'ask',
    prompt: 'Sure?',
    options: [
      { id: 'yes', label: 'Yes', actions: [] },
      { id: 'no', label: 'No', actions: [] },
    ],
  },
]

function makeMap(): MapResource {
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
  return mapResource
}

/** A playtest with the hero facing a thing that runs `actions` on the action button. */
async function playtest(actions: ActionData[], heldAtStart: Keys[] = []) {
  await loadPixelFont()
  const keys = new Set<Keys>(heldAtStart)
  const buttons = new Set<Buttons>()
  const scene = new Scene()
  scene.engine = {
    drawWidth: 640,
    drawHeight: 480,
    screen: {
      resolution: { width: 640, height: 480 },
      pixelRatio: 1,
      contentAreaOffset: { x: 0, y: 0 },
      worldToScreenCoordinates: (at: Vector) => at,
    },
    input: { keyboard: { isHeld: (key: Keys) => keys.has(key) } },
  } as unknown as Engine
  watchGamepads(scene.engine, () => [standInPad(buttons)])
  const events = new EventEmitter<EngineEventMap>()
  SessionState.set(scene, new SpawnOverrideComponent(4, 4, 'up'))
  const thing = new Entity()
  thing.addComponent(new TileTransformComponent(4, 3, 'ground'))
  thing.addComponent(new TriggerComponent('action-button'))
  thing.addComponent(new EventActionsComponent(actions))
  scene.world.add(thing)

  const systems = [
    new InputSystem(),
    new PlayerSystem(makeMap(), events),
    new TriggerSystem(events),
    new EventActionSystem(events),
    new DialogueSystem(events, () => true),
    new AskSystem(events),
  ]
  for (const system of systems) {
    scene.world.add(system)
    system.onInitialize(scene.world, scene)
  }
  applyRuntimeMode(scene, true)

  let opened = 0
  events.on(EngineEvent.TRIGGER_FIRED, () => opened++)
  const tick = (times = 1) => {
    for (let i = 0; i < times; i++) for (const system of systems) system.onUpdate(TICK)
  }
  const touch = (actionHeld: boolean) => {
    const intent = SessionState.get(scene, TouchInputComponent)!
    intent.actionHeld = actionHeld
  }
  const drawn = () =>
    scene.world.entityManager.entities
      .filter((e) => (e.name === 'dialogue-box' || e.name === 'ask-rows') && e.isActive)
      .map((e) => e.name)
      .sort()
  const dispose = () => {
    for (const system of systems) (system as { dispose?: () => void }).dispose?.()
  }
  return { scene, events, thing, keys, buttons, tick, touch, drawn, dispose, opened: () => opened }
}

type Playtest = Awaited<ReturnType<typeof playtest>>

/** The three ways to hold the confirm button. */
const DEVICES: Record<string, (game: Playtest, held: boolean) => void> = {
  keyboard: (game, held) => void (held ? game.keys.add(Keys.Space) : game.keys.delete(Keys.Space)),
  touch: (game, held) => game.touch(held),
  gamepad: (game, held) => void (held ? game.buttons.add(Buttons.Face1) : game.buttons.delete(Buttons.Face1)),
}

export default async () => {
  await describe('run end — one press does one thing', async () => {
    for (const closer of ['keyboard', 'touch', 'gamepad']) {
      await it(`a sign closed by ${closer} stays closed while the button is held`, async () => {
        if (!DOM_AVAILABLE) return
        const game = await playtest(SIGN)
        game.tick()
        DEVICES[closer](game, true)
        game.tick()
        expect(game.drawn()).toStrictEqual(['dialogue-box'])
        DEVICES[closer](game, false)
        game.tick()
        DEVICES[closer](game, true)
        game.tick(5)
        expect(game.drawn()).toStrictEqual([])
        expect(game.opened()).toBe(1)

        DEVICES[closer](game, false)
        game.tick()
        DEVICES[closer](game, true)
        game.tick()
        expect(game.opened()).toBe(2)
      })
    }

    await it('a button held as the scene begins waits for a fresh press', async () => {
      if (!DOM_AVAILABLE) return
      // The next map after a teleport, or a run started with Enter on a focused button.
      const game = await playtest(SIGN, [Keys.Enter])
      game.tick(3)
      expect(game.opened()).toBe(0)
      game.keys.clear()
      game.tick()
      game.keys.add(Keys.Enter)
      game.tick()
      expect(game.opened()).toBe(1)
    })
  })

  await describe('run end — nothing stays on screen', async () => {
    const stop = (game: Playtest) => applyRuntimeMode(game.scene, false)
    const restart = (game: Playtest) => {
      applyRuntimeMode(game.scene, false)
      applyRuntimeMode(game.scene, true)
    }

    for (const [name, end] of Object.entries({ Stop: stop, Restart: restart })) {
      for (const [what, actions, shown] of [
        ['a text box', SIGN, ['dialogue-box']],
        ['a question', QUESTION, ['ask-rows', 'dialogue-box']],
      ] as const) {
        for (const device of ['keyboard', 'touch']) {
          await it(`${name} ends ${what} opened by ${device}`, async () => {
            if (!DOM_AVAILABLE) return
            const game = await playtest([...actions])
            game.tick()
            DEVICES[device](game, true)
            game.tick()
            DEVICES[device](game, false)
            game.tick()
            expect(game.drawn()).toStrictEqual([...shown])
            SessionState.set(game.scene, new CameraFocusComponent('room', 0, 0, 0))
            game.scene.camera.pos = vec(0, 0)

            end(game)
            game.tick()

            expect(game.drawn()).toStrictEqual([])
            expect(game.thing.has(ActionRunComponent)).toBe(false)
            expect(SessionState.get(game.scene, ControlLockComponent)).toBe(null)
            expect(SessionState.get(game.scene, CameraFocusComponent)).toBe(null)
            // A stopped run puts the camera back on the hero; a restarted one follows them anyway.
            if (name === 'Stop') expect(game.scene.camera.pos.x > 0).toBe(true)
            // A press afterwards answers nothing that is gone: it is a new talk, if there is a run.
            DEVICES.gamepad(game, true)
            game.tick()
            expect(game.drawn()).toStrictEqual(name === 'Stop' ? [] : [...shown])
            expect(game.opened()).toBe(name === 'Stop' ? 1 : 2)
          })
        }
      }
    }

    await it('leaving the map takes the question with it', async () => {
      if (!DOM_AVAILABLE) return
      const game = await playtest(QUESTION)
      game.tick()
      DEVICES.keyboard(game, true)
      game.tick()
      expect(game.drawn()).toStrictEqual(['ask-rows', 'dialogue-box'])
      // What `retireScene` does to the map being left, through `clearSystems`.
      game.dispose()
      expect(game.drawn()).toStrictEqual([])
    })

    await it('Stop drops the steps still waiting behind a `wait`', async () => {
      if (!DOM_AVAILABLE) return
      const game = await playtest([
        { id: 'w', type: 'wait', ms: 100 },
        { id: 'g', type: 'give-item', itemId: 'key' },
      ])
      let given = 0
      game.events.on(EngineEvent.ITEM_PICKED_UP, () => given++)
      game.tick()
      game.events.emit(EngineEvent.TRIGGER_FIRED, { entityId: game.thing.id, by: 'action-button' })
      applyRuntimeMode(game.scene, false)
      game.tick()
      expect(given).toBe(0)
    })
  })
}
