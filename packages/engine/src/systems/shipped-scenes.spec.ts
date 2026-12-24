/**
 * The scenes the shipped projects open with, played on their real project
 * and map files: the first visit, a skip at any point of it, the second
 * visit, and what Stop, Play and Restart make of it.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import { type Actor, type Engine, EventEmitter, Keys, MotionSystem, Scene, type System } from 'excalibur'

import {
  ActionRunComponent,
  CameraFocusComponent,
  ControlLockComponent,
  DialogueStateComponent,
  type GameSaveRecord,
  GameSaveStateComponent,
  GroundEffectComponent,
  initialSaveRecord,
  MoveRouteComponent,
  PlacementIdComponent,
  PlayerComponent,
  SpawnOverrideComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { entityToCharacter } from '../entity/convert.ts'
import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import { MapFormat } from '../format/MapFormat.ts'
import type { GameSystemRuntimeContext } from '../game-systems/game-system-spec.ts'
import { effectiveComponentRegistry, effectiveGameSystems } from '../game-systems/registry.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { resolveTerrainTile, terrainIndexOf, terrainMaskAt } from '../resource/terrain.ts'
import { actorFoot, actorTile } from '../services/actor-tile.ts'
import type { AudioPlayer } from '../services/audio-service.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import { tilePropertiesAt } from '../services/tile-surface.ts'
import type { GameProjectData, MapData, MapMusic, SpriteSetData, TerrainData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { ObjectSpawnSystem } from './object-spawn.system.ts'

/** The hero's picture and the text box need a canvas; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'
const FRAME_MS = 1000 / 60
const MAX_FRAMES = 5_000
/** The suites run in the folder of their package. */
const GAMES = '../../games'

type Json = Record<string, unknown>
const read = <T>(file: string): T => JSON.parse(readFileSync(`${GAMES}/${file}`, 'utf8')) as T

