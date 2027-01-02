/**
 * A project that is really played, for specs: the real engine façade, loader,
 * scene and game systems. Only Excalibur's own engine (canvas, GL, clock) is
 * stood in for.
 */

import {
  Color,
  type Engine as ExcaliburEngine,
  EventEmitter,
  getDefaultPhysicsConfig,
  InitializeEvent,
  type Loader,
  type Scene,
  type Vector,
} from 'excalibur'
import { ActionRunComponent, PlayerActorComponent, PlayerComponent } from '../components/index.ts'
import { Engine } from '../engine.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import {
  applyEntityUpsert,
  applyFlagUpsert,
  applyGameSystemsSet,
  applyItemUpsert,
  applyPlayerSet,
  applyRoutineUpsert,
} from '../sync/project-operations.ts'
import type { EntityDefinition, GameProjectData, MapData } from '../types/data/index.ts'
import { EngineEvent, type ProjectLoadOptions } from '../types/index.ts'
import type { Command } from '../commands/index.ts'
import { RemoteCursorRenderer } from '../sync/index.ts'
import { AssistantPresenceController } from '../services/assistant-presence.ts'
import { HeroFollow } from '../services/hero-follow.ts'
import { chosenLocale, playerOptions } from '../services/player-options.ts'
import { blobShelf } from '../services/sound-shelf.ts'
import { CommandHistory } from './command-history.ts'
import { EditOperations } from './edit-operations.ts'
import { EditorCamera } from './editor-camera.ts'
import { EditorSession } from './editor-session.ts'
import { LayerOperations } from './layer-operations.ts'
import { OtherMaps } from './other-maps.ts'
import { PlayTogether, type PlayTogetherHost } from './play-together.ts'
import { ProjectLoader } from './project-loader.ts'
import { RunControl } from './run-control.ts'
import { ViewModeController } from './view-mode.controller.ts'
import { ZoneOperations } from './zone-operations.ts'
import { EngineBus } from '../utils/engine-bus.ts'
import { heard } from '../utils/heard.fixture.ts'

/** The hero's placeholder picture and the loader need a canvas; the Node leg has none, so it skips. */
export const DOM_AVAILABLE = typeof document !== 'undefined'

const auto = { type: 'trigger', on: 'auto' }
export const thing = (id: string, action: Record<string, unknown>) =>
  ({ id, name: id, components: [auto, { type: 'actions', actions: [{ id: 'a', ...action }] }] }) as EntityDefinition
export const counter = (amount: number) => thing('counter', { type: 'change-counter', flag: 'count', amount })
export const hero = (id: string, tilesPerSec: number) =>
  ({
    id,
    name: id,
    components: [
      { type: 'visual', spriteSetId: 'none', spriteId: 0 },
      { type: 'movement', tilesPerSec },
    ],
  }) as unknown as EntityDefinition
export const routine = (text: string) => ({
  id: 'r',
  name: 'R',
  actions: [{ id: 's', type: 'show-text' as const, text }],
})
export const place = (id: string, tileX: number, defId = id) => ({ id, layerId: 'ground', tileX, tileY: 0, defId })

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
      { id: 'room', name: 'Room', path: 'maps/room.json', type: 'map' },
      { id: 'cave', name: 'Cave', path: 'maps/cave.json', type: 'map' },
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
  isDown: () => false,
  currentFramePointerCoords: new Map(),
  currentFrameDown: [],
  currentFrameUp: [],
  currentFrameMove: [],
  currentFrameCancel: [],
  currentFrameWheel: [],
})

/** The input every scene of Excalibur has beside that of the engine: the scene updates it, `retireScene` lets go of it. */
const sceneInput = () => ({ update() {}, setEnabled() {}, pointers: { ...receiver(), detach() {} } })

