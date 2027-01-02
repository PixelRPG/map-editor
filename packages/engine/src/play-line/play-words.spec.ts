import { describe, expect, it } from '@gjsify/unit'
import { BUILT_IN_COMMANDS } from '../commands/registry.ts'
import * as filePieces from './file-pieces.ts'
import type { GameMarks, Lacks } from './game-marks.ts'
import { EDITS, type ProjectWord, type SheetWord } from './game-words.ts'
import * as hands from './hands.ts'
import type { MapSheets } from './map-sheets.ts'
import * as messages from './messages.ts'
import type { MapCopy } from '../sync/map-copy.ts'
import type { MapAir } from '../types/data/MapAir.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EVENTS } from './what-crosses.ts'

/** What an app with this version understands of the run another device leads. */
const WORDS = {
  version: 23,
  kinds:
    'bag building cannot edit file-piece file-want game hands look-on part places project ready refused reply scene sent-away sheet skip step whole',
  /** Edits of a map. */
  commands:
    'layer.add layer.duplicate layer.remove layer.rename layer.reorder layer.set-locked layer.set-plane layer.set-visibility map.floor map.resize object.place object.remove tile.cells tile.erase tile.fill tile.paint zone.edit zone.paint',
  /** Edits of the project, and what each says. */
  project: {
    'entity.upsert': 'entity',
    'entity.remove': 'entityId',
    'item.upsert': 'item',
    'flag.upsert': 'flag',
    'routine.upsert': 'routine',
    'task.upsert': 'task',
    'task.remove': 'taskId',
    'task.order': 'taskIds',
    'languages.set': 'languages plainTextLanguage',
    'systems.set': 'gameSystems',
    'sounds.set': 'sounds',
  },
}

type KeysOf<T> = T extends unknown ? keyof T : never
/** Every field of a word. The type check fails for a new one: raise `PLAY_VERSION`, too. */
type Fields<T> = Record<KeysOf<T>, true>

export const FIELDS = {
  LookOn: { plays: true } satisfies Fields<messages.LookOn>,
  GameWord: { version: true, game: true, plays: true } satisfies Fields<messages.GameWord>,
  SceneWord: { scene: true, atMs: true, map: true, needs: true, byDoor: true } satisfies Fields<messages.SceneWord>,
  GameMarks: { game: true, maps: true, sheets: true } satisfies Fields<GameMarks>,
  Ready: { scene: true, lacks: true } satisfies Fields<messages.Ready>,
  Lacks: { game: true, maps: true, sheets: true } satisfies Fields<Lacks>,
  Whole: {
    scene: true,
    atMs: true,
    record: true,
    playing: true,
    traces: true,
    cast: true,
    since: true,
    places: true,
    view: true,
    open: true,
  } satisfies Fields<messages.Whole>,
  Step: {
    scene: true,
    atMs: true,
    record: true,
    playing: true,
    traces: true,
    cast: true,
    places: true,
    view: true,
    said: true,
  } satisfies Fields<messages.Step>,
  Cast: { away: true, others: true, fired: true, elsewhere: true } satisfies Fields<messages.Cast>,
  OtherBody: { key: true, is: true } satisfies Fields<messages.OtherBody>,
  OtherBodyIs: {
    hero: true,
    number: true,
    level: true,
    name: true,
    friend: true,
    hasLeft: true,
    drop: true,
    thing: true,
  } satisfies Fields<messages.OtherBody['is']>,
  Places: {
    scene: true,
    number: true,
    atMs: true,
    jumps: true,
    playedMs: true,
    all: true,
  } satisfies Fields<messages.Places>,
  Place: {
    key: true,
    x: true,
    y: true,
    facing: true,
    walks: true,
    posed: true,
    onFoot: true,
    tileX: true,
    tileY: true,
    hearts: true,
    blinkMs: true,
    restMs: true,
    carries: true,
  } satisfies Fields<messages.Place>,
  View: {
    focus: true,
    isLocked: true,
    isPaused: true,
    isAsked: true,
    isTitle: true,
    turn: true,
    skip: true,
  } satisfies Fields<messages.View>,
  LedSkip: { number: true, isWorth: true } satisfies Fields<messages.LedSkip>,
  CameraWish: { tileX: true, tileY: true, easeMs: true } satisfies Fields<messages.CameraWish>,
  Hands: { scene: true, atMs: true, ways: true, action: true, attack: true } satisfies Fields<hands.Hands>,
  Way: { atMs: true, turn: true, strength: true } satisfies Fields<hands.Way>,
  Presses: { count: true, atMs: true } satisfies Fields<hands.Presses>,
  ReplyWord: { scene: true, number: true, optionId: true } satisfies Fields<messages.ReplyWord>,
  BagWord: { scene: true, row: true } satisfies Fields<messages.BagWord>,
  SkipWord: { scene: true, number: true } satisfies Fields<messages.SkipWord>,
  EditWord: { mapId: true, kind: true, payload: true, direction: true, edit: true } satisfies Fields<messages.EditWord>,
  WholeMap: {
    columns: true,
    rows: true,
    origin: true,
    layers: true,
    tiles: true,
    objectPlacements: true,
    zones: true,
    taken: true,
    history: true,
    rest: true,
  } satisfies Fields<MapCopy>,
  MapSheets: { spriteSets: true } satisfies Fields<MapSheets>,
  MapAir: { music: true, mood: true } satisfies Fields<MapAir>,
  ProjectWord: { edits: true, whole: true } satisfies Fields<ProjectWord>,
  SheetWord: { id: true, data: true, picture: true } satisfies Fields<SheetWord>,
}

