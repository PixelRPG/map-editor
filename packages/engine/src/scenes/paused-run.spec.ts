/**
 * A paused run stands still as a whole and goes on where it stood. The real
 * scene with every game system there is, stepped by its own `update`; only the
 * canvas, the clock and the devices are stood in for.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  type Actor,
  Buttons,
  type Engine,
  EventEmitter,
  type ExcaliburGraphicsContext,
  Keys,
  PointerType,
  Scene,
  type ScreenElement,
  System,
  SystemType,
  type Vector,
} from 'excalibur'

import {
  ActionRunComponent,
  AskStateComponent,
  DialogueStateComponent,
  GameSaveStateComponent,
  MenuStateComponent,
  MoveRouteComponent,
  PlacementIdComponent,
  PlayCameraComponent,
  MenuIntentComponent,
  PlayerComponent,
  SkipOfferComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import { BUILT_IN_GAME_SYSTEMS } from '../game-systems/registry.ts'
import { MapResource } from '../resource/MapResource.ts'
import { watchGamepads } from '../services/gamepads.ts'
import { standInPad } from '../utils/gamepad.fixture.ts'
import { enterFrame, enterStep, stepsIn } from '../services/frame-steps.ts'
import { setPictureSize } from '../services/game-picture.ts'
import { setCanQuit } from '../services/host-quit.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { watchKeyTimes } from '../services/key-times.ts'
import { pictureClockOf } from '../services/picture-clock.ts'
import { openMenu, topMenuPage } from '../services/menu-state.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { isRunPaused, pauseRun, resumeRun } from '../services/run-pause.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { MenuInputComponent } from '../components/menu-input.component.ts'
import {
  noteTouch,
  PAUSE_BUTTON_REST_MS,
  pauseButtonRect,
  sceneTouchLayout,
  wakePauseButton,
} from '../services/scene-touch.ts'
import { claimedUi, scenePicture } from '../services/scene-ui.ts'
import { ACTION_PROMPT_SLOT } from '../systems/action-prompt.system.ts'
import { HudSystem } from '../systems/hud.system.ts'
import { GOLD_SLOT } from '../systems/economy.system.ts'
import type { ActionData, EntityDefinition, ItemDefinition, MapData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { steeringOf } from '../utils/heroes.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { MapScene } from './map.scene.ts'
import { stepsWhilePaused } from './paused-step.ts'

/** The windows and the hero's picture need a canvas; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'
const FRAME = 20
const PAUSE_FRAMES = 40
const LONG = Array.from({ length: 80 }, () => 'word').join(' ')

const text = (words = LONG): ActionData => ({ id: 't', type: 'show-text', text: words })
const wait = (ms: number): ActionData => ({ id: 'w', type: 'wait', ms })
const walk = {
  id: 'm',
  type: 'move-route',
  target: 'player',
  steps: [
    { kind: 'walk', dir: 'right', tiles: 3 },
    { kind: 'walk', dir: 'down', tiles: 2 },
  ],
} as ActionData
const look = { id: 'l', type: 'camera-look-at', target: 'tile', tileX: 30, tileY: 30, easeMs: 800 } as ActionData
const ask = (cancelOptionId?: string): ActionData => ({
  id: 'q',
  type: 'ask',
  prompt: 'Sure?',
  options: [
    { id: 'yes', label: 'Yes', actions: [] },
    { id: 'no', label: 'No', actions: [] },
  ],
  cancelOptionId,
})

const STATS = { type: 'stats', maxHp: 8, hp: 3, attack: 1, defense: 0, level: 2 }
const ITEMS: ItemDefinition[] = [
  { id: 'shell', name: 'Shell', kind: 'thing' },
  { id: 'stick', name: 'Stick', kind: 'gear', slot: 'hand' },
  { id: 'spear', name: 'Spear', kind: 'gear', slot: 'hand' },
  {
    id: 'potion',
    name: 'Potion',
    kind: 'thing',
    use: { consumed: true, actions: [{ id: 'h', type: 'heal', amount: 2 }, wait(200), text('Glug')] },
  },
]

interface Project {
  readonly items?: readonly ItemDefinition[]
  /** What the hero is made of besides a look. */
  readonly hero?: readonly unknown[]
  readonly reducedMotion?: () => boolean
}

