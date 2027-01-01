/**
 * Skipping a running scene: it may change WHEN things happen, never what the
 * game state is afterwards.
 *
 * The proof is a comparison. The same list is played to the end by a reader
 * and skipped at several points, on the game's own systems in the game's own
 * order, and everything a save or the next scene could notice has to be
 * equal. The lists are those of the example projects, hand-written scenes
 * for the hard cases, and generated ones.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import {
  Actor,
  CollisionType,
  type Engine,
  EventEmitter,
  Keys,
  Logger,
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
  ControlLockComponent,
  DialogueStateComponent,
  EntityStatesComponent,
  EventActionsComponent,
  GameSaveStateComponent,
  ItemComponent,
  MoveRouteComponent,
  MovementComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  PlayerComponent,
  SpawnOverrideComponent,
  StatsRuntimeComponent,
  TeleportComponent,
  TileTransformComponent,
  TriggerComponent,
} from '../components/index.ts'
import type { GameSystemRuntimeContext } from '../game-systems/game-system-spec.ts'
import { BUILT_IN_GAME_SYSTEMS, effectiveComponentRegistry } from '../game-systems/registry.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { AudioPlayer } from '../services/audio-service.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { SKIP_POLICIES } from '../services/skip-policy.ts'
import { type ActionData, blockBodies, isActionData, MAX_STEPS_PER_RUN } from '../types/data/ActionData.ts'
import type { CharacterDefinition, ComponentData, Facing, FlagData } from '../types/data/index.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import type { MoveStep } from '../types/data/move-route.ts'
import type { RoutineDefinition } from '../types/data/routines.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { MAX_STEPS_PER_TICK } from './event-action.system.ts'

/** The hero's picture and the text box need a canvas; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'

type ActionType = ActionData['type']
const goAway = (who: string): ActionData =>
  who === 'this'
    ? { id: 'away', type: 'go-away', target: 'this' }
    : { id: 'away', type: 'go-away', target: 'placement', targetPlacementId: who }

type Route = Extract<ActionData, { type: 'move-route' }>
type Look = Extract<ActionData, { type: 'camera-look-at' }>

const TILE = 16
const COLUMNS = 24
const ROWS = 14
const FRAME_MS = 1000 / 60
/** How long the engine takes to bring up the map behind a door, in frames. */
const DOOR_FRAMES = 20
/** Longer than any scene here; a scene that reaches it is stuck. */
const MAX_FRAMES = 20_000

// ─────────────────────────────────────────────────────────── short forms

const walk = (dir: Facing, tiles: number): MoveStep => ({ kind: 'walk', dir, tiles })
const face = (dir: Facing): MoveStep => ({ kind: 'face', dir })
const pause = (ms: number): MoveStep => ({ kind: 'pause', ms })
const route = (who: string, steps: MoveStep[], more: Partial<Route> = {}): ActionData => ({
  id: `walk-${who}`,
  type: 'move-route',
  ...(who === 'player' || who === 'this' ? { target: who } : { target: 'placement', targetPlacementId: who }),
  steps,
  ...more,
})
const look = (more: Partial<Look>): ActionData => ({ id: 'look', type: 'camera-look-at', target: 'player', ...more })
const text = (words = 'Hello'): ActionData => ({ id: 'text', type: 'show-text', text: words })
const wait = (ms: number): ActionData => ({ id: 'wait', type: 'wait', ms })
const flag = (name: string, value: boolean | number = true): ActionData => ({
  id: `flag-${name}`,
  type: 'set-flag',
  flag: name,
  value,
})
const count = (amount: number): ActionData => ({ id: 'count', type: 'change-counter', flag: 'coins', amount })
const sfx: ActionData = { id: 'sfx', type: 'play-sfx', sound: 'ding' }
const repeat = (times: number, actions: ActionData[]): ActionData => ({ id: 'again', type: 'repeat', times, actions })
const ask = (yes: ActionData[], no: ActionData[] = []): ActionData => ({
  id: 'ask',
  type: 'ask',
  prompt: 'Sure?',
  options: [
    { id: 'yes', label: 'Yes', actions: yes },
    { id: 'no', label: 'No', actions: no },
  ],
})
const teleport: ActionData = { id: 'tp', type: 'teleport', targetMapId: 'cave', targetTileX: 1, targetTileY: 2 }
const FREE = { wait: false }

// ─────────────────────────────────────────────────────────────── the world

