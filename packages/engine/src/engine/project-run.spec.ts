/**
 * The project belongs to the host; the engine reads the host's object. A run
 * takes it as it is when it starts and keeps that until it ends.
 *
 * The real engine façade, loader, scene and game systems; only Excalibur's
 * own engine (canvas, GL, clock) is stood in for.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  type Actor,
  Color,
  type Engine as ExcaliburEngine,
  EventEmitter,
  InitializeEvent,
  type Loader,
  type Scene,
  type System,
} from 'excalibur'

import { PlaceObjectCommand } from '../commands/index.ts'
import {
  ActionRunComponent,
  HudStateComponent,
  InputSourceComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  PlayerComponent,
  SelectedPlacementsComponent,
} from '../components/index.ts'
import { Engine } from '../engine.ts'
import type { GameSystemSpec } from '../game-systems/game-system-spec.ts'
import { coreGameSystem } from '../game-systems/specs/core.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { captureProjectSnapshot } from '../sync/snapshot-capture.ts'
import {
  applyEntityUpsert,
  applyFlagUpsert,
  applyGameSystemsSet,
  applyItemUpsert,
  applyPlayerSet,
  applyRoutineUpsert,
  applyUiSet,
} from '../sync/project-operations.ts'
import { ACTION_PROMPT_SLOT } from '../systems/action-prompt.system.ts'
import { CameraControlSystem } from '../systems/camera-control.system.ts'
import { GOLD_SLOT } from '../systems/economy.system.ts'
import { HEALTH_SLOT } from '../systems/stats.system.ts'
import type { EntityDefinition, GameProjectData, MapData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { CommandHistory } from './command-history.ts'
import { ProjectLoader } from './project-loader.ts'

/** The hero's placeholder picture and the loader need a canvas; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const auto = { type: 'trigger', on: 'auto' }
const thing = (id: string, action: Record<string, unknown>) =>
  ({ id, name: id, components: [auto, { type: 'actions', actions: [{ id: 'a', ...action }] }] }) as EntityDefinition
const counter = (amount: number) => thing('counter', { type: 'change-counter', flag: 'count', amount })
const hero = (id: string, tilesPerSec: number) =>
  ({
    id,
    name: id,
    components: [
      { type: 'visual', spriteSetId: 'none', spriteId: 0 },
      { type: 'movement', tilesPerSec },
    ],
  }) as unknown as EntityDefinition
const routine = (text: string) => ({ id: 'r', name: 'R', actions: [{ id: 's', type: 'show-text' as const, text }] })
const place = (id: string, tileX: number, defId = id) => ({ id, layerId: 'ground', tileX, tileY: 0, defId })

const map = (id: string): MapData =>
  ({
    id,
    name: id,
    version: '1.0.0',
    columns: 6,
    rows: 6,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [],
    objectPlacements: [place('counter', 0), place('caller', 1)],
    layers: [{ id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites: [] }],
  }) as unknown as MapData

function makeProject(): GameProjectData {
  return {
    id: 'p',
    name: 'P',
    version: '1.0.0',
    startup: { initialMapId: 'room' },
    maps: [
      { id: 'room', name: 'Room', path: 'maps/room.json' },
      { id: 'cave', name: 'Cave', path: 'maps/cave.json' },
    ],
    spriteSets: [],
    entityLibrary: [counter(1), thing('caller', { type: 'call-routine', routineId: 'r' }), hero('h1', 2)],
    playerActorId: 'h1',
    flags: [{ id: 'count', name: 'count', kind: 'number', initial: 0, scope: 'game' }],
    items: [{ id: 'apple', name: 'Apple', kind: 'key' }],
    routines: [routine('old')],
  } as unknown as GameProjectData
}

/** What Excalibur's own pointer system reads off a receiver, with nothing in it. */
const receiver = () => ({
  update() {},
  clear() {},
  currentFramePointerCoords: new Map(),
  currentFrameDown: [],
  currentFrameUp: [],
  currentFrameMove: [],
  currentFrameCancel: [],
  currentFrameWheel: [],
})

