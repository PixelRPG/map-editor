/**
 * A playtest for specs: real input, player, trigger, sequencer, text box and
 * question systems, in the game's own order.
 */

import { Buttons, Entity, type Engine, EventEmitter, Keys, Scene, type ScreenElement, type Vector } from 'excalibur'

import {
  EventActionsComponent,
  PlayerComponent,
  SpawnOverrideComponent,
  TileTransformComponent,
  TouchInputComponent,
  TriggerComponent,
} from '../components/index.ts'
import { MapResource } from '../resource/MapResource.ts'
import { watchGamepads } from '../services/gamepads.ts'
import { standInPad } from './gamepad.fixture.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { RoutineDefinition } from '../types/data/routines.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from './session-state.ts'
import { AskSystem } from '../systems/ask.system.ts'
import { DialogueSystem } from '../systems/dialogue.system.ts'
import { EventActionSystem } from '../systems/event-action.system.ts'
import { InputSystem } from '../systems/input.system.ts'
import { PlayerSystem } from '../systems/player.system.ts'
import { TriggerSystem } from '../systems/trigger.system.ts'

/** The hero's placeholder picture and the text box need a canvas; the Node leg has none, so it skips. */
export const DOM_AVAILABLE = typeof document !== 'undefined'

/** Long enough for the typewriter to finish any page here. */
const TICK = 2000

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
export async function playtest(
  actions: ActionData[],
  heldAtStart: Keys[] = [],
  routines: readonly RoutineDefinition[] = [],
) {
  await loadPixelFont()
  const keys = new Set<Keys>(heldAtStart)
  const buttons = new Set<Buttons>()
  const stick: [number, number] = [0, 0]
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
  watchGamepads(scene.engine, () => [standInPad(buttons, stick)])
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
    new EventActionSystem(events, undefined, undefined, undefined, [], () => routines),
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
  /** Tap the answer in row `row` of `count`. */
  const tapRow = (row: number, count: number) => {
    const rows = scene.world.entityManager.entities.find((e) => e.name === 'ask-rows' && e.isActive) as ScreenElement
    const { width = 0, height = 0 } = rows.graphics.current ?? {}
    const screenPos = { x: rows.pos.x + width / 2, y: rows.pos.y + (height * (row + 0.5)) / count }
    events.emit(EngineEvent.POINTER_TAP, { screenPos } as never)
  }
  const dispose = () => {
    for (const system of systems) (system as { dispose?: () => void }).dispose?.()
  }
  const hero = () => scene.world.entityManager.entities.find((e) => e.has(PlayerComponent))
  return { scene, events, hero, thing, keys, buttons, stick, tick, tapRow, touch, drawn, dispose, opened: () => opened }
}

export type Playtest = Awaited<ReturnType<typeof playtest>>

/** The three ways to hold the confirm button. */
export const DEVICES: Record<string, (game: Playtest, held: boolean) => void> = {
  keyboard: (game, held) => void (held ? game.keys.add(Keys.Space) : game.keys.delete(Keys.Space)),
  touch: (game, held) => game.touch(held),
  gamepad: (game, held) => void (held ? game.buttons.add(Buttons.Face1) : game.buttons.delete(Buttons.Face1)),
}