const HERO = {
  id: 'hero',
  name: 'Hero',
  spriteSetId: 'hero-set',
  speedTilesPerSec: 4,
} as unknown as CharacterDefinition
const HERO_SPRITES = {
  data: { id: 'hero-set', spriteWidth: 16, spriteHeight: 32, sprites: [], characterAnimations: [] },
  sprites: {},
  animations: {},
} as unknown as SpriteSetResource
const FLAGS: FlagData[] = [
  { id: 'open', name: 'Open', kind: 'boolean', scope: 'game', initial: false },
  { id: 'coins', name: 'Coins', kind: 'number', scope: 'game', initial: 0 },
  { id: 'seen', name: 'Seen', kind: 'boolean', scope: 'thing', initial: false },
] as FlagData[]
const ITEMS: ItemDefinition[] = [
  { id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand', modifiers: { attack: 1 } },
  {
    id: 'flute',
    name: 'Flute',
    kind: 'thing',
    use: { consumed: true, actions: [text('Toot'), route('ana', [walk('down', 1)]), count(2)] },
  },
  { id: 'key', name: 'Key', kind: 'thing' },
] as ItemDefinition[]
const ROUTINES: RoutineDefinition[] = [
  { id: 'greet', name: 'Greet', actions: [text(), route('ana', [walk('left', 1), face('down')]), count(1)] },
  { id: 'leave', name: 'Leave', actions: [flag('seen'), { id: 's', type: 'stop' }] },
]
const HERO_AT = { x: 2, y: 8 }

function makeMap(): MapResource {
  const mapResource = new MapResource('maps/field.json', { headless: true })
  ;(mapResource as unknown as { _mapData: unknown })._mapData = {
    id: 'field',
    name: 'field',
    columns: COLUMNS,
    rows: ROWS,
    tileWidth: TILE,
    tileHeight: TILE,
    spriteSets: [],
    objectPlacements: [],
    layers: [{ id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites: [] }],
  }
  return mapResource
}

interface Setting {
  items?: ItemDefinition[]
  routines?: RoutineDefinition[]
  /** The sign can be picked up, and its list goes with it. */
  loose?: 'from the start' | 'once its list runs'
}

/**
 * A field: a sign at (3, 3) that runs `actions`, Ana at (5, 5) and Ben at
 * (5, 10), a gate at (9, 5) that the flag `open` or a key in the bag opens,
 * a wall at (5, 2). On the hero's row: a key at (4, 8), a floor plate with a
 * list of its own at (6, 8) and a door at (11, 8). A solid crate that can be
 * picked up stands at (8, 11).
 */
async function rig(actions: readonly ActionData[], setting: Setting = {}) {
  await loadPixelFont()
  const events = new EventEmitter<EngineEventMap>()
  const mapResource = makeMap()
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

  const place = (id: string, x: number, y: number, speed?: number): Actor => {
    const actor = new Actor({ x: x * TILE + 8, y: y * TILE + 8, width: TILE, height: TILE })
    actor.body.collisionType = CollisionType.PreventCollision
    actor.addComponent(new PlacementIdComponent(id))
    actor.addComponent(new TileTransformComponent(x, y, 'ground'))
    if (speed !== undefined) actor.addComponent(new MovementComponent(speed))
    scene.add(actor)
    return actor
  }
  const sign = place('sign', 3, 3)
  sign.addComponent(new EventActionsComponent([...actions]))
  const loosen = () => {
    sign.addComponent(new ItemComponent('key'))
    sign.addComponent(new TriggerComponent('walk-onto'))
  }
  if (setting.loose === 'from the start') loosen()
  const ana = place('ana', 5, 5, 4)
  ana.addComponent(new CollisionComponent())
  const ben = place('ben', 5, 10, 3)
  ben.addComponent(new CollisionComponent())
  const gate = place('gate', 9, 5)
  const shut: ComponentData[] = [{ type: 'collision' }]
  const open: ComponentData[] = [{ type: 'collision', blocking: false }]
  gate.addComponent(new CollisionComponent())
  gate.addComponent(
    new EntityStatesComponent(
      [
        { id: 'flag', when: { flag: 'open' }, components: open },
        { id: 'key', when: { type: 'has-item', itemId: 'key' }, components: open },
      ],
      shut,
    ),
  )
  const key = place('key', 4, 8)
  key.addComponent(new ItemComponent('key'))
  key.addComponent(new TriggerComponent('walk-onto'))
  const plate = place('plate', 6, 8)
  plate.addComponent(new TriggerComponent('walk-onto', true))
  plate.addComponent(new EventActionsComponent([flag('seen'), count(100)]))
  const crate = place('crate', 8, 11)
  crate.addComponent(new CollisionComponent())
  crate.addComponent(new ItemComponent('sword'))
  crate.addComponent(new TriggerComponent('walk-onto'))
  const door = place('door', 11, 8)
  door.addComponent(new TriggerComponent('walk-onto'))
  door.addComponent(new TeleportComponent('house', 7, 7))

  SessionState.set(scene, new SpawnOverrideComponent(HERO_AT.x, HERO_AT.y, 'down'))
  const heard: string[] = []
  const components: ComponentData[] = [{ type: 'stats', maxHp: 6, hp: 2, attack: 1, defense: 0 }]
  const context: GameSystemRuntimeContext = {
    events,
    mapResource,
    entityLibrary: [{ id: HERO.id, name: HERO.name, components }],
    componentRegistry: effectiveComponentRegistry(),
    config: {},
    flags: FLAGS,
    items: setting.items ?? ITEMS,
    routines: setting.routines ?? ROUTINES,
    sounds: [{ id: 'ding', name: 'Ding' }] as unknown as GameSystemRuntimeContext['sounds'],
    audio: { play: (entry: { id: string }) => void heard.push(entry.id) } as unknown as AudioPlayer,
    localPlayerId: 'me',
    heroFigure: () => ({ character: HERO, spriteSet: HERO_SPRITES }),
  }
  const systems: System[] = ['core', 'stats', 'inventory', 'economy', 'audio'].flatMap((id) =>
    BUILT_IN_GAME_SYSTEMS[id].runtime(context),
  )
  // Only these: the scene's own systems need a screen.
  scene.world.clearSystems()
  scene.world.systemManager.systems.push(motion, ...systems)
  scene.world.systemManager.initialize()
  applyRuntimeMode(scene, true)
  const wall = mapResource.getTileMapForPlane('ground')?.getTile(5, 2)
  if (wall) wall.isSolid = true

  const seen = { texts: 0, asks: 0, frames: 0, skipped: 0, teleports: [] as string[], ends: [] as string[] }
  let mapLeftIn = -1
  events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ hold }) => void (hold ? seen.asks++ : seen.texts++))
  events.on(EngineEvent.FRAME_SKIPPED, () => void seen.skipped++)
  events.on(EngineEvent.MOVE_ROUTE_FINISHED, ({ reason }) => void seen.ends.push(reason))
  events.on(EngineEvent.TELEPORT_REQUESTED, (p) => {
    seen.teleports.push(`${p.targetMapId} ${p.targetTileX},${p.targetTileY}`)
    if (mapLeftIn < 0) mapLeftIn = DOOR_FRAMES
  })

  const running = () => scene.world.entityManager.entities.some((e) => e.has(ActionRunComponent))
  const walking = () => scene.world.entityManager.entities.some((e) => e.has(MoveRouteComponent))
  const hero = () => scene.world.entityManager.entities.find((e) => e.has(PlayerComponent)) as Actor

  const frame = (times = 1) => {
    for (let i = 0; i < times; i++) {
      seen.frames++
      if (mapLeftIn > 0) mapLeftIn--
      for (const system of scene.world.systemManager.systems) system.onUpdate(FRAME_MS)
      scene.world.entityManager.findEntitiesForRemoval()
      scene.world.entityManager.processComponentRemovals()
      scene.world.entityManager.processEntityRemovals()
    }
  }
  /** Reads to the end while anybody walks, then presses; picks the first answer. */
  const read = () => {
    const box = SessionState.get(scene, DialogueStateComponent)
    if (box && !held.has(Keys.Enter) && (box.hold || !walking())) held.add(Keys.Enter)
    else held.clear()
  }
  const placed = (): Record<string, unknown> => {
    const out: Record<string, unknown> = {}
    for (const entity of scene.world.entityManager.entities) {
      const id = entity.get(PlacementIdComponent)?.id
      const at = entity.get(TileTransformComponent)
      if (!id || !at) continue
      const pos = (entity as Actor).pos
      out[id] = [at.tileX, at.tileY, Math.round(pos.x), Math.round(pos.y), entity.has(CollisionComponent)]
    }
    return out
  }

  // The hero stands on the map and is hurt before anything begins.
  frame(2)
  const live = hero().get(StatsRuntimeComponent)
  if (live) live.hp = 2
  for (const { id, use } of setting.items ?? ITEMS) {
    if (use) events.emit(EngineEvent.ITEM_PICKED_UP, { itemId: id, qty: 2, playerId: 'me' })
  }
  seen.frames = 0

  return {
    scene,
    events,
    ana,
    ben,
    sign,
    seen,
    heard,
    hero,
    frame,
    running,
    walking,
    run: () => sign.get(ActionRunComponent),
    boxOpen: () => SessionState.get(scene, DialogueStateComponent) !== null,
    asking: () => SessionState.get(scene, AskStateComponent) !== null,
    focus: () => SessionState.get(scene, CameraFocusComponent),
    locked: () => SessionState.get(scene, ControlLockComponent) !== null,
    record: () => SessionState.get(scene, GameSaveStateComponent)?.record,
    start: () => {
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: sign.id, by: 'action-button' })
      if (setting.loose === 'once its list runs') loosen()
    },
    skip: () => events.emit(EngineEvent.SKIP_REQUESTED, {}),
    /** Play until nothing is going on any more or the map is left, calling `before` ahead of every frame. */
    settle: (before: (frame: number) => void = () => {}) => {
      for (let i = 0; i < MAX_FRAMES; i++) {
        if (mapLeftIn === 0) return i
        if (mapLeftIn < 0 && !running() && !walking()) {
          // What the last step changed shows with the next frame.
          frame()
          return i
        }
        before(i)
        read()
        frame()
      }
      throw new Error('the scene never came to an end')
    },
    /** Everything a save or the next scene could notice. */
    state: () => {
      const actor = hero()
      const pc = actor.get(PlayerActorComponent)
      return JSON.stringify(
        {
          record: SessionState.get(scene, GameSaveStateComponent)?.record,
          hp: actor.get(StatsRuntimeComponent)?.hp,
          maxHp: actor.get(StatsRuntimeComponent)?.maxHp,
          hero: [Math.round(actor.pos.x), Math.round(actor.pos.y), pc?.facing],
          placed: placed(),
          teleports: seen.teleports,
          ends: seen.ends,
          camera: SessionState.get(scene, CameraFocusComponent) !== null,
          locked: SessionState.get(scene, ControlLockComponent) !== null,
          box: SessionState.get(scene, DialogueStateComponent) !== null,
        },
        null,
        1,
      )
    },
    dispose: () => scene.world.clearSystems(),
  }
}