async function game(actions: ActionData[] = [], { items, hero: components = [], reducedMotion }: Project = {}) {
  await loadPixelFont()
  const keys = new Set<Keys>()
  let downBefore = new Set<Keys>()
  const buttons = new Set<Buttons>()
  const fingers = new Set<number>()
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
  const pointers = Object.assign(new EventEmitter(), receiver(), {
    primary: new EventEmitter(),
    isDown: (id: number) => fingers.has(id),
    isDragging: () => false,
  })
  const screen = {
    resolution: { width: 360, height: 640 },
    contentArea: { width: 360, height: 640 },
    contentAreaOffset: { x: 0, y: 0 },
    worldToScreenCoordinates: (at: Vector) => at,
    screenToWorldCoordinates: (at: Vector) => at,
    pixelRatio: 1,
    events: new EventEmitter(),
  }
  const engine: Engine = {
    get drawWidth() {
      return screen.resolution.width / scene.camera.zoom
    },
    get drawHeight() {
      return screen.resolution.height / scene.camera.zoom
    },
    get halfDrawWidth() {
      return engine.drawWidth / 2
    },
    get halfDrawHeight() {
      return engine.drawHeight / 2
    },
    isLoaded: true,
    clock: { elapsed: () => 0 },
    lighting: { enabled: false },
    stats: { currFrame: { actors: {}, physics: {}, graphics: {}, duration: {}, systemDuration: {} } },
    screen,
    input: {
      pointers,
      keyboard: Object.assign(new EventEmitter(), {
        isHeld: (key: Keys) => keys.has(key),
        wasPressed: (key: Keys) => keys.has(key) && !downBefore.has(key),
        getKeys: () => [...keys],
      }),
    },
  } as unknown as Engine
  const map = {
    id: 'room',
    name: 'room',
    version: '1.0.0',
    columns: 40,
    rows: 40,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [],
    objectPlacements: [
      { id: 'sign', layerId: 'ground', tileX: 8, tileY: 8, defId: 'sign' },
      { id: 'start', layerId: 'ground', tileX: 4, tileY: 4, defId: 'start' },
    ],
    layers: [{ id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites: [] }],
  } as unknown as MapData
  const resource = new MapResource('room.json', { headless: true })
  Object.assign(resource as unknown as Record<string, unknown>, { _mapData: map, spriteSetResources: new Map() })
  const events = new EventEmitter<EngineEventMap>()
  const entityLibrary = [
    { id: 'sign', name: 'sign', components: [{ type: 'actions', actions }] },
    { id: 'start', name: 'start', components: [{ type: 'spawn-point', spawnId: 'player' }] },
    { id: 'ana', name: 'Ana', components },
  ] as unknown as EntityDefinition[]
  const scene = new MapScene(resource, events, {
    entityLibrary,
    items,
    heroFigure: () => ({ character: { id: 'ana', name: 'Ana', kind: 'hero', spriteSetId: 'none' } }),
    gameSystems: Object.values(BUILT_IN_GAME_SYSTEMS),
    reducedMotion,
  })
  scene.engine = engine
  watchGamepads(engine, () => [standInPad(buttons)])
  Object.assign(engine, { currentScene: scene })
  Object.assign(scene, { input: { update() {}, pointers: receiver() }, _isInitialized: true })
  scene.world.systemManager.initialize()
  applyRuntimeMode(scene, true)

  const taps: unknown[] = []
  events.on(EngineEvent.POINTER_TAP, (tap) => void taps.push(tap))
  const actionPresses: unknown[] = []
  events.on(EngineEvent.PLAYER_ACTION_PRESSED, (press) => void actionPresses.push(press))
  const answers: string[] = []
  events.on(EngineEvent.ASK_ANSWERED, ({ optionId }) => void answers.push(optionId))
  const skips: unknown[] = []
  events.on(EngineEvent.SKIP_REQUESTED, () => void skips.push(1))

  const quits: unknown[] = []
  events.on(EngineEvent.QUIT_REQUESTED, () => void quits.push(1))

  const frame = (times = 1) => {
    for (let i = 0; i < times; i++) {
      scene.update(engine, FRAME)
      downBefore = new Set(keys)
    }
  }
  const named = (name: string) =>
    scene.world.entities.find((e) => e.name === name && e.isActive) as ScreenElement | undefined
  const hero = () => scene.world.entities.find((e) => e.has(PlayerComponent)) as Actor
  const sign = () => scene.world.entities.find((e) => e.get(PlacementIdComponent)?.id === 'sign')
  const send = (type: string, x: number, y: number, pointerType = PointerType.Touch, pointerId = 1) => {
    // Every finger here comes after the player has seen the page.
    const menu = SessionState.get(scene, MenuInputComponent)
    if (menu && type === 'down') menu.hearsFrom = 0
    if (type === 'down') fingers.add(pointerId)
    else if (type !== 'move') fingers.delete(pointerId)
    pointers.emit(type, { pointerId, pointerType, screenPos: { x, y } } as never)
  }
  const middleOf = (name: string) => {
    const { pos, graphics } = named(name)!
    return { x: pos.x + graphics.localBounds.width / 2, y: pos.y + graphics.localBounds.height / 2 }
  }
  frame(2)
  return {
    scene,
    engine,
    screen,
    events,
    keys,
    buttons,
    taps,
    actionPresses,
    answers,
    skips,
    quits,
    frame,
    named,
    hero,
    send,
    middleOf,
    paused: () => isRunPaused(scene),
    box: () => SessionState.get(scene, DialogueStateComponent),
    /** One press of a key or a controller button, down for two frames and up again. */
    tap(what: Keys | { button: Buttons }) {
      const press = typeof what === 'object' ? () => buttons.add(what.button) : () => keys.add(what)
      press()
      frame(2)
      keys.clear()
      buttons.clear()
      frame(2)
    },
    start() {
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: sign()!.id, by: 'action-button' })
      frame()
    },
    /** What the game is now, down to the pixel. */
    state() {
      const run = sign()?.get(ActionRunComponent)
      const route = hero().get(MoveRouteComponent)
      const box = SessionState.get(scene, DialogueStateComponent)
      const play = SessionState.get(scene, PlayCameraComponent)
      return JSON.stringify([
        [hero().pos.x, hero().pos.y, hero().vel.x, hero().vel.y],
        [scene.camera.pos.x, scene.camera.pos.y, scene.camera.zoom, play?.group.zoomMs],
        run && [run.elapsedMs, run.steps, JSON.stringify(run.pending)?.replace(/:\d+/, '')],
        route && [route.legMs, route.walking],
        box && [box.page, box.revealed],
        SessionState.get(scene, AskStateComponent)?.highlight,
      ])
    },
  }
}

type Game = Awaited<ReturnType<typeof game>>

/** The clock of a screen that got one frame after `step`. What Excalibur draws needs a canvas, and the time does not. */
function clockAfter({ scene }: Game, step: () => void) {
  const screen = {} as ExcaliburGraphicsContext
  const { draw } = Scene.prototype
  Scene.prototype.draw = () => {}
  step()
  try {
    scene.draw(screen, FRAME)
  } finally {
    Scene.prototype.draw = draw
  }
  return pictureClockOf(screen)
}

/** A pause after `before` frames changes nothing about what the game is on any frame after it. */
async function goesOnWhereItStood(actions: ActionData[], before: number, after: number, prepare?: (g: Game) => void) {
  const [plain, interrupted] = [await game(actions), await game(actions)]
  for (const g of [plain, interrupted]) {
    if (actions.length > 0) g.start()
    prepare?.(g)
    g.frame(before)
  }
  const stood = interrupted.state()
  expect(stood).toBe(plain.state())
  expect(pauseRun(interrupted.scene)).toBe(true)
  interrupted.frame(PAUSE_FRAMES)
  expect(interrupted.state()).toBe(stood)
  expect(resumeRun(interrupted.scene)).toBe(true)
  let moved = false
  for (let i = 0; i < after; i++) {
    plain.frame()
    interrupted.frame()
    expect(interrupted.state()).toBe(plain.state())
    moved ||= interrupted.state() !== stood
  }
  expect(moved).toBe(true)
}

