/**
 * A shipped project of `games/`, played on its real project and map files:
 * one map (`open`), or the whole game through its doors (`playthrough`).
 */

import { readFileSync } from 'node:fs'
import {
  type Actor,
  type Engine,
  type Entity,
  EventEmitter,
  Keys,
  MotionSystem,
  Scene,
  type System,
  type Vector,
} from 'excalibur'

import {
  ActionRunComponent,
  AskStateComponent,
  CameraFocusComponent,
  CollisionComponent,
  CompanionComponent,
  ControlLockComponent,
  DialogueStateComponent,
  EntityStatesComponent,
  type GameSaveRecord,
  GameSaveStateComponent,
  GroundEffectComponent,
  initialSaveRecord,
  InputSourceComponent,
  ItemComponent,
  LooksOnComponent,
  MoveRouteComponent,
  PlacementIdComponent,
  PlayerComponent,
  SpawnOverrideComponent,
  StatsRuntimeComponent,
  TileTransformComponent,
  TriggerComponent,
} from '../components/index.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { entityToCharacter } from '../entity/convert.ts'
import { type GameSystemRuntimeContext, systemsOf } from '../game-systems/game-system-spec.ts'
import { effectiveComponentRegistry, effectiveGameSystems } from '../game-systems/registry.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { isOpenWater } from '../services/open-water.ts'
import { NO_TRACES, type Traces } from '../services/traces.ts'
import { actorFoot, actorTile } from '../services/actor-tile.ts'
import type { AudioPlayer } from '../services/audio-service.ts'
import { buildHero } from '../services/build-hero.ts'
import { heroStart } from '../services/hero-start.ts'
import { heroOf } from '../services/heroes.ts'
import { type FindPlacement, friendsOfPlayer } from '../services/friend-home.ts'
import { type LineHands, steerOverLine } from '../services/line-hands.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { captureSnapshot, restoreSnapshot } from '../services/save-snapshot.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { taskStatuses } from '../services/task-list.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import { tilePropertiesAt } from '../services/tile-surface.ts'
import type { GameProjectData, MapData, MapMusic } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EngineBus } from './engine-bus.ts'
import { isActionPressed, isAttackPressed, readMovementInput } from './player-input.ts'
import { SessionState } from '../utils/session-state.ts'
import { findWay } from '../utils/find-way.fixture.ts'
import { ObjectSpawnSystem } from '../systems/object-spawn.system.ts'
import { heard } from './heard.fixture.ts'

/** The hero's picture and the text box need a canvas; the Node leg has none, so it skips. */
export const DOM_AVAILABLE = typeof document !== 'undefined'
export const FRAME_MS = 1000 / 60
const MAX_FRAMES = 5_000
/** The suites run in the folder of their package. */
const GAMES = '../../games'

export type Json = Record<string, unknown>
export const read = <T>(file: string): T => JSON.parse(readFileSync(`${GAMES}/${file}`, 'utf8')) as T

const figures = new Map<string, SpriteSetResource>()
/** A sheet nobody paints with, read once: a game has dozens, and a story opens its maps many times. */
function figureSheet(file: string): SpriteSetResource {
  const known = figures.get(file)
  if (known) return known
  const sheet = { data: read<unknown>(file), sprites: {}, animations: {} } as unknown as SpriteSetResource
  figures.set(file, sheet)
  return sheet
}

/** The project file of a shipped game and all its maps, as they lie on the disk. */
export function wholeGame(game: string): { project: GameProjectData; maps: MapData[] } {
  const project = read<GameProjectData>(`${game}/game-project.json`)
  return { project, maps: project.maps.map(({ path }) => read<MapData>(`${game}/${path}`)) }
}