type Rig = Awaited<ReturnType<typeof rig>>

function tileOf(actor: Actor): string {
  const foot = actor.get(PlayerActorComponent)?.footOffsetY ?? 0
  return `${Math.floor(actor.pos.x / TILE)},${Math.floor((actor.pos.y + foot) / TILE)}`
}

/** Steps that cannot do anything are reported; the generated lists are full of them. */
function quietly<T>(body: () => T): T {
  const logger = Logger.getInstance()
  const { warn, info } = logger
  logger.warn = () => {}
  logger.info = () => {}
  try {
    return body()
  } finally {
    logger.warn = warn
    logger.info = info
  }
}

/**
 * Play `actions` through, then skip them at the start and at `points` places
 * in between, once with a single request and, where the scene goes on after it,
 * once asking again on every frame (so also after each question). The
 * differences, as text; none is the claim.
 */
async function differences(name: string, actions: readonly ActionData[], points: number, setting: Setting = {}) {
  const once = async (before: (r: Rig, frame: number) => void) => {
    const r = await rig(actions, setting)
    return quietly(() => {
      r.start()
      const frames = r.settle((i) => before(r, i))
      const state = r.state()
      r.dispose()
      return { frames, state }
    })
  }
  const played = await once(() => {})
  const at = new Set([0])
  for (let i = 1; i <= points; i++) at.add(Math.floor((played.frames * i) / (points + 1)))
  const out: string[] = []
  for (const point of at) {
    let goesOn = true
    for (const again of [false, true]) {
      // Over with the first request: nobody would ask again, and the same would be played once more.
      if (!goesOn) break
      const skipped = await once((r, i) => {
        if (i === point || (again && i > point)) r.skip()
      })
      goesOn = skipped.frames > point + 1
      if (skipped.state === played.state) continue
      const how = `${name}, skipped at frame ${point} of ${played.frames}${again ? ' and on' : ''}`
      out.push(`${how}\n${JSON.stringify(actions)}\nplayed ${played.state}\nskipped ${skipped.state}`)
    }
  }
  return out
}