/** A run on a slow device: frames of 250 ms, in which keys and fingers move at `[ms, ...]` of the frame. */
async function slow() {
  const g = await game()
  noteTouch(g.engine)
  const times = watchKeyTimes(g.engine)
  const { keyboard, pointers } = g.engine.input as unknown as Record<string, EventEmitter>
  const STICK = { x: 70, y: 560 }
  const pressed = new Set<Keys>()
  Object.assign(keyboard, { wasPressed: (key: Keys) => pressed.has(key) })
  let endMs = 10_000
  return {
    ...g,
    moves: () => steeringOf(g.scene)?.moveX,
    menu: (rows: number) =>
      openMenu(g.scene, {
        id: 'm',
        rows: Array.from({ length: rows }, (_, i) => ({ id: `${i}`, label: 'x' })),
        cursor: 0,
      }),
    cursor: () => {
      const menu = SessionState.get(g.scene, MenuStateComponent)
      return menu && topMenuPage(menu).cursor
    },
    long(...events: [number, 'press' | 'release' | 'down' | 'move' | 'up', Keys?][]) {
      endMs += 250
      enterFrame(g.engine, endMs, 250)
      // Excalibur hands them out within the first step.
      enterStep(g.engine, 0, stepsIn(250))
      for (const [atMs, type, key] of events) {
        const event = { timeStamp: endMs - 250 + atMs }
        if (key) keyboard.emit(type, { key, originalEvent: event } as never)
        if (key && type === 'press') pressed.add(key)
        const screenPos = type === 'down' ? STICK : { x: STICK.x + 40, y: STICK.y }
        if (!key)
          pointers.emit(type, { pointerId: 1, pointerType: PointerType.Touch, screenPos, nativeEvent: event } as never)
      }
      g.scene.update(g.engine, 250)
      times.forget()
      pressed.clear()
    },
  }
}

/** A run, paused after `before` frames, on a host that can end it. */
async function quittable(actions: ActionData[] = [], before = 3) {
  const g = await game(actions)
  setCanQuit(g.engine, true)
  if (actions.length > 0) g.start()
  g.frame(before)
  pauseRun(g.scene)
  g.frame()
  return g
}

/** A paused run of a hero with a bag, and the names of what is on screen. */
async function carrying(bag: Record<string, number>, { actions = [] as ActionData[], before = 3 } = {}) {
  const g = await game(actions, { items: ITEMS, hero: [STATS] })
  for (const [itemId, qty] of Object.entries(bag)) {
    g.events.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty, playerId: LOCAL_PLAYER_ID })
  }
  if (actions.length > 0) g.start()
  g.frame(before)
  pauseRun(g.scene)
  g.frame()
  const page = () => topMenuPage(SessionState.get(g.scene, MenuStateComponent)!)
  const mine = () => SessionState.get(g.scene, GameSaveStateComponent)!.record.players[LOCAL_PLAYER_ID]
  return {
    ...g,
    page,
    mine,
    hp: () => g.hero().get(StatsRuntimeComponent)?.hp,
    ids: () => page().rows.map(({ id }) => id),
    /** Move the cursor to the row and confirm. */
    pick(id: string) {
      const to = page().rows.findIndex((row) => row.id === id)
      // The cursor passes words, so it never gets to a row of them.
      if (page().rows[to]?.kind === 'text') throw new Error(`${id} is there to be read`)
      while (page().cursor !== to) g.tap(page().cursor < to ? Keys.Down : Keys.Up)
      g.tap(Keys.Enter)
    },
  }
}

/** From the pause to the question. */
function askToQuit(g: Game) {
  g.tap(Keys.Up)
  g.tap(Keys.Enter)
}

/** Quitting from a pause leaves what stopping the run at that moment leaves, and so does the run after it. */
async function quitsLikeStop(actions: ActionData[], before: number, prepare?: (g: Game) => void) {
  const [stopped, quit] = [await game(actions), await game(actions)]
  setCanQuit(quit.engine, true)
  quit.events.on(EngineEvent.QUIT_REQUESTED, () => applyRuntimeMode(quit.scene, false))
  for (const g of [stopped, quit]) {
    if (actions.length > 0) g.start()
    prepare?.(g)
    g.frame(before)
  }
  applyRuntimeMode(stopped.scene, false)
  pauseRun(quit.scene)
  quit.frame()
  askToQuit(quit)
  quit.keys.add(Keys.Up)
  quit.frame(2)
  quit.keys.clear()
  quit.keys.add(Keys.Enter)
  quit.frame()
  expect([quit.quits.length, quit.paused()]).toStrictEqual([1, false])
  quit.keys.clear()

  const left = ({ scene }: Game) => {
    const { pos, zoom } = scene.camera
    const names = scene.world.entities.filter((e) => e.isActive).map((e) => e.name.replace(/\d+/g, ''))
    return JSON.stringify([pos.x, pos.y, zoom, names.sort()])
  }
  for (const g of [stopped, quit]) g.frame(3)
  expect(left(quit)).toBe(left(stopped))
  for (const g of [stopped, quit]) {
    applyRuntimeMode(g.scene, true)
    g.frame(5)
  }
  expect(quit.state()).toBe(stopped.state())
}

/** The systems that may do anything in a pause. A line here is a decision: see `paused-step.ts`. */
const STEPPED = [
  'AskSystem',
  'CameraControlSystem',
  'DialogueSystem',
  'EndingSystem',
  'HeadSignSystem',
  'HeroMarkSystem',
  'HudSystem',
  'InputSystem',
  'MenuSystem',
  'PictureBorderSystem',
  'RunPauseSystem',
  'SkipControlSystem',
  'TitleSystem',
  'TouchControlSystem',
]

