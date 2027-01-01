/**
 * A shipped game led on one device and looked at on others, in one process and
 * by one clock: the leader is played by the test, and with each of its frames everybody gets one.
 */

import type { Actor, Scene } from 'excalibur'
import {
  AskStateComponent,
  CameraFocusComponent,
  CarriesComponent,
  CompanionComponent,
  ControlLockComponent,
  DialogueStateComponent,
  DroppedThingComponent,
  FigureComponent,
  type GameSaveRecord,
  GameSaveStateComponent,
  HeroMarkComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  PlayerComponent,
  StatsRuntimeComponent,
  TileTransformComponent,
  TriggerFiredComponent,
} from '../components/index.ts'
import { friendsOf } from '../format/save-record.ts'
import type { MapData, SpriteSetData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EngineBus } from '../utils/engine-bus.ts'
import type { Walker } from '../utils/harvest-game.fixture.ts'
import { heard } from '../utils/heard.fixture.ts'
import { FRAME_MS, playthrough, read, stand, type Visit, wholeGame } from '../utils/shipped-game.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import type { GameMarks } from './game-marks.ts'
import { InOrder } from './in-order.ts'
import { dice, madeUpLine, type Weather } from './made-up-line.fixture.ts'
import { gameMark, mapMark, sheetMark } from './marks.ts'
import { Onlooker } from './onlooker.ts'
import { OpenMoments } from './open-moments.ts'
import { RunLeader } from './run-leader.ts'

type Stage = ReturnType<typeof stand>

/** What is said on the screen, one after the other. */
function listen(events: EngineBus) {
  const said: string[] = []
  const ears = [
    events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void said.push(`text ${heard(text)}`)),
    events.on(EngineEvent.ASK_REQUESTED, ({ prompt, options }: EngineEventMap[EngineEvent.ASK_REQUESTED]) =>
      said.push(`ask ${heard(prompt)}: ${options.map(({ id }) => id).join('/')}`),
    ),
    events.on(EngineEvent.ASK_ANSWERED, ({ optionId }) => void said.push(`answer ${optionId}`)),
    events.on(EngineEvent.ENDING_REACHED, ({ text }) => void said.push(`end ${heard(text)}`)),
  ]
  return { said, stop: () => ears.map((ear) => ear.close()) }
}

/** Everything about a scene that has to be the same on both sides once nothing moves, in words. */
export function sceneInWords(scene: Scene): string[] {
  const words = scene.world.entities.flatMap((entity) => {
    const body = entity as Actor
    const id = body.get(PlacementIdComponent)?.id
    const player = body.get(PlayerComponent)?.playerId
    if (!body.isActive || (id === undefined && player === undefined)) return []
    const friend = body.get(CompanionComponent)
    const at = body.get(TileTransformComponent)
    const hero = body.get(PlayerActorComponent)
    const stats = body.get(StatsRuntimeComponent)
    const carries = body.get(CarriesComponent)
    const drop = body.get(DroppedThingComponent)
    return [
      [
        player ?? id,
        friend && `with ${friend.home.mapId}${friend.following ? '' : ', left'}`,
        `at ${Math.round(body.pos.x * 10)},${Math.round(body.pos.y * 10)}`,
        at && `on ${at.tileX},${at.tileY}`,
        hero && `looks ${hero.facing}`,
        hero && `marked ${body.get(HeroMarkComponent)?.number}`,
        body.get(FigureComponent)?.facing && `looks ${body.get(FigureComponent)?.facing}`,
        carries && `carries ${carries.thing.get(PlacementIdComponent)?.id}${carries.isInReach ? '' : ', no room'}`,
        stats && `hp ${stats.hp}/${stats.maxHp}`,
        drop && `drop ${drop.thing.itemId}`,
        body.has(TriggerFiredComponent) && 'fired',
      ]
        .filter(Boolean)
        .join(' '),
    ]
  })
  const focus = SessionState.get(scene, CameraFocusComponent)
  const store = SessionState.get(scene, GameSaveStateComponent)
  return [
    ...words.sort(),
    `text ${SessionState.get(scene, DialogueStateComponent) !== null}`,
    `ask ${SessionState.get(scene, AskStateComponent)?.ids.join('/') ?? 'none'}`,
    `focus ${focus ? `${focus.tileX},${focus.tileY}` : 'none'}`,
    `locked ${SessionState.get(scene, ControlLockComponent) !== null}`,
    `record ${JSON.stringify(withoutPlaces(store?.record))}`,
  ]
}

