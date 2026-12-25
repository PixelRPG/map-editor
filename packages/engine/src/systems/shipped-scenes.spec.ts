/**
 * The scenes the shipped projects open with, played on their real project
 * and map files: the first visit, a skip at any point of it, the second
 * visit, and what Stop, Play and Restart make of it.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import { type Actor, type Engine, EventEmitter, Keys, MotionSystem, Scene, type System, type Vector } from 'excalibur'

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
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { entityToCharacter } from '../entity/convert.ts'
import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import type { GameSystemRuntimeContext } from '../game-systems/game-system-spec.ts'
import { effectiveComponentRegistry, effectiveGameSystems } from '../game-systems/registry.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { actorFoot, actorTile } from '../services/actor-tile.ts'
import type { AudioPlayer } from '../services/audio-service.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import { tilePropertiesAt } from '../services/tile-surface.ts'
import type { GameProjectData, MapData, MapMusic, SpriteSetData } from '../types/data/index.ts'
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

/** The start map of `game` as the engine brings it up, with a reader who presses when a text is done. */
async function open(game: string, { record, at, locale, edit }: Visit = {}) {
  await loadPixelFont()
  const project = read<GameProjectData>(`${game}/game-project.json`)
  const mapRef = project.maps.find((map) => map.id === project.startup.initialMapId)
  if (!mapRef) throw new Error(`fixture: ${game} has no start map`)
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
  const surfaceAt = (x: number, y: number) => tilePropertiesAt(mapResource, x, y).surface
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

export default async () => {
  await describe('where a shipped game begins', async () => {
    for (const game of ['blank-starter', 'zelda-like']) {
      await it(`${game} says it with a spawn point on its start map`, async () => {
        const project = read<GameProjectData>(`${game}/game-project.json`)
        const mapRef = project.maps.find((map) => map.id === project.startup.initialMapId)
        const { objectPlacements = [] } = read<MapData>(`${game}/${mapRef?.path}`)
        const starts = objectPlacements.filter((placement) =>
          resolvePlacementDefinition(placement, project.entityLibrary ?? [])?.components.some(
            ({ type, spawnId }) => type === 'spawn-point' && spawnId === 'player',
          ),
        )
        expect(starts).toHaveLength(1)
      })
    }
  })

  await it('the first sign of a new game has its words on its own page', async () => {
    const { entityLibrary = [], flags, routines } = read<GameProjectData>('blank-starter/game-project.json')
    const sign = entityLibrary.find(({ id }) => id === 'sign')
    expect(sign?.components.map(({ type }) => type)).toStrictEqual(['visual', 'collision', 'trigger', 'dialogue'])
    // Nothing a beginner has to understand first.
    expect([flags, routines]).toStrictEqual([undefined, undefined])
  })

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
      const project = read<GameProjectData>('zelda-like/game-project.json')
      const inWater: string[] = []
      for (const ref of project.maps) {
        const visit = await open('zelda-like', {
          edit: (data) => {
            data.startup.initialMapId = ref.id
          },
        })
        for (const placement of read<MapData>(`zelda-like/${ref.path}`).objectPlacements ?? []) {
          if (visit.surfaceAt(placement.tileX, placement.tileY) !== 'water') continue
          const def = placement.inline ?? project.entityLibrary?.find((d) => d.id === placement.defId)
          const components = [...(def?.components ?? []), ...(placement.overrides?.components ?? [])]
          if (components.length > 0) inWater.push(placement.id)
        }
        visit.dispose()
      }
      expect(inWater).toStrictEqual([])
    })
  })

  await describe('shipped scenes: the talking sign (blank-starter)', async () => {
    await it('says its two lines, every time', async () => {
      const visit = await open('blank-starter')
      visit.settle()
      expect(visit.said).toStrictEqual([])
      const words = ['Hello! I am a sign. Today is my first day.', 'I only know a few words. Will you teach me more?']
      visit.use('sign')
      visit.settle()
      expect(visit.said).toStrictEqual(words)
      visit.use('sign')
      visit.settle()
      expect(visit.said).toStrictEqual([...words, ...words])
      visit.dispose()
    })

    await it('can be taken away without a scene that hangs', async () => {
      const visit = await open('blank-starter', {
        edit: (project, map) => {
          project.entityLibrary = project.entityLibrary?.filter((def) => def.id !== 'sign')
          map.objectPlacements = map.objectPlacements?.filter((p) => p.defId !== 'sign')
        },
      })
      visit.settle()
      expect(GameProjectFormat.validate(visit.project)).toBe(true)
      expect(visit.said).toStrictEqual([])
      visit.dispose()
    })

    await it('ships water in the blank starter that is a wall only until one can swim', async () => {
      const { sprites, terrains } = read<SpriteSetData>('blank-starter/spritesets/roguelike.json')
      const water = terrains?.find((t) => t.id === 'water')
      const ids = [...Object.values(water?.tiles ?? {}), ...(water?.members ?? [])]
      const rules = new Set(
        ids.map((id) => {
          const sprite = sprites.find((s) => s.id === id)
          return `${sprite?.solid} ${sprite?.tileProperties?.swimmable}`
        }),
      )
      expect([...rules]).toStrictEqual(['true true'])
      // And nobody can swim before the child wants it: the first lake is a lake.
      const { gameSystems } = read<GameProjectData>('blank-starter/game-project.json')
      expect(gameSystems?.swimming?.enabled).toBe(false)
    })
  })
}