/** What `ex.Engine` does for the loader: hold scenes and initialise the one it goes to. */
function fakeExcalibur() {
  const scenes: Record<string, Scene> = {}
  const frames = new EventEmitter()
  return {
    scenes,
    on: frames.on.bind(frames),
    off: frames.off.bind(frames),
    emit: frames.emit.bind(frames),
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
    canvas: { offsetWidth: 96, offsetHeight: 96, addEventListener() {}, removeEventListener() {} },
    screen: {
      resolution: { width: 96, height: 96 },
      contentArea: { width: 96, height: 96 },
      pixelRatio: 1,
      events: new EventEmitter(),
      contentAreaOffset: { x: 0, y: 0 },
      worldToScreenCoordinates: (at: Vector) => at,
      applyResolutionAndViewport() {},
    },
    input: { pointers: Object.assign(new EventEmitter(), receiver(), { primary: new EventEmitter() }) },
    // What a scene is set up with that is played beside the one on the screen.
    physics: getDefaultPhysicsConfig(),
    plugins: [],
    global: globalThis,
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
      // One that was played beside the screen before stands already.
      if (!scene || scene.isInitialized) return
      scene.world.systemManager.initialize()
      scene.emit('initialize', new InitializeEvent(this as unknown as ExcaliburEngine, scene))
    },
    async start(loader: Loader) {
      for (const resource of loader.resources) await resource.load()
      loader.events.emit('afterload')
    },
  }
}

/** @param prepare changes the maps before the engine builds any of their tiles. One it takes out cannot be read. */
export async function open(prepare?: (maps: Record<string, MapData>) => void, options?: ProjectLoadOptions) {
  const data = makeProject()
  const maps: Record<string, MapData> = { room: map('room'), cave: map('cave') }
  prepare?.(maps)
  return openProject(data, maps, options)
}