// ─────────────────────────────────────────────────────────────── the lists

const SCENES: Record<string, ActionData[]> = {
  'a scene with everything': [
    text(),
    route('ana', [walk('right', 2), face('up')]),
    look({ target: 'placement', targetPlacementId: 'ben' }),
    wait(400),
    sfx,
    flag('open'),
    text('Bye'),
    count(3),
  ],
  'a gate the list opens right before somebody walks through': [text(), flag('open'), route('ana', [walk('right', 7)])],
  'a gate that stays shut': [route('ana', [walk('right', 7), walk('down', 1)]), flag('open')],
  'a gate that shuts behind somebody': [
    flag('open'),
    route('ana', [walk('right', 7)], FREE),
    wait(1500),
    flag('open', false),
    route('ben', [walk('up', 5), walk('right', 6)]),
  ],
  'the hero takes the key on the way and opens the gate': [
    route('player', [walk('right', 3), walk('up', 3), walk('right', 6)]),
    flag('seen'),
  ],
  'the hero walks over a plate with a list of its own': [route('player', [walk('right', 6)]), text(), flag('seen')],
  'the hero walks over the plate while nobody waits': [route('player', [walk('right', 6)], FREE), text(), wait(10)],
  'the hero walks through a door in the middle of a walk': [
    text(),
    route('player', [walk('right', 15)]),
    flag('open'),
    count(5),
  ],
  'the hero reaches a door while the list waits': [route('player', [walk('right', 12)], FREE), wait(8000), count(5)],
  'the hero reaches a door while a text is read': [route('player', [walk('right', 12)], FREE), text(), count(5)],
  'the hero turns after the last tile': [route('player', [walk('right', 1), walk('down', 1), face('left')])],
  'the hero turns back to where they looked before the walk': [
    route('player', [walk('right', 1), walk('up', 2), face('right')]),
  ],
  'a list that goes on while somebody walks': [route('ana', [walk('down', 4)], FREE), wait(500), flag('seen')],
  'a second walk takes over from the first': [
    route('ana', [walk('left', 5)], FREE),
    wait(600),
    route('ana', [walk('down', 2)]),
    count(1),
  ],
  'there and back again around a text': [
    route('ana', [walk('left', 4)], FREE),
    text(),
    route('ana', [walk('right', 4)]),
  ],
  'two people who want the same tile': [
    route('ana', [walk('down', 6)], FREE),
    route('ben', [walk('up', 6)], FREE),
    wait(3000),
    text(),
  ],
  'somebody in the way who moves on': [
    route('ben', [walk('up', 4)], FREE),
    route('ana', [pause(700), walk('down', 3), walk('right', 2)]),
  ],
  'somebody walks where the hero has just taken a crate away': [
    text(),
    route('player', [walk('down', 3), walk('right', 6), walk('down', 1)], { wait: false, throughWalls: true }),
    route('ben', [walk('down', 1), pause(2000), walk('right', 6)]),
  ],
  'somebody walks where another has just gone away': [text(), goAway('ana'), route('ben', [walk('up', 6)]), count(1)],
  'a list that goes on when its own thing has gone away': [text(), goAway('this'), text(), wait(300), count(1)],
  'through walls, to the edge of the map': [route('ana', [walk('up', 9), walk('left', 1)], { throughWalls: true })],
  'a walk past the time limit': [route('ben', [pause(29_000), walk('right', 5)]), count(1)],
  'a question in the middle': [
    text(),
    route('ana', [walk('down', 1)]),
    ask([text(), route('ben', [walk('left', 2)]), flag('seen')]),
    wait(200),
    count(1),
  ],
  'a question while somebody still walks': [route('ana', [walk('down', 4)], FREE), ask([count(4)]), text()],
  'a loop of texts and steps': [repeat(5, [text(), route('ana', [walk('down', 1)]), wait(50), count(1)])],
  'a teleport after a walk nobody waits for': [route('ana', [walk('down', 4)], FREE), wait(300), teleport, count(9)],
  'a stop inside a routine': [text(), { id: 'c', type: 'call-routine', routineId: 'leave' }, count(9)],
}