/**
 * The fields by name: a record that was played has them in the order they came to be, one that was read in a
 * fixed one. What is in them keeps its order, which may be seen: a bag is shown in its own.
 */
const inOrder = (fields: object) => Object.fromEntries(Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1)))

/** Where a player stands is in the record without counting as a change of it. */
function withoutPlaces(record: GameSaveRecord | undefined) {
  if (!record) return null
  const players = Object.entries(record.players).map(([id, { tileX, tileY, facing, components, ...rest }]) => [
    id,
    inOrder(rest),
  ])
  return { world: inOrder(record.world), players }
}

/** One device that looks on. */
function device(game: string, clock: { now: number }, leader: RunLeader, marks: Marks, weather?: Weather) {
  const events = new EngineBus()
  const ears = listen(events)
  let stage: Stage | null = null
  let frames = 0
  let line = madeUpLine(() => clock.now, weather)
  const order = new InOrder()
  const lookOn = () =>
    new Onlooker(
      {
        events,
        gameId: () => marks.game,
        prepare: ({ maps }) => marks.of(Object.keys(maps)),
        order,
        show: ({ mapId, record, watches, playing, begin }) => {
          stage?.dispose()
          stage = stand(game, { mapId, record, events, playing, looksOn: { watches, begin } })
        },
      },
      line.guest,
      () => clock.now,
    )
  let onlooker: Onlooker | null = null
  let end: (() => void) | null = null
  return {
    said: ears.said,
    events,
    get line() {
      return line
    },
    get stage() {
      return stage
    },
    get onlooker() {
      return onlooker
    },
    get frames() {
      return frames
    },
    join(): void {
      line = madeUpLine(() => clock.now, weather)
      onlooker?.dispose()
      onlooker = lookOn()
      end?.()
      end = leader.admit(line.host)
    },
    /** The device is switched off. */
    leave(): void {
      end?.()
      onlooker?.dispose()
      stage?.dispose()
      ears.stop()
    },
    frame(): void {
      line.deliver()
      onlooker?.tick()
      stage?.frame()
      frames++
    },
  }
}

export type Device = ReturnType<typeof device>

interface Marks {
  readonly game: string
  of(mapIds: readonly string[]): GameMarks
}

/** Every device has the files, so it makes them out once for all. */
function marksOf(game: string): Marks {
  const { project, maps } = wholeGame(game)
  const known = new Map<string, string>()
  const once = (key: string, mark: () => string) => {
    if (!known.has(key)) known.set(key, mark())
    return known.get(key) as string
  }
  const mapOf = (id: string) => maps.find((one) => one.id === id) as MapData
  const sheetAt = (id: string) => {
    const path = project.spriteSets.find((set) => set.id === id)?.path
    return once(`sheet ${id}`, () => sheetMark(read<SpriteSetData>(`${game}/${path}`)))
  }
  return {
    game: project.id,
    of: (mapIds) => ({
      game: once('game', () => gameMark(project)),
      maps: Object.fromEntries(mapIds.map((id) => [id, once(`map ${id}`, () => mapMark(mapOf(id)))])),
      sheets: Object.fromEntries(
        mapIds.flatMap((id) => (mapOf(id).spriteSets ?? []).map((set) => [set.id, sheetAt(set.id)])),
      ),
    }),
  }
}