/** What `ex.Engine` does for the loader: hold scenes and initialise the one it goes to. */
function fakeExcalibur() {
  const scenes: Record<string, Scene> = {}
  return {
    scenes,
    currentSceneName: 'root',
    currentScene: undefined as Scene | undefined,
    backgroundColor: Color.Transparent,
    drawWidth: 96,
    drawHeight: 96,
    halfDrawWidth: 48,
    halfDrawHeight: 48,
    isLoaded: true,
    clock: { elapsed: () => 0 },
    lighting: { enabled: false },
    screen: {
      resolution: { width: 96, height: 96 },
      contentArea: { width: 96, height: 96 },
      pixelRatio: 1,
      events: new EventEmitter(),
      contentAreaOffset: { x: 0, y: 0 },
      applyResolutionAndViewport() {},
    },
    input: { pointers: Object.assign(new EventEmitter(), receiver(), { primary: new EventEmitter() }) },
    stats: { currFrame: { actors: {}, physics: {}, graphics: {}, duration: {}, systemDuration: {} } },
    addScene(key: string, scene: Scene) {
      scenes[key] = scene
      scene.engine = this as unknown as ExcaliburEngine
    },
    removeScene(key: string) {
      delete scenes[key]
    },
    async goToScene(key: string) {
      this.currentSceneName = key
      this.currentScene = scenes[key]
      const scene = scenes[key]
      if (!scene) return
      scene.world.systemManager.initialize()
      scene.emit('initialize', new InitializeEvent(this as unknown as ExcaliburEngine, scene))
    },
    async start(loader: Loader) {
      for (const resource of loader.resources) await resource.load()
      loader.events.emit('afterload')
    },
  }
}

async function open() {
  const data = makeProject()
  const maps: Record<string, MapData> = { room: map('room'), cave: map('cave') }
  const events = new EventEmitter<EngineEventMap>()
  const excalibur = fakeExcalibur()
  const engine = Object.create(Engine.prototype) as Engine
  const scene = () => excalibur.currentScene as MapScene
  const history = new CommandHistory(scene, events)
  const loader = new ProjectLoader({
    excalibur: excalibur as unknown as ExcaliburEngine,
    events,
    backdropColor: Color.Transparent,
    setStatus: () => {},
    isRuntimeMode: () => engine.isRuntimeMode(),
    playLocale: () => undefined,
    localPlayerId: () => 'local',
  })
  Object.assign(engine, {
    events,
    excalibur,
    loader,
    history,
    _backdropColor: Color.Transparent,
    _localPlayerId: 'local',
  })
  await engine.loadProject('game-project.json', { projectData: data, mapData: (id) => maps[id] })

  const texts: string[] = []
  events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void texts.push(String(text)))
  const systems = () => (scene() as unknown as { gameSystems: { onUpdate(ms: number): void }[] }).gameSystems
  const entities = () => scene().world.entities
  const heroes = () => entities().filter((e) => e.has(PlayerComponent))
  return {
    data,
    maps,
    engine,
    scene,
    entities,
    heroes,
    tick() {
      for (const system of systems()) system.onUpdate(16)
    },
    /** Whole frames of the scene, the way Excalibur steps it: a pause is decided there. */
    frame(times = 1) {
      Object.assign(scene(), { input: { update() {}, pointers: receiver() }, _isInitialized: true })
      for (let i = 0; i < times; i++) scene().update(excalibur as unknown as ExcaliburEngine, 16)
    },
    /** Run until the things that start by themselves have run, and say what the game then is. */
    observe() {
      texts.length = 0
      for (let i = 0; i < 8; i++) {
        for (const system of systems()) system.onUpdate(16)
        // Nobody is there to read the text; the next thing may start.
        for (const e of entities()) if (e.has(ActionRunComponent)) events.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
      }
      return {
        text: texts[0],
        count: engine.getRuntimeSnapshot()?.flags.count,
        fresh: engine.getRuntimeSnapshot()?.flags.fresh,
        speed: heroes()[0]?.get(PlayerActorComponent)?.speedPxPerSec,
        pear: engine.setBagItem('local', 'pear', 1),
        combat: systems().some((s) => s.constructor.name === 'DefeatSystem'),
      }
    },
    /** One edit of each kind, with the same functions a local edit and a peer's op go through. */
    editAll() {
      applyRoutineUpsert(data, routine('new'))
      applyEntityUpsert(data, counter(5))
      applyFlagUpsert(data, { id: 'fresh', name: 'fresh', kind: 'yes-no', initial: true, scope: 'game' })
      applyItemUpsert(data, { id: 'pear', name: 'Pear', kind: 'key' })
      applyGameSystemsSet(data, { 'combat-action': { enabled: true } })
      applyEntityUpsert(data, hero('h2', 4))
      applyPlayerSet(data, 'h2')
      engine.projectChanged()
    },
  }
}