/** What happened, as the others hear it, and every field it has here; `false` = `read` leaves that one out. */
const HEARD = {
  [EngineEvent.SHOW_TEXT_REQUESTED]: { text: true, speaker: true, hold: false, number: true, isOwn: false },
  [EngineEvent.DIALOGUE_CLOSED]: {},
  [EngineEvent.ASK_REQUESTED]: { prompt: true, options: true, cancelId: true, speaker: true, number: true },
  [EngineEvent.ASK_ANSWERED]: { optionId: true },
  [EngineEvent.GAME_OVER]: {},
  [EngineEvent.ENDING_REACHED]: { text: true },
  [EngineEvent.ITEM_PICKED_UP]: { itemId: true, qty: true, pickupSound: true, playerId: true },
  [EngineEvent.PLAY_SFX_REQUESTED]: { sound: true },
  [EngineEvent.SIGN_REQUESTED]: { who: true, sign: true, picture: true },
  [EngineEvent.ATTACK_SWUNG]: { playerId: true, sound: true },
  [EngineEvent.THING_THROWN]: { playerId: true, placementId: true, steps: true, aim: true, into: true },
  [EngineEvent.THING_HIT]: { playerId: true, placementId: true, target: true, hit: true },
  [EngineEvent.THING_BROKE]: { placementId: true },
  [EngineEvent.DAMAGE_DEALT]: { target: true, amount: true, source: true },
  [EngineEvent.INVENTORY_CHANGED]: { playerId: true, itemId: true, qty: true, total: true, handed: true },
  [EngineEvent.THINGS_CHANGED_HANDS]: {
    way: true,
    number: true,
    gold: true,
    items: true,
    to: true,
    name: true,
    isLess: true,
  },
  [EngineEvent.GOLD_CHANGED]: { playerId: true, amount: true, total: true, handed: true },
  [EngineEvent.EQUIPMENT_CHANGED]: { playerId: true, slot: true, itemId: true, auto: true },
  [EngineEvent.MUSIC_CHANGE_REQUESTED]: { music: true },
  [EngineEvent.MOOD_CHANGE_REQUESTED]: { mood: true },
} satisfies { [E in EngineEvent]?: Record<KeysOf<EngineEventMap[E]>, boolean> }

const kindsIn = (modules: readonly object[]): string =>
  modules
    .flatMap((module) => Object.values(module))
    .filter((value): value is string => typeof value === 'string' && value.startsWith('play/'))
    .map((kind) => kind.replace('play/', ''))
    .sort()
    .join(' ')

/** An app passes over what it does not know, and the two games come apart without a word. */
const ADVICE = 'raise PLAY_VERSION, then write the new words and the version here'

export default async () => {
  await describe('what the devices of a run can say to each other', async () => {
    await it(`is the same for everybody with one version: if this fails, ${ADVICE}`, async () => {
      const project = Object.entries(EDITS).map(([kind, fields]) => [
        kind.replace('__project/', ''),
        Object.keys(fields),
      ])
      expect({
        version: messages.PLAY_VERSION,
        kinds: kindsIn([messages, hands, filePieces]),
        commands: Object.keys(BUILT_IN_COMMANDS).sort().join(' '),
        project: Object.fromEntries(project.map(([kind, fields]) => [kind, (fields as string[]).join(' ')])),
      }).toStrictEqual(WORDS)
      const heard = Object.entries(EVENTS).filter(([, { crosses }]) => crosses)
      expect(heard.map(([type]) => type).sort()).toStrictEqual(Object.keys(HEARD).sort())
    })
  })
}