export interface Visit {
  /** Another map than the one the game starts on. */
  mapId?: string
  record?: GameSaveRecord
  /** What lies on the floors, handed on by a door. */
  traces?: Traces
  /** Where a door puts the hero; absent = the map's own start. */
  at?: { x: number; y: number }
  locale?: string
  /** Another device leads the run; this one only shows it. `true` = and plays its own hero. */
  looksOn?:
    | boolean
    | { plays?: string | null; watches: string | null; begin: (scene: Scene, world: GameSystemRuntimeContext) => void }
  /** How many play; absent = one. */
  playing?: number
  /** The bus of the engine it is played in; absent = one of its own. */
  events?: EngineBus
  /** The map is played, but another one is on the screen. */
  isElsewhere?: boolean
  /** Nobody at this device sees it, so what is there for eyes, ears and hands is left out. Its player is at another one. */
  isOutOfSight?: boolean
  /** The scene is there, and nothing was played in it yet. */
  onStage?: (stage: { scene: Scene; map: MapData }) => void
  /** What the author changed before pressing Play. */
  edit?: (project: GameProjectData, map: MapData) => void
  /** Called at the end of every frame. */
  onFrame?: (hero: Actor, map: MapData) => void
}

/** Keeps what the game asked to hear; nothing sounds. */
function listener(): AudioPlayer {
  let playing: MapMusic | null = null
  return {
    isReady: true,
    play: () => {},
    currentMusic: () => playing,
    startMusic: ({ id }, volume) => {
      playing = { soundId: id, volume }
    },
    stopMusic: () => {
      playing = null
    },
    holdMusic: () => {},
  } as AudioPlayer
}

/** A map of `game` as the engine brings it up, with a reader who presses when a text is done. */
export async function open(game: string, visit: Visit = {}) {
  await loadPixelFont()
  return stand(game, visit)
}