interface Visit {
  /** The map to be on; absent = the one the game starts on. */
  mapId?: string
  record?: GameSaveRecord
  /** Where a door puts the hero; absent = the map's own start. */
  at?: { x: number; y: number }
  locale?: string
  /** What the author changed before pressing Play. */
  edit?: (project: GameProjectData, map: MapData) => void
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
async function open(game: string, { mapId, record, at, locale, edit }: Visit = {}) {
  await loadPixelFont()
  const project = read<GameProjectData>(`${game}/game-project.json`)
  const mapRef = project.maps.find((map) => map.id === (mapId ?? project.startup.initialMapId))
  if (!mapRef) throw new Error(`fixture: ${game} has no map ${mapId ?? 'to start on'}`)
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
  })
  const events = new EventEmitter<EngineEventMap>()
  const held = new Set<Keys>()
  const scene = new Scene()
  scene.engine = {
    drawWidth: 640,
    drawHeight: 480,
    stats: { currFrame: { actors: { killed: 0 } } },
    screen: { resolution: { width: 640, height: 480 }, pixelRatio: 1, contentAreaOffset: { x: 0, y: 0 } },
    input: { pointers: new EventEmitter(), keyboard: { isHeld: (key: Keys) => held.has(key) } },
  } as unknown as Engine
  const motion = scene.world.systemManager.systems.find((s): s is MotionSystem => s instanceof MotionSystem)
  if (!motion) throw new Error('fixture: no MotionSystem')
  mapResource.addToScene(scene)
  SessionState.set(scene, new GameSaveStateComponent(record ?? initialSaveRecord(project.flags ?? [])))
  if (at) SessionState.set(scene, new SpawnOverrideComponent(at.x, at.y, 'down'))

  const hero = project.entityLibrary?.find((def) => def.id === project.playerActorId)
  const playerCharacter = hero && entityToCharacter(hero, hero.id)
  if (!playerCharacter) throw new Error(`fixture: ${game} has no hero`)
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
    localPlayerId: 'me',
    playerCharacter,
    playerSpriteSet: setOf(playerCharacter.spriteSetId),
  }
  const systems: System[] = effectiveGameSystems(project).flatMap((spec) => spec.runtime(context))
  // Only these: the scene's own systems need a screen.
  scene.world.clearSystems()
  const spawn = new ObjectSpawnSystem(mapResource, context.entityLibrary, context.componentRegistry)
  scene.world.systemManager.systems.push(motion, spawn, ...systems)
  scene.world.systemManager.initialize()
  applyRuntimeMode(scene, true)

  const said: string[] = []
  events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void said.push(text))
  const entities = () => scene.world.entityManager.entities
  const placed = (defId: string): Actor => {
    const id = map.objectPlacements?.find((p) => p.defId === defId)?.id
    return entities().find((e) => e.get(PlacementIdComponent)?.id === id) as Actor
  }
  const busy = () => entities().some((e) => e.has(ActionRunComponent) || e.has(MoveRouteComponent))
  const frame = (times = 1) => {
    for (let i = 0; i < times; i++) {
      for (const system of scene.world.systemManager.systems) system.onUpdate(FRAME_MS)
      scene.world.entityManager.findEntitiesForRemoval()
      scene.world.entityManager.processComponentRemovals()
      scene.world.entityManager.processEntityRemovals()
    }
  }
  const save = () => SessionState.get(scene, GameSaveStateComponent)?.record
  const player = () => entities().find((e) => e.has(PlayerComponent)) as Actor
  const tileOf = () => {
    const foot = actorFoot(player())
    return actorTile(foot.x, foot.y, 0, map.tileWidth, map.tileHeight)
  }
  const surfaceAt = (x: number, y: number) => tilePropertiesAt(mapResource, scene, x, y).surface
  /** The tiles from the hero to the nearest one that `goal` likes, around the walls. */
  const way = (goal: (x: number, y: number) => boolean): [number, number][] => {
    const start = tileOf()
    const paths: [number, number][][] = [[[start.tileX, start.tileY]]]
    const seen = new Set([`${start.tileX},${start.tileY}`])
    for (const path of paths) {
      const [x, y] = path[path.length - 1]
      if (goal(x, y)) return path.slice(1)
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ]) {
        if (seen.has(`${nx},${ny}`) || !isTileOpen(mapResource, nx, ny)) continue
        seen.add(`${nx},${ny}`)
        paths.push([...path, [nx, ny]])
      }
    }
    throw new Error('the hero finds no way there')
  }
  /** Hold the arrow keys along `path`, as a player would. Returns the speeds seen on each ground. */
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

  return {
    project,
    said,
    frame,
    way,
    walk,
    /** Where a thing or a person stands. */
    at: (defId: string): [number, number] => {
      const at = placed(defId).get(TileTransformComponent)
      return [at?.tileX ?? -1, at?.tileY ?? -1]
    },
    open: (x: number, y: number) => isTileOpen(mapResource, x, y),
    bag: () => save()?.players.me?.bag,
    /** Press the action button, facing up. */
    press: () => {
      held.clear()
      held.add(Keys.Enter)
      frame()
      held.clear()
    },
    tileOf,
    surfaceAt,
    music: () => audio.currentMusic?.() ?? null,
    swims: () => player().has(GroundEffectComponent),
    save,
    skip: () => events.emit(EngineEvent.SKIP_REQUESTED, {}),
    use: (defId: string) => events.emit(EngineEvent.TRIGGER_FIRED, { entityId: placed(defId).id, by: 'action-button' }),
    /** Let the map start what it starts by itself, then play until nothing goes on; returns the frames. */
    settle: (before: (frame: number) => void = () => {}): number => {
      frame(5)
      for (let i = 0; i < MAX_FRAMES; i++) {
        if (!busy()) return i
        before(i)
        const box = SessionState.get(scene, DialogueStateComponent)
        if (box && !held.has(Keys.Enter)) held.add(Keys.Enter)
        else held.clear()
        frame()
      }
      throw new Error('the scene never came to an end')
    },
    stopAndPlay: (restart: boolean) => {
      applyRuntimeMode(scene, false)
      frame()
      if (restart) SessionState.set(scene, new GameSaveStateComponent(initialSaveRecord(project.flags ?? [])))
      said.length = 0
      applyRuntimeMode(scene, true)
    },
    /** What must be the same however the scene ended. */
    after: () => {
      const at = placed('snail-coach').get(TileTransformComponent)
      const player = entities().find((e) => e.has(PlayerComponent)) as Actor
      return {
        flags: save()?.world.flags,
        coach: [at?.tileX, at?.tileY],
        hero: [Math.round(player.pos.x), Math.round(player.pos.y)],
        cameraAway: SessionState.get(scene, CameraFocusComponent) !== null,
        locked: SessionState.get(scene, ControlLockComponent) !== null,
        textOpen: SessionState.get(scene, DialogueStateComponent) !== null,
      }
    },
    dispose: () => scene.world.clearSystems(),
  }
}