/** `game` from its beginning, or from `visit`, led by the test and shown on as many devices as it takes. */
export async function twoDevices(game: string, visit: Omit<Visit, 'events' | 'onFrame' | 'edit' | 'looksOn'> = {}) {
  const clock = { now: 1000 }
  const marks = marksOf(game)
  const events = new EngineBus()
  const ears = listen(events)
  const devices: Device[] = []
  let led: { scene: Scene; map: MapData } | null = null
  const hooks: (() => void)[] = []
  const moments = new OpenMoments(events, () => (led ? [led.scene] : []))
  const leader = new RunLeader(
    {
      events,
      maps: () => (led ? [led] : []),
      open: (scene) => moments.on(scene),
      gameId: () => marks.game,
      marks: (mapId, homes) => marks.of([mapId, ...homes]),
    },
    () => clock.now,
  )
  const pass = () => {
    clock.now += FRAME_MS
    leader.tick()
    for (const one of devices) one.frame()
  }
  const onFrame = () => {
    pass()
    for (const hook of hooks) hook()
  }
  const onStage = (stage: typeof led) => {
    led = stage
  }
  const played = await playthrough(game, { ...visit, events, onFrame, onStage })
  return {
    played,
    events,
    said: ears.said,
    clock,
    leader,
    /** What to do after each frame of the leader. */
    eachFrame: (hook: () => void) => {
      hooks.push(hook)
      return () => void hooks.splice(hooks.indexOf(hook), 1)
    },
    device: (weather?: Weather): Device => {
      const one = device(game, clock, leader, marks, weather)
      devices.push(one)
      return one
    },
    drop: (one: Device) => {
      one.leave()
      devices.splice(devices.indexOf(one), 1)
    },
    get isTextOpen(): boolean {
      return SessionState.get(played.here.scene, DialogueStateComponent) !== null
    },
    /** The leader stands still, and everybody else catches up. */
    rest: (ms = 1000) => {
      for (let passed = 0; passed < ms; passed += FRAME_MS) pass()
    },
    get scene(): Scene {
      return played.here.scene
    },
    friends: () => Object.values(played.here.save()?.players ?? {}).flatMap(friendsOf),
  }
}

export type Rig = Awaited<ReturnType<typeof twoDevices>>

/** What is not the same at `device` while the leader stands still, in words. */
export function differences(rig: Rig, device: Device): string[] {
  if (device.onlooker?.problem) return [`problem: ${device.onlooker.problem}`]
  if (!device.stage) return ['nothing on the screen']
  const [here, there] = [sceneInWords(rig.scene), sceneInWords(device.stage.scene)]
  return [
    ...here.filter((words) => !there.includes(words)).map((words) => `only led: ${words}`),
    ...there.filter((words) => !here.includes(words)).map((words) => `only shown: ${words}`),
  ].map((words) => words.slice(0, 600))
}

/** The leader's walker; after each thing it does `look` is called, with what it was. */
export function watched(rig: Rig, look: (what: string) => void): Walker {
  const { played } = rig
  const then = <T>(what: string, result: T): T => {
    look(what)
    return result
  }
  return {
    get mapId() {
      return played.mapId
    },
    talk: (who, ...answers) => then(`talk ${who}`, played.talk(who, ...answers)),
    take: (what) => then(`take ${what}`, played.take(what)),
    go: async (map) => then(`go ${map}`, await played.go(map)),
    beat: (who) => then(`beat ${who}`, played.beat(who)),
    walkOnto: (x, y) => then(`walk ${x},${y}`, played.walkOnto(x, y)),
    has: played.has,
    flag: played.flag,
  }
}

/** Devices that join at frames of the dice; each is compared after the next three things and leaves then. */
export function joiners(rig: Rig, { count, seed, everyFrames, weather }: Joining) {
  const roll = dice(seed)
  const found: string[] = []
  const there: { device: Device; at: number; looks: number }[] = []
  let [frames, joined, next] = [0, 0, Math.ceil(roll() * everyFrames)]
  const stop = rig.eachFrame(() => {
    frames++
    if (frames < next || joined >= count) return
    next = frames + Math.ceil(roll() * everyFrames)
    const device = rig.device({ ...weather, seed: seed + joined++ })
    device.join()
    there.push({ device, at: frames, looks: 0 })
  })
  return {
    found,
    stop,
    count: () => joined,
    look(what: string): void {
      rig.rest()
      for (const one of [...there]) {
        found.push(...differences(rig, one.device).map((words) => `joined in frame ${one.at}, after ${what}: ${words}`))
        if (++one.looks < 3) continue
        rig.drop(one.device)
        there.splice(there.indexOf(one), 1)
      }
    },
  }
}

export interface Joining {
  readonly count: number
  readonly seed: number
  readonly everyFrames: number
  readonly weather: Weather
}