/** {@link open} once the font is there. */
export function stand(
  game: string,
  {
    mapId,
    record,
    traces = NO_TRACES,
    at,
    locale,
    looksOn,
    playing = 1,
    edit,
    events: bus = new EngineBus(),
    isElsewhere,
    isOutOfSight,
    onFrame,
    onStage,
  }: Visit = {},
) {
  const project = read<GameProjectData>(`${game}/game-project.json`)
  const mapRef = project.maps.find((map) => map.id === (mapId ?? project.startup.initialMapId))
  if (!mapRef) throw new Error(`fixture: ${game} has no such map`)
  const map = read<MapData>(`${game}/${mapRef.path}`)
  edit?.(project, map)
  const setOf = (id: string): SpriteSetResource => {
    const ref = project.spriteSets.find((set) => set.id === id)
    return { data: read<Json>(`${game}/${ref?.path}`), sprites: {}, animations: {} } as unknown as SpriteSetResource
  }

  const mapResource = new MapResource(mapRef.path, { headless: true })
  // The walls come from the tiles, so the walk is on the real ground.
  Object.assign(mapResource as unknown as Json, {
    _mapData: map,
    spriteSetResources: new Map((map.spriteSets ?? []).map(({ id }) => [id, setOf(id)])),
    // As in the app, where every map knows what the people of the game wear.
    _preloadedSpriteSets: new Map(project.spriteSets.map(({ id, path }) => [id, figureSheet(`${game}/${path}`)])),
  })
  const held = new Set<Keys>()
  const events = bus.forMap()
  if (!isElsewhere) events.show()
  const scene = Object.assign(new Scene(), { mapEvents: events })
  events.followHeroes((playerId) => heroOf(scene, playerId) !== null)
  scene.engine = {
    drawWidth: 640,
    drawHeight: 480,
    stats: { currFrame: { actors: { killed: 0 } } },
    screen: {
      resolution: { width: 640, height: 480 },
      pixelRatio: 1,
      contentAreaOffset: { x: 0, y: 0 },
      worldToScreenCoordinates: (at: Vector) => at,
    },
    input: { pointers: new EventEmitter(), keyboard: { isHeld: (key: Keys) => held.has(key) } },
  } as unknown as Engine
  const motion = scene.world.systemManager.systems.find((s): s is MotionSystem => s instanceof MotionSystem)
  if (!motion) throw new Error('fixture: no MotionSystem')
  mapResource.addToScene(scene)
  SessionState.set(scene, new GameSaveStateComponent(record ?? initialSaveRecord(project.flags ?? [])))
  SessionState.get(scene, GameSaveStateComponent)?.countPlaying(playing)
  SessionState.get(scene, GameSaveStateComponent)?.leaveTraces(traces)
  if (looksOn)
    SessionState.set(
      scene,
      typeof looksOn === 'object'
        ? new LooksOnComponent(looksOn.plays ?? null, looksOn.watches)
        : new LooksOnComponent('me'),
    )
  if (at) SessionState.set(scene, new SpawnOverrideComponent(at.x, at.y, 'down'))

  const hero = project.entityLibrary?.find((def) => def.id === project.playerActorId)
  const character = hero && entityToCharacter(hero, hero.id)
  if (!character) throw new Error(`fixture: ${game} has no hero`)
  const figure = { character, spriteSet: setOf(character.spriteSetId) }
  // A friend may live on another map than this one.
  const findPlacement: FindPlacement = (ofMap, placementId) => {
    const ref = project.maps.find(({ id }) => id === ofMap)
    const lives = ofMap === map.id ? map : ref && read<MapData>(`${game}/${ref.path}`)
    return lives?.objectPlacements?.find(({ id }) => id === placementId)
  }
  const audio = listener()
  const context: GameSystemRuntimeContext = {
    events,
    audio,
    sounds: project.sounds ?? [],
    mapResource,
    entityLibrary: project.entityLibrary ?? [],
    componentRegistry: effectiveComponentRegistry(project),
    config: {},
    languages: project.languages,
    locale,
    flags: project.flags ?? [],
    items: project.items ?? [],
    routines: project.routines,
    tasks: project.tasks,
    localPlayerId: 'me',
    heroFigure: () => figure,
    findPlacement,
  }
  /** Where nobody says who is there, the one who is played here is made by hand. */
  const ownHero = () =>
    buildHero(
      'me',
      heroStart(scene, mapResource, () => []),
      {
        mapResource,
        ...figure,
        library: context.entityLibrary,
        registry: context.componentRegistry,
      },
    )
  const systems: System[] = effectiveGameSystems(project).flatMap((spec) =>
    systemsOf(
      spec,
      { ...context, config: project.gameSystems?.[spec.id]?.config ?? {} },
      { looksOn: Boolean(looksOn), isOutOfSight },
    ),
  )
  const save = () => SessionState.get(scene, GameSaveStateComponent)?.record
  // Only these: the scene's own systems need a screen.
  scene.world.clearSystems()
  // As in `MapScene`: who came along is not at home as well.
  const awayIds = () => {
    const away = friendsOfPlayer(save(), 'me', findPlacement, context.entityLibrary)
    return new Set(away.map(({ placement }) => placement.id))
  }
  const spawn = new ObjectSpawnSystem(mapResource, context.entityLibrary, context.componentRegistry, awayIds)
  scene.world.systemManager.systems.push(motion, spawn, ...systems)
  if (looksOn === true) scene.world.add(ownHero())
  // First, as in the app: what was taken before is then not built again.
  applyRuntimeMode(scene, true)
  scene.world.systemManager.initialize()
  if (record) restoreSnapshot(scene, record, context.componentRegistry, 'me')
  if (typeof looksOn === 'object') looksOn.begin(scene, context)
  onStage?.({ scene, map })

  const said: string[] = []
  events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void said.push(heard(text, locale, project.languages)))
  const endings: string[] = []
  events.on(EngineEvent.ENDING_REACHED, ({ text }) => void endings.push(heard(text, locale, project.languages)))
  let door: Door | null = null
  events.on(EngineEvent.TELEPORT_REQUESTED, (to) => {
    door = to
  })
  const answers: string[] = []
  const entities = () => scene.world.entityManager.entities
  /** By the id of the library entry, or of the one place; a friend may have theirs on another map. */
  const bodiesOf = (defId: string): Actor[] => {
    // Somebody may have two places on a map, each at its own time of the story.
    const ids = new Set(map.objectPlacements?.filter((p) => p.defId === defId || p.id === defId).map(({ id }) => id))
    const isMeant = (e: Entity) =>
      ids.size ? ids.has(e.get(PlacementIdComponent)?.id ?? '') : e.get(CompanionComponent)?.home.entityId === defId
    return entities().filter(isMeant) as Actor[]
  }
  const placed = (defId: string): Actor => bodiesOf(defId)[0]
  const isHeld = () => SessionState.get(scene, ControlLockComponent) !== null
  const isFriend = (somebody: Actor) => somebody.get(CompanionComponent)?.following === true
  /** Whoever stands there or steps onto it sets it off; one only leaves a "walk-off", and "near" is not about its tile. */
  const goesOff = (thing: Actor) => !['walk-off', 'near'].includes(thing.get(TriggerComponent)?.on ?? 'walk-off')
  /** Somebody or something to walk around: a friend makes room, and what is only to be seen is no hindrance. */
  const isInTheWay = (thing: Actor) =>
    !isFriend(thing) && !thing.has(ItemComponent) && (thing.has(CollisionComponent) || goesOff(thing))
  const busy = () => entities().some((e) => e.has(ActionRunComponent) || e.has(MoveRouteComponent))
  const frame = (times = 1) => {
    for (let i = 0; i < times; i++) {
      for (const system of scene.world.systemManager.systems) system.onUpdate(FRAME_MS)
      scene.world.entityManager.findEntitiesForRemoval()
      scene.world.entityManager.processComponentRemovals()
      scene.world.entityManager.processEntityRemovals()
      onFrame?.(player(), map)
    }
  }
  const player = () => entities().find((e) => e.has(PlayerComponent)) as Actor
  if (isOutOfSight) steerOverLine(scene.engine, 'me', handsOf(held))
  /** What a player at another device says of an open text or question, in place of a key here. */
  const replyFromAfar = (box: { number: number }, question: { number: number } | null) => {
    const said = { number: (question ?? box).number, playerId: 'me' }
    const optionId = question && answers.shift()
    if (optionId) events.emit(EngineEvent.ANSWER_PICKED, { ...said, optionId })
    else events.emit(EngineEvent.TEXT_READ, said)
    frame()
  }
  const hearts = () => player().get(StatsRuntimeComponent)?.hp ?? 0
  const tileUnder = (actor: Actor) => {
    const foot = actorFoot(actor)
    return actorTile(foot.x, foot.y, 0, map.tileWidth, map.tileHeight)
  }
  const tileOf = () => tileUnder(player())
  const surfaceAt = (x: number, y: number) => tilePropertiesAt(mapResource, x, y).surface
  /** The tiles from the hero to the nearest one that `goal` likes, around the walls and what is in `avoid`. */
  const way = (goal: (x: number, y: number) => boolean, avoid?: ReadonlySet<string>): [number, number][] => {
    const { tileX, tileY } = tileOf()
    const path = findWay(
      [tileX, tileY],
      goal,
      (x, y) => !avoid?.has(`${x},${y}`) && isTileOpen(mapResource, x, y, true),
    )
    if (path) return path
    throw new Error('the hero finds no way there')
  }
  /**
   * Hold the arrow keys along `path`, as a player would, until a scene on the
   * way takes them. Returns the speeds seen on each ground.
   */
  const walk = (path: [number, number][]) => {
    const speeds = new Map<unknown, Set<number>>()
    for (const [x, y] of path) {
      for (let i = 0; ; i++) {
        if (i > 200) throw new Error(`the hero is stuck before ${x},${y}`)
        const foot = actorFoot(player())
        const dx = (x + 0.5) * map.tileWidth - foot.x
        const dy = (y + 0.5) * map.tileHeight - foot.y
        if (Math.abs(dx) < 2 && Math.abs(dy) < 2) break
        held.clear()
        if (Math.abs(dx) >= Math.abs(dy)) held.add(dx > 0 ? Keys.Right : Keys.Left)
        else held.add(dy > 0 ? Keys.Down : Keys.Up)
        const before = tileOf()
        frame()
        if (isHeld()) {
          held.clear()
          return speeds
        }
        const after = tileOf()
        // A step is seen at the end of a frame, so only a frame spent on one tile counts.
        if (before.tileX !== after.tileX || before.tileY !== after.tileY) continue
        const ground = surfaceAt(after.tileX, after.tileY) === 'water' ? 'water' : 'land'
        const speed = Math.round(player().vel.magnitude)
        speeds.set(ground, (speeds.get(ground) ?? new Set()).add(speed))
      }
    }
    held.clear()
    return speeds
  }

  const walkTo = (goal: (x: number, y: number) => boolean, where = 'there') => {
    for (let i = 0; i < 60; i++) {
      const { tileX, tileY } = tileOf()
      if (goal(tileX, tileY)) return
      if (isHeld()) {
        settle()
        continue
      }
      const inTheWay = (map.objectPlacements ?? []).filter(
        ({ id, defId }) => defId && placed(id)?.has(TileTransformComponent) && isInTheWay(placed(id)),
      )
      const avoid = new Set(inTheWay.map(({ id }) => tileUnder(placed(id))).map((at) => `${at.tileX},${at.tileY}`))
      // Not all of it at once: they may have gone on.
      walk(way(goal, avoid).slice(0, 4))
    }
    throw new Error(`the hero never comes ${where}`)
  }

  /** Let the map start what it starts by itself, then play until nothing goes on; returns the frames. */
  const settle = (before: (frame: number) => void = () => {}): number => {
    frame(5)
    for (let i = 0; i < MAX_FRAMES; i++) {
      if (!busy()) return i
      before(i)
      const box = SessionState.get(scene, DialogueStateComponent)
      const question = SessionState.get(scene, AskStateComponent)
      if (question) {
        if (!answers.length) throw new Error(`nobody said what to answer: ${question.labels.join(' / ')}`)
        if (isOutOfSight) {
          replyFromAfar(question, question)
          continue
        }
        const isOnIt = question.ids[question.highlight] === answers[0]
        const isPressing = held.size > 0
        held.clear()
        if (!isPressing) held.add(isOnIt ? Keys.Enter : Keys.Down)
        frame()
        if (!SessionState.get(scene, AskStateComponent)) answers.shift()
        continue
      }
      if (box && isOutOfSight) {
        replyFromAfar(box, null)
        continue
      }
      if (box && !held.has(Keys.Enter)) held.add(Keys.Enter)
      else held.clear()
      frame()
    }
    throw new Error(`the scene never came to an end: ${said.slice(-3).join(' | ')}`)
  }

  /** One press of the key that strikes, and the time a blow takes. */
  const strike = (look: () => void) => {
    held.clear()
    held.add(Keys.X)
    for (let i = 0; i < 27; i++) {
      frame()
      held.clear()
      look()
    }
  }

  return {
    project,
    said,
    frame,
    scene,
    events,
    /** The keys that are down. */
    held,
    player,
    /**
     * Go for an enemy until it is beaten, and read what it says then; `pauseMs` = how long
     * the hero dawdles after each blow. Returns how often they were hurt and how often they
     * had to get up again.
     */
    beat: (defId: string, pauseMs = 0) => {
      if (!placed(defId)) throw new Error(`nobody to beat: ${defId}`)
      const seen = { hurt: 0, fell: 0 }
      let last = hearts()
      let isMissing = false
      // Whoever falls has all hearts again within the same frame.
      const look = () => {
        const now = hearts()
        if (now < last) seen.hurt++
        if (now > last) seen.fell++
        last = now
      }
      for (let i = 0; placed(defId); i++) {
        if (i > 200) throw new Error(`${defId} is never beaten`)
        const foot = actorFoot(player())
        const them = actorFoot(placed(defId))
        const isNear = Math.hypot(foot.x - them.x, foot.y - them.y) < 1.6 * map.tileWidth
        if (isHeld()) settle()
        else if (isNear && !isMissing) {
          const enemy = placed(defId).get(StatsRuntimeComponent)
          const before = enemy?.hp
          strike(look)
          // Past it: they were across a corner. Then one goes beside it first.
          isMissing = enemy?.hp === before
          for (let ms = 0; ms < pauseMs && placed(defId); ms += FRAME_MS) {
            frame()
            look()
          }
        } else {
          const { tileX, tileY } = tileUnder(placed(defId))
          walk(way((x, y) => Math.abs(x - tileX) + Math.abs(y - tileY) <= 1).slice(0, 1))
          isMissing = false
        }
        look()
      }
      settle()
      frame(3)
      return seen
    },
    way,
    walk,
    tileOf,
    surfaceAt,
    /** Whether something falls into water that is thrown there. */
    isWaterAt: (tileX: number, tileY: number) => isOpenWater(scene, mapResource, { tileX, tileY }),
    isOpen: (x: number, y: number) => isTileOpen(mapResource, x, y),
    map,
    bag: () => save()?.players.me?.bag,
    gold: () => save()?.players.me?.gold ?? 0,
    hearts,
    /** What a scene has the camera look at: a tile, or the hero on the way back. `null` = nothing holds it. */
    looksAt: () => {
      const focus = SessionState.get(scene, CameraFocusComponent)
      if (!focus) return null
      return focus.tileX === null ? 'player' : `${focus.tileX},${focus.tileY}`
    },
    /** Set flags without playing what sets them, and let the map follow. */
    remember: (flags: GameSaveRecord['world']['flags']) => {
      const store = SessionState.get(scene, GameSaveStateComponent)
      if (!store) throw new Error('fixture: nothing is remembered')
      store.commit(({ world }) => void Object.assign(world.flags, flags))
      frame(3)
    },
    heroZ: () => player().z,
    /** Walk until the hero stands beside a thing or a person, who may walk about meanwhile. */
    goTo: (defId: string) => {
      if (!placed(defId)) throw new Error(`nobody to go to: ${defId}`)
      const them = () => tileUnder(placed(defId))
      const distance = (x: number, y: number) => Math.abs(x - them().tileX) + Math.abs(y - them().tileY)
      walkTo((x, y) => distance(x, y) === 1, `up to ${defId}`)
    },
    walkTo,
    /** The number of the picture a thing shows now, in the state it is in; `null` for none. */
    pictureOf: (defId: string): unknown => {
      const states = placed(defId)?.get(EntityStatesComponent)
      const shown = states?.states.find(({ id }) => id === states.activeStateId)?.components ?? []
      const visual = [...shown, ...(states?.baseComponents ?? [])].find(({ type }) => type === 'visual')
      return visual?.spriteId ?? null
    },
    /** Whether the thing is in the world now. */
    isThere: (defId: string) => placed(defId) !== undefined,
    /** How many of them are in the world now: more than one is a double. */
    howMany: (defId: string) => bodiesOf(defId).length,
    tileOfThing: (defId: string) => {
      const { tileX, tileY } = tileUnder(placed(defId))
      return [tileX, tileY]
    },
    /** Who comes along with the hero, by their library entries, the first one first. */
    friends: () =>
      entities()
        .filter((e): e is Actor => isFriend(e as Actor))
        .map((e) => e.get(CompanionComponent)?.home.entityId),
    /** What to choose when the next questions come, by the ids of the answers. */
    answer: (...ids: string[]) => void answers.push(...ids),
    /** What the game said at its end, if it came to one. */
    endings,
    /** Where the last door leads, if the hero went through one. */
    door: () => door,
    /** What a save of this moment holds, once through a file. */
    saveFile: (): GameSaveRecord =>
      JSON.parse(JSON.stringify(captureSnapshot(scene, context.componentRegistry, 'me'))) as GameSaveRecord,
    /** Every task the player knows about, and whether it is done. */
    tasks: () => Object.fromEntries([...taskStatuses(project.tasks ?? [], save())].filter(([, s]) => s !== 'hidden')),
    /** Press the action button. */
    press: () => {
      held.clear()
      held.add(Keys.Enter)
      frame()
      held.clear()
    },
    mapResource,
    music: () => audio.currentMusic?.() ?? null,
    swims: () => player().has(GroundEffectComponent),
    save,
    skip: () => events.emit(EngineEvent.SKIP_REQUESTED, {}),
    use: (defId: string, playerId?: string) =>
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: placed(defId).id, by: 'action-button', playerId }),
    settle,
    stopAndPlay: (restart: boolean) => {
      applyRuntimeMode(scene, false)
      frame()
      if (restart) SessionState.set(scene, new GameSaveStateComponent(initialSaveRecord(project.flags ?? [])))
      said.length = 0
      applyRuntimeMode(scene, true)
    },
    /** What a scene takes from the player as long as it goes on. */
    hold: () => ({
      cameraAway: SessionState.get(scene, CameraFocusComponent) !== null,
      locked: isHeld(),
      textOpen: SessionState.get(scene, DialogueStateComponent) !== null,
    }),
    dispose: () => {
      scene.world.clearSystems()
      events.close()
    },
  }
}