/** Small numbers from a seed, so a failure can be run again. */
function randomFrom(seed: number): (below: number) => number {
  let state = seed + 1
  return (below) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff
    return (state >>> 8) % below
  }
}

type Random = ReturnType<typeof randomFrom>

/** One way to write each action; a type without one does not compile. */
const GENERATORS: Record<ActionType, (random: Random, depth: number) => ActionData> = {
  'show-text': () => text(),
  ask: (random, depth) => ask(generate(random, depth + 1), generate(random, depth + 1)),
  'set-flag': (random) => flag(['open', 'seen'][random(2)], random(3) > 0),
  'change-counter': (random) => count(random(9) - 4),
  'give-item': (random) => ({ id: 'give', type: 'give-item', itemId: ['key', 'sword', 'flute'][random(3)], qty: 1 }),
  'take-item': (random) => ({ id: 'take', type: 'take-item', itemId: ['key', 'sword', 'flute'][random(3)], qty: 1 }),
  'change-gold': (random) => ({ id: 'gold', type: 'change-gold', amount: random(20) - 5 }),
  heal: (random) => ({ id: 'heal', type: 'heal', amount: random(2) === 0 ? 'full' : 1 }),
  equip: () => ({ id: 'equip', type: 'equip', itemId: 'sword' }),
  unequip: () => ({ id: 'unequip', type: 'unequip', slot: 'hand' }),
  'open-bag': () => ({ id: 'bag', type: 'open-bag' }),
  'go-away': (random) => goAway(['this', 'ana', 'ben'][random(3)]),
  'friend-join': () => ({ id: 'join', type: 'friend-join', target: 'placement', targetPlacementId: 'ana' }),
  'friend-leave': () => ({ id: 'leave', type: 'friend-leave' }),
  'save-game': () => ({ id: 'save', type: 'save-game' }),
  teleport: () => teleport,
  'play-sfx': () => sfx,
  'show-sign': () => ({ id: 'sign', type: 'show-sign', target: 'player', sign: 'heart' }),
  'leave-trace': () => ({ id: 'trace', type: 'leave-trace', spriteSetId: 'floor', spriteId: 1, tiles: 3 }),
  'change-music': (random) => ({ id: 'music', type: 'change-music', to: (['silence', 'map'] as const)[random(2)] }),
  'change-mood': (random) => ({ id: 'mood', type: 'change-mood', mood: (['night', 'map'] as const)[random(2)] }),
  wait: (random) => wait(random(1200)),
  if: (random, depth) => ({
    id: 'if',
    type: 'if',
    condition: random(2) === 0 ? { flag: 'open' } : { type: 'has-item', itemId: 'key' },
    // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block.
    then: generate(random, depth + 1),
    otherwise: generate(random, depth + 1),
  }),
  repeat: (random, depth) => repeat(random(4), generate(random, depth + 1)),
  stop: () => ({ id: 'stop', type: 'stop' }),
  'end-game': () => ({ id: 'end', type: 'end-game' }),
  'call-routine': (random) => ({ id: 'call', type: 'call-routine', routineId: ['greet', 'greet', 'leave'][random(3)] }),
  'camera-look-at': (random) =>
    look([{}, { target: 'placement' as const, targetPlacementId: 'ana' }, { easeMs: 0, holdMs: 0 }][random(3)]),
  'move-route': (random) =>
    route(['player', 'ana', 'ben', 'ana', 'nobody'][random(5)], generateSteps(random), {
      wait: random(2) === 0,
      throughWalls: random(5) === 0,
    }),
}
const ALL_TYPES = Object.keys(GENERATORS) as ActionType[]
/** What a generated list mostly consists of; the types that end it come up rarely. */
const COMMON = ALL_TYPES.filter((type) => !['stop', 'teleport', 'end-game'].includes(type))

