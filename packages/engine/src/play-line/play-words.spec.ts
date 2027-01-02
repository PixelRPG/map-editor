import { describe, expect, it } from '@gjsify/unit'
import { BUILT_IN_COMMANDS } from '../commands/registry.ts'
import { mayChangeInRun } from './edit-in-run.ts'
import * as filePieces from './file-pieces.ts'
import type { GameMarks, Lacks } from './game-marks.ts'
import { EDITS, type ProjectWord, type SheetWord } from './game-words.ts'
import * as hands from './hands.ts'
import type { MapAir } from './map-air.ts'
import * as messages from './messages.ts'
import { EVENTS } from './what-crosses.ts'

/** What an app with this version understands of the run another device leads. */
const WORDS = {
  version: 19,
  kinds:
    'bag building cannot edit file-piece file-want game hands look-on part places project ready refused reply scene sent-away sheet skip step whole',
  /** Edits of a map. */
  commands: 'object.place object.remove tile.cells tile.erase tile.fill tile.paint',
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
    'sounds.set': 'sounds',
  },
  /** What happened, as the others hear it. */
  events:
    'ask-answered ask-requested attack-swung damage-dealt dialogue-closed ending-reached equipment-changed game-over gold-changed inventory-changed item-picked-up mood-change-requested music-change-requested play-sfx-requested show-text-requested sign-requested thing-broke thing-hit thing-thrown things-changed-hands',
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
  MapAir: { music: true, mood: true } satisfies Fields<MapAir>,
  ProjectWord: { edits: true, whole: true } satisfies Fields<ProjectWord>,
  SheetWord: { id: true, data: true, picture: true } satisfies Fields<SheetWord>,
}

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
      const commands = Object.entries(BUILT_IN_COMMANDS).filter(([, make]) => mayChangeInRun(make({})))
      const project = Object.entries(EDITS).map(([kind, fields]) => [
        kind.replace('__project/', ''),
        Object.keys(fields),
      ])
      expect({
        version: messages.PLAY_VERSION,
        kinds: kindsIn([messages, hands, filePieces]),
        commands: commands
          .map(([kind]) => kind)
          .sort()
          .join(' '),
        project: Object.fromEntries(project.map(([kind, fields]) => [kind, (fields as string[]).join(' ')])),
        events: Object.entries(EVENTS)
          .filter(([, { crosses }]) => crosses)
          .map(([type]) => type)
          .sort()
          .join(' '),
      }).toStrictEqual(WORDS)
    })
  })
}