const isCameraControl = (system: System) => system instanceof CameraControlSystem
const OLD = { text: 'old', count: 1, fresh: undefined, speed: 32, pear: false, combat: false }
const NEW = { text: 'new', count: 5, fresh: true, speed: 64, pear: true, combat: true }

export default async () => {
  await describe('one project, read when a run starts', async () => {
    if (!DOM_AVAILABLE) return

    await it('plays the project as it was opened', async () => {
      const game = await open()
      game.engine.setRuntimeMode(true)
      expect(game.observe()).toStrictEqual(OLD)
    })

    await it('has every kind of edit in the next run, with the map left open', async () => {
      const game = await open()
      game.editAll()
      game.engine.setRuntimeMode(true)
      expect(game.observe()).toStrictEqual(NEW)
      expect(game.heroes()).toHaveLength(1)
    })

    await it('needs no notice from the host for that', async () => {
      const game = await open()
      applyRoutineUpsert(game.data, routine('new'))
      applyEntityUpsert(game.data, counter(5))
      game.engine.setRuntimeMode(true)
      const { text, count } = game.observe()
      expect([text, count]).toStrictEqual(['new', 5])
    })

    await it('keeps a run as it began, through a door too, and has the edit in the next', async () => {
      const game = await open()
      game.engine.setRuntimeMode(true)
      game.editAll()
      expect(game.observe()).toStrictEqual(OLD)
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      // The count is one memory across maps: 1 from the room, 1 from here.
      expect(game.observe()).toStrictEqual({ ...OLD, count: 2 })

      // Restart: both within one tick.
      game.engine.clearSaveState()
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      expect(game.observe()).toStrictEqual(NEW)
    })

    await it('stays paused through a door, and lets go with Stop and with Restart', async () => {
      const game = await open()
      game.engine.setRuntimeMode(true)
      expect(game.engine.pauseRun()).toBe(true)
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      expect(game.engine.getRuntimeSnapshot()?.paused).toBe(true)
      expect(game.heroes()).toHaveLength(1)
      expect(game.engine.resumeRun()).toBe(true)
      expect(game.engine.getRuntimeSnapshot()?.paused).toBe(false)

      game.engine.pauseRun()
      game.engine.setRuntimeMode(false)
      expect(game.engine.getRuntimeSnapshot()?.paused).toBe(false)
      expect(game.engine.pauseRun()).toBe(false)

      game.engine.setRuntimeMode(true)
      game.engine.pauseRun()
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      expect(game.engine.getRuntimeSnapshot()?.paused).toBe(false)
    })

    await it('lets a host change nothing about a paused run', async () => {
      const game = await open()
      const asked: string[] = []
      game.engine.events.on(EngineEvent.SKIP_REQUESTED, () => void asked.push('skip'))
      game.engine.events.on(EngineEvent.ASK_LEAVE_REQUESTED, () => void asked.push('leave'))
      game.engine.setRuntimeMode(true)
      game.engine.pauseRun()
      const { zoom } = game.scene().camera
      game.engine.skipScene()
      game.engine.leaveQuestion()
      expect(game.engine.stepPlayZoom(1)).toBe(true)
      game.engine.resumeRun()
      for (let i = 0; i < 30; i++) game.scene().world.systemManager.systems.find(isCameraControl)?.onUpdate(16)
      expect([asked.length, game.scene().camera.zoom]).toStrictEqual([0, zoom])
      expect(game.engine.ownsFingers([{ x: 1, y: 1 }])).toBe(false)
      game.engine.pauseRun()
      expect(game.engine.ownsFingers([{ x: 1, y: 1 }])).toBe(true)
    })

    await it('restarts with one hero, back on the spawn point', async () => {
      const game = await open()
      const spawn = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }
      applyEntityUpsert(game.data, spawn as unknown as EntityDefinition)
      game.engine.projectChanged()
      game.engine.executeCommand(new PlaceObjectCommand({ placement: place('spawn', 2) }))
      game.engine.setRuntimeMode(true)
      game.observe()
      const x = () => (game.heroes()[0] as Actor).pos.x
      const start = x()
      ;(game.heroes()[0] as Actor).pos.x += 32
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.observe()
      expect(game.heroes()).toHaveLength(1)
      expect(x()).toBe(start)
      expect(Math.floor(start / 16)).toBe(2)
    })

    await it('keeps undo, selection and zoom over "edit the project, play, stop"', async () => {
      const game = await open()
      const scene = game.scene()
      game.engine.executeCommand(new PlaceObjectCommand({ placement: place('second', 3, 'counter') }))
      SessionState.set(scene, new SelectedPlacementsComponent(['second']))
      scene.camera.zoom = 3
      game.editAll()
      game.engine.setRuntimeMode(true)
      game.observe()
      game.engine.setRuntimeMode(false)

      expect(game.scene()).toBe(scene)
      expect(SessionState.get(scene, SelectedPlacementsComponent)?.placementIds).toStrictEqual(['second'])
      expect(scene.camera.zoom).toBe(3)
      expect(game.engine.undo()).toBe(true)
      expect(game.maps.room.objectPlacements?.map((p) => p.id)).toStrictEqual(['counter', 'caller'])
      expect(game.engine.redo()).toBe(true)
      expect(game.maps.room.objectPlacements).toHaveLength(3)
    })

    await it('builds a changed thing again on the open map, and only that one', async () => {
      const game = await open()
      const named = (id: string) => game.entities().filter((e) => e.get(PlacementIdComponent)?.id === id)
      const [counterBefore, callerBefore] = [named('counter')[0], named('caller')[0]]
      applyEntityUpsert(game.data, counter(6))
      game.engine.projectChanged()
      expect(named('counter')).toHaveLength(1)
      expect(named('counter')[0] === counterBefore).toBe(false)
      expect(named('caller')[0] === callerBefore).toBe(true)
    })

    await it('shows a thing placed during a run from a definition made during it once the run ends', async () => {
      const game = await open()
      game.engine.setRuntimeMode(true)
      applyEntityUpsert(game.data, { ...counter(2), id: 'late' })
      game.engine.projectChanged()
      game.engine.applyRemoteCommand(new PlaceObjectCommand({ placement: place('late', 4) }))
      const shown = () => game.entities().some((e) => e.get(PlacementIdComponent)?.id === 'late')
      expect(shown()).toBe(false)
      game.engine.setRuntimeMode(false)
      expect(shown()).toBe(true)
    })

    await it('starts an unwritten flag from its new initial and leaves a written one', async () => {
      const game = await open()
      const start = (initial: number) => {
        applyFlagUpsert(game.data, { id: 'count', name: 'count', kind: 'number', initial, scope: 'game' })
        game.engine.projectChanged()
        return game.engine.getRuntimeSnapshot()?.flags.count
      }
      expect(start(7)).toBe(7)
      game.engine.setRuntimeMode(true)
      game.engine.setFlag('count', 3)
      game.engine.setRuntimeMode(false)
      expect(start(9)).toBe(3)
    })

    await it('hands a late joiner the edited project and writes nothing into it itself', async () => {
      const game = await open()
      game.editAll()
      const text = JSON.stringify(game.data)
      game.engine.setRuntimeMode(true)
      game.observe()
      game.engine.setRuntimeMode(false)
      expect(JSON.stringify(game.data)).toBe(text)
      const snapshot = await captureProjectSnapshot(game.engine)
      expect(snapshot?.project).toBe(game.data)
    })

    await it('shows the hearts of the hero in play, over a door, a restart and a swap', async () => {
      const game = await open()
      const withHearts = (id: string, maxHp: number) => {
        const plain = hero(id, 2)
        return { ...plain, components: [...plain.components, { type: 'stats', maxHp }] } as EntityDefinition
      }
      const hearts = () => SessionState.get(game.scene(), HudStateComponent)?.values.get(HEALTH_SLOT)
      const drawn = () => game.entities().filter((e) => e.name === `hud-${HEALTH_SLOT}` && e.isActive).length
      const hurt = () => game.engine.events.emit(EngineEvent.DAMAGE_DEALT, { targetId: game.heroes()[0].id, amount: 1 })
      const restart = () => {
        game.engine.setRuntimeMode(false)
        game.engine.setRuntimeMode(true)
        game.observe()
      }

      applyEntityUpsert(game.data, withHearts('h1', 5))
      game.engine.setRuntimeMode(true)
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 5, total: 5 })
      expect(drawn()).toBe(1)

      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 5, total: 5 })
      expect(drawn()).toBe(1)

      hurt()
      expect(hearts()).toStrictEqual({ filled: 4, total: 5 })
      restart()
      expect(hearts()).toStrictEqual({ filled: 5, total: 5 })
      expect(drawn()).toBe(1)

      applyEntityUpsert(game.data, withHearts('h2', 7))
      applyPlayerSet(game.data, 'h2')
      restart()
      expect(hearts()).toStrictEqual({ filled: 7, total: 7 })

      applyEntityUpsert(game.data, hero('h3', 2))
      applyPlayerSet(game.data, 'h3')
      restart()
      expect(hearts()).toBeUndefined()
      expect(drawn()).toBe(0)
    })

    await it('takes an edit of `ui.hud` during a run, and keeps it through a door', async () => {
      const game = await open()
      await loadPixelFont()
      applyGameSystemsSet(game.data, { inventory: { enabled: true }, economy: { enabled: true } })
      const gold = () => game.entities().find((e) => e.name === `hud-${GOLD_SLOT}` && e.isActive) as Actor | undefined
      game.engine.setRuntimeMode(true)
      game.observe()
      const { x } = (gold() as Actor).pos
      applyUiSet(game.data, { section: 'hud', value: { [GOLD_SLOT]: { anchor: 'top-left' } } })
      game.engine.projectChanged()
      game.tick()
      expect((gold() as Actor).pos.x < x).toBe(true)
      applyUiSet(game.data, { section: 'hud', value: { [GOLD_SLOT]: { hidden: true } } })
      game.engine.projectChanged()
      game.tick()
      expect(gold()).toBeUndefined()
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.observe()
      expect(gold()).toBeUndefined()

      applyUiSet(game.data, { section: 'hud', value: null })
      applyGameSystemsSet(game.data, { economy: { enabled: false } })
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.observe()
      expect(gold()).toBeUndefined()
    })

    await it('names a sign when the hero turns to it on the spot, in the language of the run', async () => {
      const game = await open()
      const sign = {
        id: 'sign',
        name: 'sign',
        components: [
          { type: 'trigger', on: 'action-button' },
          { type: 'dialogue', lines: ['Hello'] },
        ],
      } as unknown as EntityDefinition
      const spawn = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }
      applyEntityUpsert(game.data, sign)
      applyEntityUpsert(game.data, spawn as unknown as EntityDefinition)
      game.engine.projectChanged()
      for (const [id, tileX] of [
        ['spawn', 3],
        ['sign', 4],
      ] as const) {
        game.engine.executeCommand(new PlaceObjectCommand({ placement: place(id, tileX) }))
      }
      const prompt = () => SessionState.get(game.scene(), HudStateComponent)?.values.get(ACTION_PROMPT_SLOT)
      game.engine.setRuntimeMode(true)
      game.observe()
      expect(prompt()).toBeUndefined()

      const at = (game.heroes()[0] as Actor).pos.x
      const input = SessionState.get(game.scene(), InputSourceComponent) as InputSourceComponent
      const keys = game.scene().engine.input as unknown as Record<string, unknown>
      keys.keyboard = { isHeld: (key: string) => key === 'ArrowRight', wasPressed: () => false }
      game.tick()
      expect(input.moveX).toBe(1)
      expect((game.heroes()[0] as Actor).pos.x).toBe(at)
      expect(prompt()).toBe('Read')
      game.engine.setPlayLocale('de')
      game.tick()
      expect(prompt()).toBe('Lesen')
      game.engine.setRuntimeMode(false)
      game.tick()
      expect(prompt()).toBeUndefined()
    })

    await it('walks through a door with 2 of 5 hearts and still has 2', async () => {
      const game = await open()
      const hearts = () => SessionState.get(game.scene(), HudStateComponent)?.values.get(HEALTH_SLOT)
      const hurt = (amount: number) =>
        game.engine.events.emit(EngineEvent.DAMAGE_DEALT, { targetId: game.heroes()[0].id, amount })
      const door = (map: string) => game.engine.loadMap(map, { keepRuntimeMode: true })
      const restart = () => {
        game.engine.clearSaveState()
        game.engine.setRuntimeMode(false)
        game.engine.setRuntimeMode(true)
        game.observe()
      }
      const plain = hero('h1', 2)
      const components = [...plain.components, { type: 'stats', maxHp: 5, expToNext: 10 }]
      applyEntityUpsert(game.data, { ...plain, components } as EntityDefinition)
      applyGameSystemsSet(game.data, { 'combat-action': { enabled: true } })
      game.engine.setRuntimeMode(true)
      game.observe()
      hurt(3)

      await door('cave')
      // Before the first frame of the new map, and after some.
      expect(hearts()).toStrictEqual({ filled: 2, total: 5 })
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 2, total: 5 })
      expect(game.engine.getRuntimeSnapshot()?.players.local.components).toStrictEqual({
        stats: { hp: 2, level: 1, exp: 0 },
      })
      await door('room')
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 2, total: 5 })

      // Growing comes along too, with what follows from it.
      game.engine.events.emit(EngineEvent.EXPERIENCE_GAINED, { entityId: game.heroes()[0].id, amount: 13 })
      hurt(1)
      await door('cave')
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 5, total: 6 })

      // A defeat stands the hero up with full hearts, and those are carried.
      hurt(9)
      expect(hearts()).toStrictEqual({ filled: 6, total: 6 })
      await door('room')
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 6, total: 6 })

      hurt(3)
      restart()
      expect(hearts()).toStrictEqual({ filled: 5, total: 5 })
      await door('cave')
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 5, total: 5 })

      // Stop, open another map, play: a new run, whatever the last one ended with.
      hurt(3)
      game.engine.setRuntimeMode(false)
      await game.engine.loadMap('room')
      game.engine.setRuntimeMode(true)
      game.observe()
      expect(hearts()).toStrictEqual({ filled: 5, total: 5 })
    })

    await it('carries a pause and 2 of 5 hearts through one door', async () => {
      const game = await open()
      const hearts = () => SessionState.get(game.scene(), HudStateComponent)?.values.get(HEALTH_SLOT)
      const hurt = (amount: number) =>
        game.engine.events.emit(EngineEvent.DAMAGE_DEALT, { targetId: game.heroes()[0].id, amount })
      const paused = () => game.engine.getRuntimeSnapshot()?.paused
      const plain = hero('h1', 2)
      const components = [...plain.components, { type: 'stats', maxHp: 5 }]
      applyEntityUpsert(game.data, { ...plain, components } as EntityDefinition)
      game.engine.setRuntimeMode(true)
      game.observe()
      hurt(3)
      game.engine.pauseRun()

      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      expect([paused(), hearts()]).toStrictEqual([true, { filled: 2, total: 5 }])
      // The one step without time a map entered in a pause gets, then paused frames.
      for (const times of [1, 3]) {
        game.frame(times)
        expect([paused(), hearts()]).toStrictEqual([true, { filled: 2, total: 5 }])
      }
      game.engine.resumeRun()
      game.frame(2)
      expect([paused(), hearts()]).toStrictEqual([false, { filled: 2, total: 5 }])
      hurt(1)
      expect(hearts()).toStrictEqual({ filled: 1, total: 5 })
    })

    await it('has no slot of a game system that is off', async () => {
      const game = await open()
      const gold: GameSystemSpec = {
        id: 'gold',
        editor: { label: 'Gold', kidLabel: 'Gold', icon: 'x' },
        components: [],
        hud: [{ id: 'gold', kind: 'counter', icon: 'coin', anchor: 'top-right', order: 0 }],
        runtime: () => [],
      }
      await loadPixelFont()
      const shown = (...gameSystems: GameSystemSpec[]) => {
        game.scene().takeProject({ gameSystems })
        game.scene().renewGameSystems()
        setHudSlot(game.scene(), 'gold', 3)
        for (let i = 0; i < 2; i++) game.tick()
        return game.entities().some((e) => e.name === 'hud-gold' && e.isActive)
      }
      game.engine.setRuntimeMode(true)
      expect(shown(coreGameSystem, gold)).toBe(true)
      expect(shown(coreGameSystem)).toBe(false)
      expect(shown(coreGameSystem, gold)).toBe(true)
    })
  })
}