/** The placements of `game` that do something and stand in water, on all its maps. */
async function thingsInWater(game: string): Promise<string[]> {
  const project = read<GameProjectData>(`${game}/game-project.json`)
  const inWater: string[] = []
  for (const ref of project.maps) {
    const visit = await open(game, { mapId: ref.id })
    for (const placement of read<MapData>(`${game}/${ref.path}`).objectPlacements ?? []) {
      if (visit.surfaceAt(placement.tileX, placement.tileY) !== 'water') continue
      const def = placement.inline ?? project.entityLibrary?.find((d) => d.id === placement.defId)
      const components = [...(def?.components ?? []), ...(placement.overrides?.components ?? [])]
      if (components.length > 0) inWater.push(placement.id)
    }
    visit.dispose()
  }
  return inWater
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('shipped scenes: the snail race (zelda-like)', async () => {
    const DOOR = { x: 76, y: 68 }
    const met = (project: GameProjectData) => ({ [project.flags?.[0].id ?? '']: true })

    await it('plays on the first visit and ends with the coach three tiles on', async () => {
      const visit = await open('zelda-like')
      const frames = visit.settle()
      expect(visit.said).toStrictEqual([
        'Careful, please! My snail is in the middle of a race.',
        'You cannot see her? Yes. That is how fast she is.',
      ])
      expect(visit.after()).toStrictEqual({
        flags: met(visit.project),
        coach: [65, 54],
        hero: visit.after().hero,
        cameraAway: false,
        locked: false,
        textOpen: false,
      })
      // People test this map all day, so it has to be over quickly.
      expect((frames * FRAME_MS) / 1000 < 6).toBe(true)
      visit.dispose()
    })

    await it('leaves the same behind when it is skipped, wherever that happens', async () => {
      const played = await open('zelda-like')
      const frames = played.settle()
      const end = played.after()
      played.dispose()
      for (let part = 0; part < 8; part++) {
        const point = Math.floor((frames * part) / 8)
        const skipped = await open('zelda-like')
        skipped.settle((frame) => {
          if (frame === point) skipped.skip()
        })
        expect(skipped.after()).toStrictEqual(end)
        skipped.dispose()
      }
    })

    await it('is one line when the hero comes back through the door', async () => {
      const first = await open('zelda-like')
      first.settle()
      const second = await open('zelda-like', { record: first.save(), at: DOOR })
      second.settle()
      expect(second.said).toStrictEqual(['Still in the lead! Sorry, I know I am shouting. It is very exciting.'])
      expect(second.after().coach).toStrictEqual([62, 54])
      first.dispose()
      second.dispose()
    })

    await it('stays short after Stop and Play, and plays in full after Restart', async () => {
      const visit = await open('zelda-like')
      visit.settle()
      visit.stopAndPlay(false)
      visit.settle()
      expect(visit.said.length).toBe(1)
      visit.stopAndPlay(true)
      visit.settle()
      expect(visit.said.length).toBe(2)
      expect(visit.after().flags).toStrictEqual(met(visit.project))
      visit.dispose()
    })

    await it('says the same two lines at the sign and to the coach, in German too', async () => {
      const visit = await open('zelda-like', { locale: 'de' })
      visit.settle()
      const lines = [...visit.said]
      expect(lines).toStrictEqual([
        'Vorsicht, bitte! Meine Schnecke ist mitten in einem Rennen.',
        'Du siehst sie nicht? Tja. So schnell ist sie.',
      ])
      for (const who of ['sign', 'snail-coach']) {
        visit.said.length = 0
        visit.use(who)
        visit.settle()
        expect(visit.said).toStrictEqual(lines)
      }
      visit.dispose()
    })
  })

  await describe('shipped scenes: the pond (zelda-like)', async () => {
    await it('lets the hero walk in from the start, swim at half speed and hear the pond', async () => {
      const visit = await open('zelda-like')
      visit.settle()
      const forest = visit.music()
      expect(forest?.soundId).toBe('forest-ambience')
      expect(visit.swims()).toBe(false)
      const wet = (x: number, y: number) => visit.surfaceAt(x, y) === 'water'
      const speeds = visit.walk(visit.way(wet))
      // On, to where the water is all around.
      const deep = (x: number, y: number) =>
        [-2, -1, 0, 1, 2].every((dx) => [-2, -1, 0, 1, 2].every((dy) => wet(x + dx, y + dy)))
      for (const [ground, seen] of visit.walk(visit.way(deep))) {
        for (const speed of seen) speeds.set(ground, (speeds.get(ground) ?? new Set()).add(speed))
      }
      expect([...(speeds.get('land') ?? [])]).toStrictEqual([96])
      expect([...(speeds.get('water') ?? [])]).toStrictEqual([48])
      expect(visit.swims()).toBe(true)
      // The music waits to see that the hero stays.
      visit.frame(120)
      expect(visit.music()?.soundId).toBe('forest-ambience')
      expect((visit.music()?.volume ?? 1) < (forest?.volume ?? 0)).toBe(true)
      visit.dispose()
    })

    await it('covers every wet cell with the one zone', async () => {
      const visit = await open('zelda-like')
      const map = read<MapData>('zelda-like/maps/kokiri-forest.json')
      expect(map.zones?.map((zone) => zone.name)).toStrictEqual(['Pond'])
      const zoned: string[] = []
      for (const [row, first, last] of map.zones?.[0].cells ?? []) {
        for (let x = first; x <= last; x++) zoned.push(`${x},${row}`)
      }
      const wet: string[] = []
      for (let y = 0; y < map.rows; y++) {
        for (let x = 0; x < map.columns; x++) if (visit.surfaceAt(x, y) === 'water') wet.push(`${x},${y}`)
      }
      expect(zoned).toStrictEqual(wet)
      visit.dispose()
    })

    await it('has nothing to use or to touch in the water, on any map', async () => {
      expect(await thingsInWater('zelda-like')).toStrictEqual([])
    })
  })

  await describe('shipped scenes: the first steps (first-forest)', async () => {
    const forest = read<MapData>('first-forest/maps/clearing.json')

    await it('names a map and a sign that are there, with the hero right below it', async () => {
      const visit = await open('first-forest')
      visit.settle()
      const mark = visit.project.editorData?.firstSteps
      expect(mark?.mapId).toBe(visit.project.startup.initialMapId)
      const sign = forest.objectPlacements?.find((placement) => placement.id === mark?.signId)
      expect(sign?.defId).toBe('welcome-sign')
      const { tileX, tileY } = visit.tileOf()
      expect([tileX, tileY - 1]).toStrictEqual(visit.at('welcome-sign'))
      visit.press()
      visit.settle()
      expect(visit.said).toStrictEqual(['Welcome to the first forest! Look around. The pond is warm.'])
      visit.dispose()
    })

    await it('leaves room around the start to paint and to place a chest', async () => {
      const visit = await open('first-forest')
      visit.settle()
      const { tileX, tileY } = visit.tileOf()
      const taken: string[] = []
      for (let y = tileY + 1; y <= tileY + 5; y++) {
        for (let x = tileX; x <= tileX + 6; x++) if (!visit.open(x, y)) taken.push(`${x},${y}`)
      }
      expect(taken).toStrictEqual([])
      visit.dispose()
    })

    await it('lets the hero walk up to every person, the door and the way out', async () => {
      const beside =
        ([x, y]: [number, number]) =>
        (tx: number, ty: number) =>
          Math.abs(tx - x) + Math.abs(ty - y) === 1
      const outside = await open('first-forest')
      outside.settle()
      for (const who of ['juno', 'mika']) outside.walk(outside.way(beside(outside.at(who))))
      // The door is in a wall, so only from below.
      const [doorX, doorY] = outside.at('house-door')
      outside.walk(outside.way((x, y) => x === doorX && y === doorY + 1))
      outside.dispose()

      const inside = await open('first-forest', { mapId: 'house' })
      inside.settle()
      inside.walk(inside.way(beside(inside.at('toni'))))
      const wayOut = read<MapData>('first-forest/maps/house.json').objectPlacements?.find((p) => p.id === 'p-way-out')
      inside.walk(inside.way((x, y) => x === wayOut?.tileX && y === wayOut.tileY))
      inside.dispose()
    })

    await it('puts the hero on free ground on both sides of the door', async () => {
      const project = read<GameProjectData>('first-forest/game-project.json')
      const inHouse = read<MapData>('first-forest/maps/house.json')
      const doors = [...(project.entityLibrary ?? []), ...(inHouse.objectPlacements ?? []).map((p) => p.inline)]
        .flatMap((def) => def?.components ?? [])
        .filter((c) => c.type === 'teleport') as unknown as Record<
        'targetMapId' | 'targetTileX' | 'targetTileY',
        never
      >[]
      expect(doors.map((door) => door.targetMapId as string)).toStrictEqual(['house', 'clearing'])
      for (const { targetMapId, targetTileX, targetTileY } of doors) {
        const visit = await open('first-forest', { mapId: targetMapId })
        visit.settle()
        expect(visit.open(targetTileX, targetTileY)).toBe(true)
        visit.dispose()
      }
    })

    await it('has an errand that can be finished once: swim, find the book, bring it back', async () => {
      const visit = await open('first-forest')
      visit.settle()
      visit.use('juno')
      visit.settle()
      expect(visit.said.length).toBe(2)
      expect(visit.bag()).toStrictEqual({})

      const [bookX, bookY] = visit.at('lost-book')
      expect(visit.walk(visit.way((x, y) => x === bookX && y === bookY)).has('water')).toBe(true)
      visit.settle()
      expect(visit.bag()).toStrictEqual({ 'blue-book': 1 })

      const [junoX, junoY] = visit.at('juno')
      visit.walk(visit.way((x, y) => x === junoX && y === junoY - 1))
      for (let again = 0; again < 2; again++) {
        visit.said.length = 0
        visit.use('juno')
        visit.settle()
        expect(visit.said.length).toBe(again === 0 ? 2 : 1)
        expect(visit.bag()).toStrictEqual({ 'shiny-stone': 1 })
      }
      visit.dispose()
    })

    await it('has the pond as a zone, and nothing to use in the water', async () => {
      const visit = await open('first-forest')
      const zoned = (forest.zones?.[0].cells ?? []).flatMap(([y, first, last]) =>
        Array.from({ length: last - first + 1 }, (_, i) => `${first + i},${y}`),
      )
      const wet: string[] = []
      for (let y = 0; y < forest.rows; y++) {
        for (let x = 0; x < forest.columns; x++) if (visit.surfaceAt(x, y) === 'water') wet.push(`${x},${y}`)
      }
      expect(zoned).toStrictEqual(wet)
      visit.dispose()
      expect(await thingsInWater('first-forest')).toStrictEqual([])
    })

    await it('has the edges a ground brush would paint', async () => {
      const sheet = read<SpriteSetData>('first-forest/spritesets/roguelike.json')
      const terrainOf = terrainIndexOf(sheet)
      const wrong: string[] = []
      for (const map of [forest, read<MapData>('first-forest/maps/house.json')]) {
        for (const layer of map.layers) {
          const painted = new Map<string, { terrain: TerrainData; spriteId: number }>()
          for (const { x, y, spriteId } of layer.sprites ?? []) {
            const terrain = terrainOf.get(spriteId)
            if (terrain) painted.set(`${terrain.id} ${x},${y}`, { terrain, spriteId })
          }
          for (const [key, { terrain, spriteId }] of painted) {
            const [x, y] = key.split(' ')[1].split(',').map(Number)
            const mask = terrainMaskAt(x, y, (nx, ny) => painted.has(`${terrain.id} ${nx},${ny}`), map)
            if (resolveTerrainTile(terrain, mask) !== spriteId) wrong.push(`${map.id} ${key}`)
          }
        }
      }
      expect(wrong).toStrictEqual([])
    })

    await it('says everything in English and in German', async () => {
      const project = read<GameProjectData>('first-forest/game-project.json')
      GameProjectFormat.validate(project)
      const files: unknown[] = [project]
      for (const ref of project.maps) {
        const map = read<MapData>(`first-forest/${ref.path}`)
        MapFormat.validate(map)
        files.push(map)
      }
      const half: unknown[] = []
      const visit = (value: unknown): void => {
        if (typeof value !== 'object' || value === null) return
        const text = value as { en?: unknown; de?: unknown }
        if ('en' in value !== 'de' in value || text.en === '' || text.de === '') half.push(value)
        for (const inner of Object.values(value)) visit(inner)
      }
      files.forEach(visit)
      expect(half).toStrictEqual([])
    })
  })

  await describe('shipped scenes: the talking sign (blank-starter)', async () => {
    await it('says hello once, then asks for new words', async () => {
      const visit = await open('blank-starter')
      visit.settle()
      expect(visit.said).toStrictEqual([])
      visit.use('sign')
      visit.settle()
      expect(visit.said).toStrictEqual([
        'Hello! I am a sign. Today is my first day.',
        'I only know a few words. Will you teach me more?',
      ])
      visit.said.length = 0
      visit.use('sign')
      visit.settle()
      expect(visit.said).toStrictEqual(['You are back! Did you bring me new words?'])
      visit.dispose()
    })

    await it('can be taken apart in any order without a scene that hangs', async () => {
      const without = (edit: Visit['edit']) => open('blank-starter', { edit })
      const noSign = await without((project, map) => {
        project.entityLibrary = project.entityLibrary?.filter((def) => def.id !== 'sign')
        map.objectPlacements = map.objectPlacements?.filter((p) => p.defId !== 'sign')
      })
      noSign.settle()
      expect(GameProjectFormat.validate(noSign.project)).toBe(true)
      expect(noSign.said).toStrictEqual([])
      noSign.dispose()

      const noRoutine = await without((project) => {
        project.routines = []
      })
      noRoutine.use('sign')
      noRoutine.settle()
      expect(noRoutine.said).toStrictEqual([])
      noRoutine.dispose()

      const noFlag = await without((project) => {
        project.flags = []
      })
      noFlag.use('sign')
      noFlag.settle()
      expect(noFlag.said.length).toBe(2)
      noFlag.dispose()
    })
  })
}