export default async () => {
  await describe('the time of the pictures that move', async () => {
    if (!DOM_AVAILABLE) return

    await it('goes on with what is drawn, and stands in a pause', async () => {
      const g = await game()
      const steps = [() => {}, () => pauseRun(g.scene), () => resumeRun(g.scene)]
      expect(steps.map((step) => clockAfter(g, step))).toStrictEqual([
        { ms: FRAME, isStill: false },
        { ms: 0, isStill: false },
        { ms: FRAME, isStill: false },
      ])
    })

    await it('stands for somebody who wants no motion', async () => {
      expect(clockAfter(await game([], { reducedMotion: () => true }), () => {}).isStill).toBe(true)
    })
  })

  await describe('a pause on a slow device', async () => {
    if (!DOM_AVAILABLE) return

    await it('takes two taps of one long frame for two rows', async () => {
      const g = await slow()
      g.menu(4)
      g.long()
      g.long(
        [40, 'press', Keys.Down],
        [90, 'release', Keys.Down],
        [150, 'press', Keys.Down],
        [200, 'release', Keys.Down],
      )
      g.long()
      expect([g.paused(), g.cursor()]).toStrictEqual([true, 2])
    })

    await it('keeps the key that ended it from the hero', async () => {
      const g = await slow()
      let acted = false
      const input = steeringOf(g.scene)!
      Object.defineProperty(input, 'actionHeld', {
        get: () => false,
        set: (held: boolean) => {
          acted ||= held
        },
      })
      pauseRun(g.scene)
      g.long()
      g.long([120, 'press', Keys.Enter], [180, 'release', Keys.Enter])
      expect(g.paused()).toBe(false)
      g.long()
      expect(acted).toBe(false)
    })

    await it('hears the button once in a run of long frames, whenever in a frame it goes down', async () => {
      for (const atMs of [0, 40, 130, 245]) {
        const g = await slow()
        g.long()
        g.long([atMs, 'press', Keys.Space])
        g.long([100, 'release', Keys.Space])
        g.long()
        expect([atMs, g.actionPresses.length]).toStrictEqual([atMs, 1])
      }
    })

    await it('begins and ends with one press of its key each', async () => {
      const g = await slow()
      const states = [1, 2, 3].map(() => {
        g.long([120, 'press', Keys.P], [160, 'release', Keys.P])
        const paused = g.paused()
        g.long()
        return [paused, g.paused()]
      })
      expect(states).toStrictEqual([
        [true, true],
        [false, false],
        [true, true],
      ])
    })

    await it('leaves no finger behind that came during it', async () => {
      const g = await slow()
      pauseRun(g.scene)
      g.long([100, 'down'], [180, 'up'], [110, 'move'])
      resumeRun(g.scene)
      let walked = false
      g.events.on(EngineEvent.PLAYER_TILE_CHANGED, () => {
        walked = true
      })
      const from = g.hero().pos.x
      g.long()
      g.long()
      expect([walked, g.hero().pos.x, g.moves()]).toStrictEqual([false, from, 0])
    })

    await it('leaves no finger behind that was down when it began in the middle of a frame', async () => {
      const g = await slow()
      const { x } = g.hero().pos
      g.long([10, 'down'], [230, 'up'], [20, 'move'], [0, 'press', Keys.P], [30, 'release', Keys.P])
      expect(g.paused()).toBe(true)
      g.long()
      resumeRun(g.scene)
      g.long()
      g.long()
      expect(Math.abs(g.hero().pos.x - x) < 8).toBe(true)
      // And the next push is one, as long as it was.
      const from = g.hero().pos.x
      g.long([50, 'down'], [200, 'up'], [60, 'move'])
      expect(g.moves()).toBe(0)
      expect(g.hero().pos.x > from + 4).toBe(true)
    })
  })

  if (!DOM_AVAILABLE) return

  await describe('the gate of a pause', async () => {
    await it('steps no system but the listed ones, whichever game system brings it', async () => {
      const { scene, frame } = await game()
      class NewSystem extends System {
        public readonly systemType = SystemType.Update
        public steps = 0
        public onUpdate(): void {
          this.steps++
        }
      }
      const added = new NewSystem()
      scene.world.add(added)
      const stepped = new Set<string>()
      const all = scene.world.systemManager.systems.filter((system) => system.systemType === SystemType.Update)
      for (const system of all) {
        const update = system.onUpdate.bind(system)
        system.onUpdate = (elapsedMs: number) => {
          stepped.add(system.constructor.name)
          update(elapsedMs)
        }
      }
      frame()
      expect(stepped.size).toBe(new Set(all.map((system) => system.constructor.name)).size)
      expect(added.steps).toBe(1)

      pauseRun(scene)
      stepped.clear()
      frame(3)
      expect(added.steps).toBe(1)
      expect([...stepped].filter((name) => !STEPPED.includes(name))).toStrictEqual([])
      const listed = all.filter(stepsWhilePaused).map((system) => system.constructor.name)
      expect(listed.sort()).toStrictEqual(STEPPED)
      resumeRun(scene)
      frame()
      expect(added.steps).toBe(2)
    })

    await it('draws on, with no time for the pictures', async () => {
      const { scene } = await game()
      const drawn: number[] = []
      scene.world.update = (_type, elapsedMs) => void drawn.push(elapsedMs)
      const ctx = {} as never
      scene.draw(ctx, FRAME)
      pauseRun(scene)
      scene.draw(ctx, FRAME)
      expect(drawn).toStrictEqual([FRAME, 0])
    })

    await it('lets a map entered during a pause stand up first', async () => {
      const { scene, frame } = await game()
      scene.renewGameSystems()
      pauseRun(scene)
      const added: number[] = []
      class Probe extends System {
        public readonly systemType = SystemType.Update
        public onUpdate(elapsedMs: number): void {
          added.push(elapsedMs)
        }
      }
      scene.world.add(new Probe())
      frame(4)
      expect(added).toStrictEqual([0])
    })

    await it('needs a run, and ends with it', async () => {
      const { scene, frame, named } = await game()
      expect(resumeRun(scene)).toBe(false)
      pauseRun(scene)
      frame()
      expect(pauseRun(scene)).toBe(false)
      expect(named('pause-window') !== undefined).toBe(true)
      applyRuntimeMode(scene, false)
      expect(isRunPaused(scene)).toBe(false)
      frame()
      expect(named('pause-window')).toBe(undefined)
      expect(pauseRun(scene)).toBe(false)
      applyRuntimeMode(scene, true)
      expect(isRunPaused(scene)).toBe(false)
    })
  })

  await describe('a paused run goes on where it stood', async () => {
    await it('in the middle of a text', () => goesOnWhereItStood([text()], 5, 30))
    await it('in a wait', () => goesOnWhereItStood([wait(600), text('Hello')], 10, 40))
    await it('on a walked route', () => goesOnWhereItStood([walk, text('Hello')], 9, 120))
    await it('while the camera eases', () => goesOnWhereItStood([look, text('Hello')], 9, 60))
    await it('while the zoom eases', () =>
      goesOnWhereItStood([], 2, 30, ({ scene }) => {
        const play = SessionState.get(scene, PlayCameraComponent)!
        Object.assign(play.group, { fromScale: play.group.step + 1, zoomMs: 0 })
      }))
    await it('while the hero is steered, once the key is pressed again', async () => {
      const g = await game()
      g.keys.add(Keys.Right)
      g.frame(5)
      expect(g.hero().vel.x > 0).toBe(true)
      pauseRun(g.scene)
      const { x } = g.hero().pos
      g.frame(PAUSE_FRAMES)
      expect(g.hero().pos.x).toBe(x)
      resumeRun(g.scene)
      // The step he was in the middle of, and no further.
      g.frame()
      const stood = g.hero().pos.x
      expect(stood - x < 2).toBe(true)
      g.frame(3)
      expect(g.hero().pos.x).toBe(stood)
      g.keys.clear()
      g.frame()
      g.keys.add(Keys.Right)
      g.frame(3)
      expect(g.hero().pos.x > x).toBe(true)
    })
  })

  await describe('Escape and the other ways into a pause', async () => {
    await it('pauses while the hero walks about and during a text', async () => {
      const walking = await game()
      walking.tap(Keys.Escape)
      expect(walking.paused()).toBe(true)

      const reading = await game([text()])
      reading.start()
      reading.tap(Keys.Escape)
      expect(reading.paused()).toBe(true)
    })

    await it('takes one press for one step: Skip first, the pause with the next', async () => {
      const g = await game([wait(5000), text(), text()])
      g.start()
      g.frame(100)
      expect(SessionState.get(g.scene, SkipOfferComponent) !== null).toBe(true)
      g.keys.add(Keys.Escape)
      g.frame(5)
      expect([g.skips.length, g.paused()]).toStrictEqual([1, false])
      g.keys.clear()
      g.frame(2)
      g.tap(Keys.Escape)
      expect([g.skips.length, g.paused()]).toStrictEqual([1, true])
    })

    await it('leaves a question that has a way out, and pauses at one that has none', async () => {
      const leavable = await game([ask('no')])
      leavable.start()
      leavable.frame(30)
      leavable.tap(Keys.Escape)
      expect([leavable.answers, leavable.paused()]).toStrictEqual([['no'], false])

      const strict = await game([ask()])
      strict.start()
      strict.frame(30)
      strict.tap(Keys.Escape)
      expect([strict.answers, strict.paused()]).toStrictEqual([[], true])
    })

    await it('pauses with the start button whatever is on screen, and goes on with it', async () => {
      const g = await game([ask('no')])
      g.start()
      g.frame(30)
      g.tap({ button: Buttons.Start })
      expect([g.paused(), g.answers]).toStrictEqual([true, []])
      g.tap({ button: Buttons.Start })
      expect([g.paused(), g.answers]).toStrictEqual([false, []])
    })

    await it('pauses with P whatever is on screen, and goes on with it', async () => {
      const lists: ActionData[][] = [[], [text()], [ask('no')], [wait(5000), text(), text()], [walk]]
      for (const actions of lists) {
        const g = await game(actions)
        if (actions.length > 0) g.start()
        g.frame(30)
        g.tap(Keys.P)
        expect([g.paused(), g.answers, g.skips]).toStrictEqual([true, [], []])
        g.tap(Keys.P)
        expect([g.paused(), g.answers, g.skips]).toStrictEqual([false, [], []])
      }
    })

    await it('takes a P that stays down for one press, and one that is part of a shortcut for none', async () => {
      const g = await game()
      g.keys.add(Keys.P)
      g.frame(20)
      expect(g.paused()).toBe(true)
      g.keys.clear()
      g.frame()
      g.tap(Keys.P)
      expect(g.paused()).toBe(false)
      g.keys.add(Keys.ControlLeft).add(Keys.P)
      g.frame(3)
      g.keys.delete(Keys.ControlLeft)
      g.frame(3)
      expect(g.paused()).toBe(false)
    })

    await it('does not leave a page of the game itself with P', async () => {
      const g = await game()
      openMenu(g.scene, { id: 'over', rows: [{ id: 'again', label: 'Again' }], cursor: 0 })
      g.frame()
      g.tap(Keys.P)
      expect(topMenuPage(SessionState.get(g.scene, MenuStateComponent)!).id).toBe('over')
    })

    await it('ignores an Escape that was down before the run', async () => {
      const g = await game()
      applyRuntimeMode(g.scene, false)
      g.keys.add(Keys.Escape)
      applyRuntimeMode(g.scene, true)
      g.frame(3)
      expect(g.paused()).toBe(false)
    })
  })

  await describe('the pause window', async () => {
    for (const [name, press] of [
      ['Enter', Keys.Enter],
      ['Space', Keys.Space],
      ['Escape', Keys.Escape],
      ["the controller's A", { button: Buttons.Face1 }],
      ["the controller's B", { button: Buttons.Face2 }],
    ] as const) {
      await it(`goes on with ${name}, and the game hears nothing of it`, async () => {
        const g = await game([text()])
        g.start()
        g.frame(3)
        pauseRun(g.scene)
        g.frame()
        const { revealed } = g.box()!
        if (typeof press === 'object') g.buttons.add(press.button)
        else g.keys.add(press)
        g.frame()
        expect(g.paused()).toBe(false)
        expect(g.named('pause-window')).toBe(undefined)
        // Still down: neither the text nor the hero takes it for a press of theirs.
        g.frame(2)
        const box = g.box()!
        expect([box.page, box.revealed < revealed + 10]).toStrictEqual([0, true])
        expect(SessionState.get(g.scene, MenuIntentComponent)?.confirmHeld).toBe(false)
        g.keys.clear()
        g.buttons.clear()
        g.frame()
        const typed = g.box()!.revealed
        g.tap(Keys.Enter)
        expect([g.box()!.page, g.box()!.revealed > typed + 40]).toStrictEqual([0, true])
      })
    }

    await it('does not close with a key that was already down', async () => {
      const g = await game()
      g.keys.add(Keys.Enter)
      g.frame(2)
      const { length } = g.actionPresses
      pauseRun(g.scene)
      g.frame(5)
      expect(g.paused()).toBe(true)
      g.keys.clear()
      g.frame()
      g.keys.add(Keys.Enter)
      g.frame(4)
      expect([g.paused(), g.actionPresses.length]).toStrictEqual([false, length])
    })

    for (const pointerType of [PointerType.Touch, PointerType.Mouse]) {
      await it(`goes on with a ${pointerType} that lands and leaves on the button, not with any other`, async () => {
        const g = await game([text()])
        g.start()
        pauseRun(g.scene)
        g.frame()
        const { x, y } = g.middleOf('pause-continue')
        g.send('down', 20, 20, pointerType)
        g.send('up', x, y, pointerType)
        g.send('down', x, y, pointerType)
        g.send('move', 20, 20, pointerType)
        g.send('up', 20, 20, pointerType)
        g.frame()
        expect(g.paused()).toBe(true)
        g.send('down', x, y, pointerType)
        g.send('up', x, y, pointerType)
        expect(g.paused()).toBe(false)
        g.frame(2)
        expect([g.taps.length, g.box()!.page]).toStrictEqual([0, 0])
        expect(g.box()!.revealed < 10).toBe(true)
      })
    }

    await it('leaves a question alone', async () => {
      const g = await game([ask('no')])
      g.start()
      g.frame(30)
      pauseRun(g.scene)
      g.frame()
      g.tap(Keys.Down)
      expect(SessionState.get(g.scene, AskStateComponent)?.highlight).toBe(0)
      g.tap(Keys.Escape)
      expect([g.paused(), g.answers]).toStrictEqual([false, []])
    })

    await it('answers no question with a swipe that is over within one frame', async () => {
      const g = await game([ask('no')])
      g.start()
      g.frame(30)
      const { x, y } = g.middleOf('ask-rows')
      g.send('down', x, y - 5)
      g.send('up', x, y - 60)
      g.send('move', x, y - 60)
      g.frame(2)
      expect(g.answers).toStrictEqual([])
      g.send('down', x, y - 5)
      g.send('up', x, y - 5)
      g.frame(2)
      expect(g.answers.length).toBe(1)
    })

    await it('takes the answer from a finger that trembles, and none from one that strays', async () => {
      const g = await game([ask('no')])
      g.start()
      g.frame(30)
      const { x, y } = g.middleOf('ask-rows')
      const answered = (by: number) => {
        g.send('down', x, y - 5)
        g.send('move', x + by, y - 5)
        g.send('up', x + by, y - 5)
        g.frame(2)
        return g.answers.length
      }
      expect([answered(30), answered(15)]).toStrictEqual([0, 1])
    })

    await it('moves with the surface, and so does the text box behind it', async () => {
      const g = await game([text()])
      g.start()
      pauseRun(g.scene)
      g.frame()
      const [window, box] = [g.named('pause-window')!.pos.clone(), g.named('dialogue-box')!.pos.clone()]
      Object.assign(g.screen, { resolution: { width: 640, height: 360 }, contentArea: { width: 640, height: 360 } })
      g.frame()
      expect(g.named('pause-window')!.pos.x - window.x).toBe(140)
      expect(g.named('dialogue-box')!.pos.y < box.y).toBe(true)
      expect(g.box()!.page).toBe(0)
    })
  })

  await describe('quitting from a pause', async () => {
    await it('is offered only where the host can end the run', async () => {
      const g = await game()
      pauseRun(g.scene)
      g.frame()
      expect(g.named('pause-quit')).toBe(undefined)
      expect((await quittable()).named('pause-quit') !== undefined).toBe(true)
    })

    await it('asks first, and the run stays paused meanwhile', async () => {
      const g = await quittable([text()])
      askToQuit(g)
      expect(g.named('pause-window')).toBe(undefined)
      expect(g.named('quit-window') !== undefined).toBe(true)
      expect([g.paused(), g.quits.length]).toStrictEqual([true, 0])
    })

    for (const [name, press] of [
      ['Enter on the row it begins on', Keys.Enter],
      ['Escape', Keys.Escape],
      ["the controller's B", { button: Buttons.Face2 }],
      ['the start button', { button: Buttons.Start }],
    ] as const) {
      await it(`goes on playing with ${name}`, async () => {
        const g = await quittable([text()])
        askToQuit(g)
        g.tap(press)
        expect([g.paused(), g.quits.length, g.box()!.page]).toStrictEqual([false, 0, 0])
        expect(g.named('quit-window')).toBe(undefined)
      })
    }

    await it('is not done by a second tap in the same place', async () => {
      const g = await quittable()
      const { x, y } = g.middleOf('pause-quit')
      for (let i = 0; i < 2; i++) {
        g.send('down', x, y)
        g.send('up', x, y)
      }
      g.frame(2)
      expect([g.quits.length, g.taps.length]).toStrictEqual([0, 0])
    })

    for (const pointerType of [PointerType.Touch, PointerType.Mouse]) {
      await it(`asks the host once for a ${pointerType} on "Quit"`, async () => {
        const g = await quittable([text()])
        g.events.on(EngineEvent.QUIT_REQUESTED, () => applyRuntimeMode(g.scene, false))
        for (const name of ['pause-quit', 'quit-quit']) {
          const { x, y } = g.middleOf(name)
          g.send('down', x, y, pointerType)
          g.send('up', x, y, pointerType)
        }
        g.frame(2)
        expect([g.quits.length, g.paused(), g.taps.length]).toStrictEqual([1, false, 0])
        expect(g.named('quit-window')).toBe(undefined)
      })
    }

    await it('asks once for a key that stays down, also of a host that takes its time', async () => {
      const g = await quittable()
      askToQuit(g)
      g.tap(Keys.Up)
      g.keys.add(Keys.Enter)
      g.frame(10)
      expect([g.quits.length, g.paused()]).toStrictEqual([1, true])
    })

    await it('ends a run in the middle of a text as Stop does', () => quitsLikeStop([text()], 5))
    await it('ends a run at a question as Stop does', () => quitsLikeStop([ask('no')], 30))
    await it('ends a run while the zoom eases as Stop does', () =>
      quitsLikeStop([], 2, ({ scene }) => {
        const play = SessionState.get(scene, PlayCameraComponent)!
        Object.assign(play.group, { fromScale: play.group.step + 1, zoomMs: 0 })
      }))
  })

  await describe('the bag in a pause', async () => {
    await it('is there for a project with things to carry, and the team for a hero with hit points', async () => {
      const rows = async (project: Project) => {
        const g = await game([], project)
        pauseRun(g.scene)
        // Every system is on here; the tasks, the options and the keys do not depend on the project.
        const all = topMenuPage(SessionState.get(g.scene, MenuStateComponent)!).rows.map(({ id }) => id)
        expect(all.slice(-3)).toStrictEqual(['tasks', 'options', 'keys'])
        return all.slice(0, -3)
      }
      expect(await rows({})).toStrictEqual(['continue'])
      expect(await rows({ items: [] })).toStrictEqual(['continue'])
      expect(await rows({ items: ITEMS })).toStrictEqual(['continue', 'bag'])
      expect(await rows({ hero: [STATS] })).toStrictEqual(['continue', 'team'])
      expect(await rows({ items: ITEMS, hero: [STATS] })).toStrictEqual(['continue', 'bag', 'team'])
    })

    await it('leads back to its row, by its first row and by cancel', async () => {
      const g = await carrying({})
      for (const back of [Keys.Enter, Keys.Escape]) {
        g.pick('bag')
        expect([g.page().id, ...g.ids()]).toStrictEqual(['bag', 'back', 'empty'])
        g.tap(back)
        expect([g.page().id, g.page().cursor, g.paused()]).toStrictEqual(['pause', 1, true])
      }
    })

    await it('goes on with the run to play what an item does, once, and takes one', async () => {
      const g = await carrying({ potion: 2, shell: 1 })
      g.pick('bag')
      expect(g.ids()).toStrictEqual(['back', 'bag-keep-shell', 'bag-potion'])
      // Past the shell, which is there to be seen.
      g.tap(Keys.Down)
      expect([g.page().cursor, g.paused(), g.hp()]).toStrictEqual([2, true, 3])
      g.pick('bag-potion')
      expect([g.paused(), g.hp(), g.mine().bag.potion]).toStrictEqual([false, 5, 2])
      expect(g.named('bag-window')).toBe(undefined)
      g.frame(40)
      expect(g.box()?.pages[0][0]).toBe('Glug')
      g.tap(Keys.Enter)
      g.frame(3)
      expect([g.box(), g.hp(), g.mine().bag.potion]).toStrictEqual([null, 5, 1])
      expect(g.actionPresses.length).toBe(0)
    })

    for (const pointerType of [PointerType.Touch, PointerType.Mouse]) {
      await it(`uses an item with a ${pointerType}, which closes no text of it`, async () => {
        const g = await carrying({ potion: 1 })
        const press = (name: string) => {
          const { x, y } = g.middleOf(name)
          g.send('down', x, y, pointerType)
          g.frame()
          g.send('up', x, y, pointerType)
          g.frame()
        }
        press('pause-bag')
        press('bag-bag-potion')
        g.frame(20)
        expect([g.paused(), g.hp(), g.taps.length]).toStrictEqual([false, 5, 0])
        expect(g.box()?.pages[0][0]).toBe('Glug')
      })
    }

    await it('starts nothing in the middle of a text, by a disabled row or around it', async () => {
      const g = await carrying({ potion: 1, stick: 1 }, { actions: [text()], before: 5 })
      g.pick('bag')
      expect(g.page().rows.map(({ disabled }) => disabled !== undefined)).toStrictEqual([false, true, true])
      g.pick('bag-potion')
      expect([g.page().id, g.paused()]).toStrictEqual(['bag', true])
      g.events.emit(EngineEvent.BAG_ROW_PICKED, { row: 'bag-potion', playerId: LOCAL_PLAYER_ID })
      expect([g.hp(), g.mine().bag.potion]).toStrictEqual([3, 1])
      expect(g.hero().has(ActionRunComponent)).toBe(false)
    })

    await it('puts gear on and takes it off at once, and stays open on that row', async () => {
      const g = await carrying({ stick: 1, spear: 1 })
      expect(g.mine().equipped).toStrictEqual({ hand: 'stick' })
      g.pick('bag')
      expect(g.ids()).toStrictEqual(['back', 'bag-off-stick', 'bag-hold-spear'])
      g.pick('bag-hold-spear')
      expect(g.ids()).toStrictEqual(['back', 'bag-hold-stick', 'bag-off-spear'])
      expect([g.page().cursor, g.paused(), g.mine().equipped.hand]).toStrictEqual([2, true, 'spear'])
      g.tap(Keys.Enter)
      expect([g.page().cursor, g.mine().equipped.hand]).toStrictEqual([2, undefined])
      expect(g.hero().has(ActionRunComponent)).toBe(false)
      g.tap(Keys.Escape)
      expect([g.page().id, g.page().cursor]).toStrictEqual(['pause', 1])
    })

    await it('and the team tell how the hero is now, with no button but the way back', async () => {
      const g = await carrying({ stick: 1 })
      g.pick('team')
      const [back, hero, ...more] = g.page().rows
      expect([back.id, back.kind, hero.kind, more.length]).toStrictEqual(['back', undefined, 'text', 0])
      expect([hero.label, hero.details?.length]).toStrictEqual(['Ana', 2])
      expect(JSON.stringify(hero.details?.[0])).toContain('3/8')
      expect(JSON.stringify(hero.details?.[1])).toContain('Stick')
      g.tap(Keys.Down)
      expect([g.page().id, g.page().cursor]).toStrictEqual(['team', 0])
      g.pick('back')
      expect([g.page().id, g.page().cursor]).toStrictEqual(['pause', 2])
    })
  })

  await describe('a pause in a fixed picture', async () => {
    await it('has its window in the picture, and both follow the surface', async () => {
      const g = await game()
      setPictureSize(g.engine, { width: 320, height: 180 })
      g.frame(2)
      pauseRun(g.scene)
      g.frame()
      const fits = () => {
        const [picture, at] = [scenePicture(g.scene)!, g.named('pause-window')!]
        const { width, height } = at.graphics.localBounds
        expect(at.pos.x >= picture.x && at.pos.x + width <= picture.x + picture.width).toBe(true)
        expect(at.pos.y >= picture.y && at.pos.y + height <= picture.y + picture.height).toBe(true)
        expect(Math.abs(2 * at.pos.y + height - 2 * picture.y - picture.height) <= 4).toBe(true)
        // The camera shows the picture's 320 game pixels, whatever the surface.
        expect(picture.width / g.scene.camera.zoom).toBe(320)
        expect(g.named('picture-border') !== undefined).toBe(true)
      }
      fits()
      const border = g.named('picture-border')
      Object.assign(g.screen, { resolution: { width: 1280, height: 800 }, contentArea: { width: 1280, height: 800 } })
      g.frame()
      fits()
      expect(g.named('picture-border') !== border).toBe(true)
    })
  })

  await describe('the pause button on screen', async () => {
    await it('is there during a text, pauses, and is gone while the window is', async () => {
      const g = await game([text()])
      noteTouch(g.engine)
      g.start()
      g.frame()
      const seen = () => ['touch-action', 'touch-pause'].filter((name) => g.named(name)?.graphics.isVisible)
      expect(seen()).toStrictEqual(['touch-pause'])
      const { x, y } = g.middleOf('touch-pause')
      const reserved = pauseButtonRect(g.scene)
      const claimed = claimedUi(g.scene)
      expect(claimed.size).toBe(1)
      g.send('down', x, y)
      g.send('up', x, y)
      g.frame()
      expect([g.paused(), g.taps.length]).toStrictEqual([true, 0])
      g.frame()
      expect(seen()).toStrictEqual([])
      expect(sceneTouchLayout(g.scene)).toBe(null)
      // Whatever keeps off the button stays where it is.
      expect(pauseButtonRect(g.scene) === reserved && claimedUi(g.scene) === claimed).toBe(true)
      resumeRun(g.scene)
      g.frame()
      expect(seen()).toStrictEqual(['touch-pause'])
      applyRuntimeMode(g.scene, false)
      g.frame()
      expect(claimedUi(g.scene).size).toBe(0)
    })

    await it('comes with the mouse, in a smaller size, and goes when that rests', async () => {
      const g = await game([text()])
      const isShown = () => !!g.named('touch-pause')?.graphics.isVisible
      g.frame()
      expect(isShown()).toBe(false)
      wakePauseButton(g.engine)
      g.frame()
      expect([isShown(), g.named('touch-action')]).toStrictEqual([true, undefined])
      const place = pauseButtonRect(g.scene)!
      g.frame(PAUSE_BUTTON_REST_MS / FRAME)
      expect([isShown(), pauseButtonRect(g.scene) === place]).toStrictEqual([false, true])

      // Whoever reads moves neither hero nor mouse.
      g.start()
      g.frame(2 * (PAUSE_BUTTON_REST_MS / FRAME))
      expect(isShown()).toBe(true)
      const { x, y } = { x: place.x + place.width / 2, y: place.y + place.height / 2 }
      g.send('move', x, y, PointerType.Mouse, 0)
      g.frame()
      expect(isShown()).toBe(true)
      g.send('down', x, y, PointerType.Mouse, 0)
      g.send('up', x, y, PointerType.Mouse, 0)
      g.frame()
      expect([g.paused(), g.taps.length]).toStrictEqual([true, 0])
      resumeRun(g.scene)

      noteTouch(g.engine)
      g.frame(2 + PAUSE_BUTTON_REST_MS / FRAME)
      expect(isShown()).toBe(true)
      expect(pauseButtonRect(g.scene)!.width > place.width).toBe(true)
    })

    await it('shows no action hint behind its window', async () => {
      const g = await game()
      setHudSlot(g.scene, ACTION_PROMPT_SLOT, 'Talk')
      g.scene.world.systemManager.get(HudSystem)?.onUpdate(FRAME)
      expect(g.named(`hud-${ACTION_PROMPT_SLOT}`)).toBeDefined()
      pauseRun(g.scene)
      g.frame(3)
      expect(g.named(`hud-${ACTION_PROMPT_SLOT}`)).toBeUndefined()
    })

    await it('has the gold of the HUD beside it, never under it, a pause or not', async () => {
      const g = await game()
      setHudSlot(g.scene, GOLD_SLOT, 1234)
      g.frame()
      const overlap = () => {
        const gold = g.named(`hud-${GOLD_SLOT}`)!
        const [a, b] = [gold.graphics.localBounds, pauseButtonRect(g.scene)!]
        return (
          gold.pos.x < b.x + b.width &&
          b.x < gold.pos.x + a.width &&
          gold.pos.y < b.y + b.height &&
          b.y < gold.pos.y + a.height
        )
      }
      noteTouch(g.engine)
      g.frame(2)
      expect(overlap()).toBe(false)
      const { x, y } = g.named(`hud-${GOLD_SLOT}`)!.pos
      pauseRun(g.scene)
      g.frame(3)
      const after = g.named(`hud-${GOLD_SLOT}`)!.pos
      expect([after.x, after.y]).toStrictEqual([x, y])
    })

    await it('takes a finger off the stick', async () => {
      const g = await game()
      noteTouch(g.engine)
      g.frame()
      g.send('down', 70, 560, PointerType.Touch, 0)
      g.send('move', 110, 560, PointerType.Touch, 0)
      g.frame(2)
      expect(g.hero().vel.x > 0).toBe(true)
      pauseRun(g.scene)
      g.frame()
      resumeRun(g.scene)
      g.send('move', 111, 560, PointerType.Touch, 0)
      g.frame(2)
      expect(g.hero().vel.x).toBe(0)
    })
  })
}