/** Any project, with its maps by their ids. */
export async function openProject(data: GameProjectData, maps: Record<string, MapData>, options?: ProjectLoadOptions) {
  const events = new EngineBus()
  const excalibur = fakeExcalibur()
  const engine = Object.create(Engine.prototype) as Engine
  /** Goes with the frames, so nothing depends on how fast this machine is. */
  const clock = { now: 1000 }
  const scene = () => excalibur.currentScene as MapScene
  const history = new CommandHistory(scene, events, {
    currentMapId: () => engine.currentMapId,
    closedMap: (mapId) => {
      engine.releaseMap(mapId)
      return engine.gameProjectResource?.getMapForData(mapId) ?? null
    },
    on: (map, work) => otherMaps.on(map, work),
  })
  const shelf = blobShelf()
  const loader = new ProjectLoader({
    excalibur: excalibur as unknown as ExcaliburEngine,
    events,
    backdropColor: Color.Transparent,
    setStatus: () => {},
    isWorldAlive: () => engine.isWorldAlive(),
    playLocale: (languages) => chosenLocale(playerOptions(excalibur as unknown as ExcaliburEngine), languages),
    localPlayerId: () => 'local',
    saveStore: () => engine.saveStore,
    soundShelf: () => shelf,
    reducedMotion: () => (engine as unknown as { _reducedMotion?: boolean })._reducedMotion ?? false,
    isGuest: () => (engine as unknown as { _isGuest?: boolean })._isGuest ?? false,
    mayGoTo: (mapId) => engine.together.mayGoTo(mapId),
  })
  const otherMaps = new OtherMaps({
    excalibur: excalibur as unknown as ExcaliburEngine,
    map: (mapId) => engine.gameProjectResource?.getMapResource(mapId),
    currentMapId: () => engine.currentMapId,
    isChanging: () => loader.isChanging,
    built: (mapId, command, direction) => engine.together.builtOn(mapId, command, direction),
  })
  const session = new EditorSession(scene, events)
  const assistant = new AssistantPresenceController({
    host: { getActiveScene: scene, getCamera: () => scene()?.camera ?? null, reducedMotion: () => false },
    createRenderer: (awareness) => new RemoteCursorRenderer(engine, awareness),
  })
  const execute = (command: Command, origin?: string) => engine.executeCommand(command, origin)
  const layers = new LayerOperations(scene, execute)
  Object.assign(engine, {
    events,
    excalibur,
    loader,
    run: new RunControl({
      excalibur: excalibur as unknown as ExcaliburEngine,
      events,
      loader,
      activeScene: scene,
      localPlayerId: () => 'local',
      project: () => engine.gameProjectResource,
      saveStore: () => engine.saveStore,
      turned: () => (engine as unknown as { paintClearColour(): void }).paintClearColour(),
      renewed: (edits) => engine.together.projectChanged(edits),
    }),
    history,
    otherMaps,
    session,
    assistant,
    heroFollow: new HeroFollow(excalibur, scene, assistant, events),
    layers,
    camera: new EditorCamera(excalibur as unknown as ExcaliburEngine, scene),
    zones: new ZoneOperations(scene, execute),
    edits: new EditOperations({ activeScene: scene, session, layers, assistant, events, execute }),
    viewMode: new ViewModeController(excalibur as unknown as ExcaliburEngine, scene, events),
    together: new PlayTogether({
      excalibur: excalibur as unknown as ExcaliburEngine,
      events,
      loader,
      activeScene: scene,
      project: () => engine.gameProjectResource,
      localPlayerId: () => 'local',
      now: () => clock.now,
      drawAgain: (spriteSetId) =>
        (engine as unknown as { redrawPictures(...of: unknown[]): void }).redrawPictures(
          engine.gameProjectResource,
          spriteSetId,
        ),
      applyLedEdit: (mapId, edit) =>
        (engine as unknown as Pick<PlayTogetherHost, 'applyLedEdit'>).applyLedEdit(mapId, edit),
      takeLedAir: (mapId, air) => (engine as unknown as Pick<PlayTogetherHost, 'takeLedAir'>).takeLedAir(mapId, air),
      takeLedSheets: (mapId, sheets) =>
        (engine as unknown as Pick<PlayTogetherHost, 'takeLedSheets'>).takeLedSheets(mapId, sheets),
      friendComes: () => (engine as unknown as { run: RunControl }).run.friendComes(),
    }),
    _backdropColor: Color.Transparent,
    _localPlayerId: 'local',
  })
  engine.setPlayerOptions(undefined)
  await engine.loadProject('game-project.json', { projectData: data, mapData: (id) => maps[id], ...options })

  const texts: string[] = []
  events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void texts.push(heard(text)))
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
    /**
     * Whole frames of the scene, the way Excalibur steps it: a pause is decided there.
     * The clock on the wall goes on by `passedMs`, which may be more than the run takes from it.
     */
    frame(times = 1, elapsedMs = 16, passedMs = elapsedMs) {
      Object.assign(scene(), { input: sceneInput(), _isInitialized: true })
      Object.assign(scene().camera, { _screen: excalibur.screen })
      for (let i = 0; i < times; i++) {
        clock.now += passedMs
        excalibur.emit('preupdate', {})
        scene().update(excalibur as unknown as ExcaliburEngine, elapsedMs)
        excalibur.emit('postupdate', { elapsed: elapsedMs })
      }
    },
    /** Time passes and the devices go on talking to each other, but nothing in the scene moves. */
    rest(elapsedMs = 16) {
      clock.now += elapsedMs
      excalibur.emit('preupdate', {})
      excalibur.emit('postupdate', { elapsed: 0 })
    },
    /** Run until the things that start by themselves have run, and say what the game then is. */
    observe() {
      texts.length = 0
      for (let i = 0; i < 8; i++) {
        for (const system of systems()) system.onUpdate(16)
        // Nobody is there to read the text; the next thing may start.
        for (const e of entities())
          if (e.has(ActionRunComponent)) scene().mapEvents.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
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