function generateSteps(random: Random): MoveStep[] {
  const facing = (): Facing => (['up', 'down', 'left', 'right', 'right'] as const)[random(5)]
  return Array.from(
    { length: random(4) },
    () => [walk(facing(), 1 + random(5)), walk(facing(), 1 + random(3)), face(facing()), pause(random(400))][random(4)],
  )
}

function generate(random: Random, depth = 0): ActionData[] {
  // Walks are what a skip can get wrong, so every second action is one.
  const pick = (): ActionType => {
    if (random(2) === 0) return 'move-route'
    if (random(15) === 0) return ALL_TYPES[random(ALL_TYPES.length)]
    return COMMON[random(COMMON.length)]
  }
  return Array.from({ length: depth > 1 ? random(2) : 2 + random(4) }, () => {
    const type = pick()
    // A question inside an answer is refused by the editor and by the runtime.
    return GENERATORS[depth > 0 && (type === 'ask' || type === 'open-bag') ? 'show-text' : type](random, depth)
  })
}

interface ProjectList {
  name: string
  actions: ActionData[]
  setting: Setting
}

/** Every action list and every dialogue anywhere in `games/`, with the items and routines of its project. */
function projectLists(): ProjectList[] {
  // The suites run in the folder of their package.
  const root = '../../games'
  const out: ProjectList[] = []
  for (const game of readdirSync(root)) {
    const projectFile = `${root}/${game}/game-project.json`
    if (!existsSync(projectFile)) continue
    const project = JSON.parse(readFileSync(projectFile, 'utf8'))
    const setting: Setting = { items: project.items ?? [], routines: project.routines ?? [] }
    const visit = (value: unknown, path: string): void => {
      if (value === null || typeof value !== 'object') return
      const { type, actions, lines } = value as { type?: unknown; actions?: unknown; lines?: unknown }
      if (Array.isArray(actions) && type !== 'repeat' && actions.every(isActionData) && actions.length > 0) {
        out.push({ name: path, actions, setting })
      }
      if (type === 'dialogue' && Array.isArray(lines)) {
        const said = lines.map((line, i) => ({ id: `line-${i}`, type: 'show-text', text: line }) as ActionData)
        out.push({ name: path, actions: said, setting })
      }
      for (const [key, inner] of Object.entries(value)) visit(inner, `${path}/${key}`)
    }
    visit(project, game)
    for (const file of readdirSync(`${root}/${game}/maps`)) {
      if (!file.endsWith('.json')) continue
      visit(JSON.parse(readFileSync(`${root}/${game}/maps/${file}`, 'utf8')), `${game}/${file}`)
    }
  }
  return out
}