/** The keys that are down, as they arrive over a line from the device of the player. */
function handsOf(held: ReadonlySet<Keys>): LineHands {
  const kb = { isHeld: (key: Keys) => held.has(key) }
  return {
    begin: () => {},
    steer: (hero, { isFree }) => {
      const { dx, dy } = isFree ? readMovementInput(kb) : { dx: 0, dy: 0 }
      const actionDown = isActionPressed(kb)
      Object.assign(hero.get(InputSourceComponent) ?? {}, {
        ...{ moveX: dx, moveY: dy, actionDown },
        ...{ actionHeld: isFree && actionDown, attackHeld: isFree && isAttackPressed(kb) },
      })
    },
  }
}

type Door = EngineEventMap[EngineEvent.TELEPORT_REQUESTED]

/**
 * A whole playthrough of `game` over several maps, with what the hero has and
 * remembers carried along, from the start or from a save. `here` is the map the
 * hero is on now.
 */
export async function playthrough(
  game: string,
  { locale, events, isOutOfSight, onFrame, onStage, ...from }: Omit<Visit, 'edit'> = {},
) {
  const options = { locale, events, isOutOfSight, onFrame, onStage }
  let mapId = from.mapId ?? read<GameProjectData>(`${game}/game-project.json`).startup.initialMapId
  let here = await open(game, { ...options, ...from })
  here.settle()
  const begin = async (record: GameSaveRecord, at: { x: number; y: number }, traces?: Traces) => {
    here.dispose()
    here = await open(game, { ...options, mapId, record, at, traces })
    here.settle()
  }
  return {
    get here() {
      return here
    },
    get mapId() {
      return mapId
    },
    /** Walk up to somebody, set them off, and answer their questions; returns what was said. */
    talk: (defId: string, ...answers: string[]): string[] => {
      here.goTo(defId)
      here.said.length = 0
      here.answer(...answers)
      here.use(defId)
      here.settle()
      // Who is only there while something holds comes or goes after the list.
      here.frame(3)
      return [...here.said]
    },
    /** Walk onto a thing that lies there. */
    take: (defId: string) => {
      const [x, y] = here.tileOfThing(defId)
      here.walkTo((tx, ty) => tx === x && ty === y, `onto ${defId}`)
      here.settle()
    },
    /** Walk through the door of this map that leads to `target`, and arrive behind it. */
    go: async (target: string) => {
      const leads = here.map.objectPlacements?.find((placement) =>
        resolvePlacementDefinition(placement, here.project.entityLibrary ?? [])?.components.some(
          ({ type, targetMapId }) => type === 'teleport' && targetMapId === target,
        ),
      )
      if (!leads) throw new Error(`no door of ${mapId} leads to ${target}`)
      here.walkTo((x, y) => x === leads.tileX && y === leads.tileY, `to the door to ${target}`)
      here.settle()
      const door = here.door()
      if (door?.targetMapId !== target) throw new Error(`the door to ${target} did not open`)
      mapId = target
      const { traces } = SessionState.get(here.scene, GameSaveStateComponent) ?? {}
      await begin(here.saveFile(), { x: door.targetTileX, y: door.targetTileY }, traces)
    },
    beat: (defId: string) => here.beat(defId),
    walkOnto: (x: number, y: number) => here.walkTo((tx, ty) => tx === x && ty === y),
    has: (item: string) => (here.bag()?.[item] ?? 0) > 0,
    flag: (id: string) => here.save()?.world.flags[id],
    /** Save, close the game, and go on from the file; `edit` is what happened that the test does not play. */
    saveAndLoad: async (edit: (record: GameSaveRecord) => void = () => {}) => {
      const { tileX, tileY } = here.tileOf()
      const record = here.saveFile()
      edit(record)
      await begin(record, { x: tileX, y: tileY })
    },
  }
}