function typesIn(actions: readonly ActionData[], into: Set<ActionType>): void {
  for (const action of actions) {
    into.add(action.type)
    for (const body of blockBodies(action)) typesIn(body, into)
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('skip: played and skipped leave the same game', async () => {
    const covered = new Set<ActionType>()

    await it('for every list in the example projects', async () => {
      const lists = projectLists()
      expect(lists.length > 10).toBe(true)
      // Many doors carry the same list; what matters is the list and its project.
      const different = new Map(lists.map((list) => [JSON.stringify([list.actions, list.setting]), list]))
      for (const { name, actions, setting } of different.values()) {
        typesIn(actions, covered)
        expect(await differences(name, actions, 5, setting)).toStrictEqual([])
      }
    })

    for (const [name, actions] of Object.entries(SCENES)) {
      await it(`for ${name}`, async () => {
        typesIn(actions, covered)
        expect(await differences(name, actions, 8)).toStrictEqual([])
      })
    }

    await it('for a list that is over because the hero takes its thing away', async () => {
      const actions = [text(), route('player', [walk('up', 5), walk('right', 4)]), count(5)]
      for (const loose of ['from the start', 'once its list runs'] as const) {
        expect(await differences(`a sign loose ${loose}`, actions, 8, { loose })).toStrictEqual([])
      }
    })

    await it('for each action type between two others', async () => {
      for (const type of ALL_TYPES) {
        const actions = [route('ana', [walk('down', 2)], FREE), GENERATORS[type](randomFrom(7), 0), count(1)]
        typesIn(actions, covered)
        expect(await differences(type, actions, 3)).toStrictEqual([])
      }
    })

    await it('for generated lists', async () => {
      for (let seed = 0; seed < 60; seed++) {
        const actions = generate(randomFrom(seed))
        expect(await differences(`seed ${seed}`, actions, 3)).toStrictEqual([])
      }
    })

    await it('with every action type among them', async () => {
      expect(Object.keys(SKIP_POLICIES).filter((type) => !covered.has(type as ActionType))).toStrictEqual([])
    })
  })

  await describe('skip: what is going on ends at once', async () => {
    const started = async (actions: ActionData[], frames = 3) => {
      const r = await rig(actions)
      r.start()
      r.frame(frames)
      return r
    }

    await it('an open text box closes, and no later one opens', async () => {
      const r = await started([text(), text(), flag('seen')])
      expect(r.boxOpen()).toBe(true)
      r.skip()
      expect(r.boxOpen()).toBe(false)
      r.frame()
      expect(r.running()).toBe(false)
      expect(r.locked()).toBe(false)
      expect(r.boxOpen()).toBe(false)
      expect(r.seen.texts).toBe(1)
      expect(r.record()?.world.things.sign).toStrictEqual({ seen: true })
    })

    await it('a wait is over', async () => {
      const r = await started([wait(60_000), wait(60_000), count(1)])
      r.skip()
      r.frame()
      expect(r.running()).toBe(false)
      expect(r.record()?.world.flags.coins).toBe(1)
    })

    await it('the camera jumps, stays for the question and comes back with the end', async () => {
      const there = look({ target: 'tile', tileX: 9, tileY: 9, easeMs: 2000, holdMs: 5000 })
      const r = await started([there, ask([])])
      expect(r.focus()?.easeMs).toBe(2000)
      r.skip()
      r.frame()
      expect(r.asking()).toBe(true)
      expect([r.focus()?.tileX, r.focus()?.easeMs]).toStrictEqual([9, 0])
      r.settle()
      expect(r.focus()).toBe(null)

      const later = await started([text(), there, ask([])])
      later.skip()
      later.frame()
      expect([later.focus()?.tileX, later.focus()?.easeMs]).toStrictEqual([9, 0])
    })

    await it('a look that is passed over never moves the camera, however many frames the skip takes', async () => {
      const there = look({ target: 'tile', tileX: 9, tileY: 9, easeMs: 0 })
      const long = route('ben', [pause(30_000)])
      const r = await started([text(), there, long, long, long, count(1)])
      r.skip()
      let frames = 0
      while (r.running()) {
        r.frame()
        frames++
        expect(r.focus()).toBe(null)
      }
      expect(frames).toBeGreaterThan(1)
    })

    await it('the walk the list waits for lands, one it does not wait for goes on', async () => {
      const r = await started([
        route('ben', [walk('right', 9)], FREE),
        route('ana', [walk('down', 2), walk('right', 1), face('up')]),
        flag('seen'),
      ])
      r.skip()
      r.frame()
      expect(tileOf(r.ana)).toBe('6,7')
      expect(r.seen.ends).toStrictEqual(['completed'])
      expect(r.running()).toBe(false)
      expect(r.ben.has(MoveRouteComponent)).toBe(true)
      expect(tileOf(r.ben) === '14,10').toBe(false)
      r.settle()
      expect(tileOf(r.ben)).toBe('14,10')
      expect(r.seen.ends).toStrictEqual(['completed', 'completed'])
    })

    await it('99 texts and the longest single walk take one frame each', async () => {
      const texts = await started([repeat(99, [text()]), count(1)])
      texts.skip()
      texts.frame()
      expect(texts.running()).toBe(false)

      const longest = await started([route('ben', [walk('right', 9), pause(30_000)]), count(1)])
      longest.skip()
      longest.frame()
      expect(longest.running()).toBe(false)
      expect(longest.seen.ends).toStrictEqual(['time-limit'])
    })
  })

  await describe('skip: where it stops', async () => {
    await it('at a question; the rest is played, and a second request skips that', async () => {
      const r = await rig([text(), ask([text(), text()]), text(), count(1)])
      r.start()
      r.skip()
      r.frame()
      expect(r.asking()).toBe(true)
      expect(r.run()?.skipping).toBe(false)
      // A question is the player's: asking again changes nothing.
      r.skip()
      r.frame()
      expect(r.asking()).toBe(true)
      const texts = r.seen.texts
      r.settle()
      expect(r.seen.texts).toBe(texts + 3)
    })

    await it('at the bag, also when it only says that it is empty', async () => {
      const r = await rig([text(), { id: 'bag', type: 'open-bag' }, count(1)], { items: [] })
      r.start()
      r.skip()
      r.frame()
      expect(r.run()?.skipping).toBe(false)
      expect(r.boxOpen()).toBe(true)
      expect(r.record()?.world.flags.coins).toBe(0)
    })

    await it('before no door: it waits for the end, and opens for whom the scene led there', async () => {
      const ends = []
      // To the door, and past it.
      for (const tiles of [9, 12]) {
        const r = await rig([route('player', [walk('right', tiles)]), text(), count(5)])
        const from = tileOf(r.hero())
        r.start()
        r.skip()
        r.frame(12)
        ends.push([from, tileOf(r.hero()), r.record()?.world.flags.coins, r.seen.teleports.length])
      }
      expect(ends).toStrictEqual([
        ['2,8', '11,8', 5, 1],
        ['2,8', '14,8', 5, 0],
      ])
    })

    await it('leaves a run alone that does not take the controls', async () => {
      const r = await rig([wait(500), count(1)])
      r.start()
      const run = r.run()
      if (run) run.blocking = false
      r.skip()
      r.frame()
      expect(run?.skipping).toBe(false)
      expect(r.running()).toBe(true)
    })

    await it('does nothing without a scene, and does not reach into the next one', async () => {
      const r = await rig([wait(500)])
      r.skip()
      r.start()
      r.frame()
      expect(r.running()).toBe(true)
      expect(r.run()?.skipping).toBe(false)
    })
  })

  await describe('skip: what is left out, and what it may cost', async () => {
    await it('is silent, also under the feet of the hero', async () => {
      const r = await rig([sfx, wait(100), sfx, route('player', [walk('down', 3)]), sfx])
      r.events.on(EngineEvent.PLAYER_TILE_CHANGED, ({ tileX, tileY }) =>
        r.events.emit(EngineEvent.WALKED_ONTO_TILE, {
          playerId: 'local',
          tileX,
          tileY,
          properties: { footstepSound: 'ding' },
        }),
      )
      r.start()
      expect(r.heard.length).toBe(1)
      r.skip()
      r.settle()
      expect(tileOf(r.hero())).toBe('2,11')
      expect(r.heard.length).toBe(1)
      r.start()
      r.settle()
      expect(r.heard.length).toBe(6)
    })

    await it('keeps the limits: so many steps a tick, so many a run', async () => {
      const r = await rig([repeat(99, [repeat(99, [repeat(99, [text()])])])])
      r.start()
      r.skip()
      const run = r.run()
      let before = run?.steps ?? 0
      let most = 0
      const ticks = quietly(() =>
        r.settle(() => {
          most = Math.max(most, (run?.steps ?? 0) - before)
          before = run?.steps ?? 0
        }),
      )
      expect(most <= MAX_STEPS_PER_TICK).toBe(true)
      expect(run?.steps).toBe(MAX_STEPS_PER_RUN)
      expect(ticks < 200).toBe(true)
      expect(r.locked()).toBe(false)
    })

    await it('passes over frames only while a skipped scene has somebody walking', async () => {
      const r = await rig([route('ana', [walk('down', 2)]), text(), wait(100)])
      r.start()
      r.settle()
      expect(r.seen.skipped).toBe(0)
      const still = await rig([text(), wait(100), wait(9000)])
      still.start()
      still.skip()
      still.settle()
      expect(still.seen.skipped).toBe(0)
    })
  })
}
