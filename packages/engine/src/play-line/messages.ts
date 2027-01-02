import type { CommandDirection } from '../commands/types.ts'
import type { DroppedThing } from '../components/dropped-thing.component.ts'
import type { FriendRecord, GameSaveRecord } from '../format/save-record.ts'
import { migrateSaveRecord } from '../format/save-record.ts'
import { MOST_TRACES, type Trace } from '../services/traces.ts'
import { type Facing, isFacing } from '../types/data/index.ts'
import type { PlaysElsewhere } from '../types/plays-elsewhere.ts'
import { MAX_SEATS } from '../utils/seats.ts'
import type { ThingsSince } from './body-keys.ts'
import { type GameMarks, gameMarksIn, type Lacks, lacksIn } from './game-marks.ts'
import { countIn, friendIn, listIn, maybe, nameIn, numberIn, type Raw, rawOf, spriteIn } from './read.ts'
import { type Said, saidIn } from './what-crosses.ts'

/*
 * What the device that leads a run and those that look on say to each other.
 * Everything but `Places` and `Hands` goes over the sure channel, in order. Whoever looks
 * on says that they do, and `Ready` for each scene; whoever plays along also what they
 * press (`hands.ts`), `ReplyWord`, `BagWord` and
 * `SkipWord`. Nothing else they send can change the run.
 * The model is in `docs/concepts/collaboration-and-multiplayer.md` § A run on several devices.
 */

/** Two apps with another number do not understand each other. It goes up with every new word (`play-words.spec.ts`). */
export const PLAY_VERSION = 19

/** The guest's first word. The leader keeps quiet before it, for the game may still have to be opened here. */
export const LOOK_ON_KIND = 'play/look-on'
export const GAME_KIND = 'play/game'
export const SCENE_KIND = 'play/scene'
export const WHOLE_KIND = 'play/whole'
export const STEP_KIND = 'play/step'
export const PLACES_KIND = 'play/places'
export const PART_KIND = 'play/part'
export const REFUSED_KIND = 'play/refused'
/** The leader has let them go, which is no end of the run. */
export const SENT_AWAY_KIND = 'play/sent-away'
export const READY_KIND = 'play/ready'
export const REPLY_KIND = 'play/reply'
export const BAG_KIND = 'play/bag'
export const SKIP_KIND = 'play/skip'
/**
 * The leader works on the game: this run is over, the line stays, and the next run
 * comes over it. Nothing is said about what is built. Said once more to whoever asks for anything meanwhile.
 */
export const BUILDING_KIND = 'play/building'
/** Somebody who was in cannot follow into the new run: the game does not open there. They wait for the one after it. */
export const CANNOT_KIND = 'play/cannot'

/**
 * The leader changed the ground of a map while the run goes on: the same edit for the
 * copy of that map on every device, whether it shows that map or not. Only the leader
 * says it, and nobody listens to one that a guest sends.
 */
export const EDIT_KIND = 'play/edit'
/** The same for the project (`ProjectWord`) and for a sheet with its picture (`SheetWord`). */
export const PROJECT_KIND = 'play/project'
export const SHEET_KIND = 'play/sheet'

/** What somebody says who comes. */
export interface LookOn {
  /** They would like a hero of their own. */
  readonly plays: boolean
}

/** The first word: which game is played, by its id. How it is now the {@link SceneWord} says. */
export interface GameWord {
  readonly version: number
  readonly game: string
  /** The player they are; `null` = they only look on, because they asked for no more or nobody else finds room. */
  readonly plays: string | null
}

/** `EditWord.kind` of a whole map as it is now (`MapCopy`), for whoever comes after it was changed. */
export const WHOLE_MAP = 'map.take-over'

/** One edit of a map, in the words two people build together with (`Operation`), or {@link WHOLE_MAP}, or its music and mood (`MAP_AIR`). */
export interface EditWord {
  readonly mapId: string
  /** `Command.kind`. */
  readonly kind: string
  readonly payload: unknown
  readonly direction: CommandDirection
  /** The name of an edit that lies on others, so that its undo finds it. */
  readonly edit?: string
}

/** Another scene begins: a door, a new game, a save. Only {@link Ready} brings its {@link Whole}. */
export interface SceneWord {
  /** Goes up with every scene. What belongs to another one than the newest counts for nothing. */
  readonly scene: number
  /** On the clock of the leader, in ms, like every `atMs`. */
  readonly atMs: number
  /** `null` = there is nothing to look at now. */
  readonly map: string | null
  /** What it takes: also the maps somebody who comes along lives on, and the sheets that were changed in the run. */
  readonly needs: GameMarks
  readonly byDoor: boolean
}

/** "I have what it takes", or with `lacks` "not before I get that": then the scene is said once more behind it. */
export interface Ready {
  readonly scene: number
  readonly lacks?: Lacks
}

/**
 * "I have read that text to the end", or with an `optionId` "that is my answer".
 * It does not say who says so: the leader knows whose line it is.
 */
export interface ReplyWord {
  readonly scene: number
  /** Of the text or question it is meant for. */
  readonly number: number
  readonly optionId?: string
}

/**
 * "I want to use that, put it on or take it off." Whose bag it is the leader knows. The row says
 * what is to be done as well, so one that is asked for twice finds nothing the second time.
 */
export interface BagWord {
  readonly scene: number
  /** `BagRow.id`. */
  readonly row: string
}

/** "I want to skip that." */
export interface SkipWord {
  readonly scene: number
  /** {@link LedSkip.number}. */
  readonly number: number
}

/** Something that is on the map and not in its file as it is. */
export interface OtherBody {
  readonly key: number
  readonly is: /** `number`: which of the players, from 1 on. It says what figure and which mark over the head they have. `level` is there where heroes have hearts, `name` where they play from another device than the leader's. */
    | { readonly hero: string; readonly number: number; readonly level?: number; readonly name?: string }
    /** `hasLeft`: they said goodbye and stand where they are until the next door. */
    | { readonly friend: FriendRecord; readonly hasLeft: boolean }
    | { readonly drop: DroppedThing }
    /** A thing of the map that was placed after the numbers of this scene were given (`BodyKeys`), by its id there. */
    | { readonly thing: string }
}

/**
 * Which bodies are there. A placed thing goes by its number among the things of the map
 * (`BodyKeys`), whatever else there is by one the leader gives it.
 */
export interface Cast {
  /** The things of the map that are not there. */
  readonly away: readonly number[]
  readonly others: readonly OtherBody[]
  /** Those whose trigger goes off no more. */
  readonly fired: readonly number[]
  /** Who plays on another map; absent = nobody does. */
  readonly elsewhere?: readonly PlaysElsewhere[]
}

/** Where one body is and how it looks. */
export interface Place {
  readonly key: number
  /** World pixels. */
  readonly x: number
  readonly y: number
  /** `null` = it has not looked anywhere yet and has the picture the author gave it. */
  readonly facing: Facing | null
  readonly walks: boolean
  /** It has walked and is back in a pose of its own. */
  readonly posed: boolean
  readonly onFoot: boolean
  /** The tile it holds: where it stands, or the one it is on its way to. */
  readonly tileX: number
  readonly tileY: number
  /** `null` for one that has none, and for an enemy nobody has hurt. */
  readonly hearts: { readonly hp: number; readonly maxHp: number } | null
  /** How much longer it blinks. */
  readonly blinkMs: number
  /** How much longer a hero sits out while others play on; 0 = they do not. */
  readonly restMs: number
  /** What a hero has over the head; `null` = nothing. The place of that thing is where it was lifted, until it stands again. */
  readonly carries: { readonly key: number; readonly isInReach: boolean; readonly canBeThrown: boolean } | null
}

/** Where everybody is who ever moved: the newest counts and the others are worth nothing any more. */
export interface Places {
  readonly scene: number
  /** Goes up with every one. */
  readonly number: number
  readonly atMs: number
  /** Goes up when somebody was put elsewhere: nobody glides from one count to the next. */
  readonly jumps: number
  /** Up to which moment of the run at the device that hears it its own hero has walked; `null` = it has none, or not yet. */
  readonly playedMs: number | null
  readonly all: readonly Place[]
}

/** What holds the picture. */
export interface View {
  readonly focus: CameraWish | null
  /** A scene is played, or somebody talks. */
  readonly isLocked: boolean
  readonly isPaused: boolean
  /** The pause is for a question: somebody else wants to play along. Absent = it is not. */
  readonly isAsked?: boolean
  readonly isTitle: boolean
  /** Whose turn it is to read on and answer; absent = anybody's, or nothing waits. */
  readonly turn?: string
  /** The scene that is played can be skipped. Whose it is to skip is the {@link turn}. */
  readonly skip?: LedSkip
}

export interface LedSkip {
  /** Which list that is. */
  readonly number: number
  /** Whether it saves time beyond the text that is open, which each reads at their own pace. */
  readonly isWorth: boolean
}

export interface CameraWish {
  readonly tileX: number | null
  readonly tileY: number | null
  readonly easeMs: number
}

/** A `Trace` of the map it is said of. */
export type FloorTrace = Omit<Trace, 'mapId'>

/** Everything about a scene as it is at one moment, for somebody who comes in. */
export interface Whole {
  readonly scene: number
  readonly atMs: number
  readonly record: GameSaveRecord
  /** How many play now, from 1 to {@link MAX_SEATS}: a condition may ask it, and no save has it. */
  readonly playing: number
  /** What lies on the floor of this map, the oldest first. No save has it either. */
  readonly traces: readonly FloorTrace[]
  readonly cast: Cast
  /** What was built on this map since the numbers of its things were given; absent = nothing. */
  readonly since?: ThingsSince
  readonly places: Places
  readonly view: View
  /** The text, the question or the end that is on the screen, as it was said. */
  readonly open: readonly Said[]
}

/** What one frame has changed. Absent = as before. In this order it is taken in, but who is gone goes last. */
export interface Step {
  readonly scene: number
  readonly atMs: number
  readonly record?: GameSaveRecord
  readonly playing?: number
  readonly traces?: readonly FloorTrace[]
  readonly cast?: Cast
  /** With a {@link cast}, so nobody comes without a place. */
  readonly places?: Places
  readonly view?: View
  readonly said?: readonly Said[]
}

// ─────────────────────────────────────────────── reading what came

/** Whoever says less than that only looks on. */
export function lookOnIn(value: unknown): LookOn {
  return { plays: rawOf(value)?.plays === true }
}

export function gameWordIn(value: unknown): GameWord | null {
  const raw = rawOf(value)
  const [version, game] = [countIn(raw?.version), nameIn(raw?.game)]
  return version === null || game === null ? null : { version, game, plays: nameIn(raw?.plays) }
}

const DIRECTIONS: readonly CommandDirection[] = ['apply', 'revert', 'redo']

/** Whether the command it names makes sense is for whoever builds it to say. */
export function editWordIn(value: unknown): EditWord | null {
  const raw = rawOf(value)
  const [mapId, kind] = [nameIn(raw?.mapId), nameIn(raw?.kind)]
  const direction = DIRECTIONS.find((one) => one === raw?.direction)
  const edit = raw && maybe(raw, 'edit', nameIn)
  if (!raw || mapId === null || kind === null || !direction || !edit || !rawOf(raw.payload)) return null
  return { mapId, kind, payload: raw.payload, direction, ...edit }
}

export function sceneWordIn(value: unknown): SceneWord | null {
  const raw = rawOf(value)
  const at = raw && momentIn(raw)
  const needs = gameMarksIn(raw?.needs)
  if (!raw || !at || !needs) return null
  const rest = { ...at, needs, byDoor: raw.byDoor === true }
  if (raw.map === null) return { ...rest, map: null }
  const map = nameIn(raw.map)
  return map === null ? null : { ...rest, map }
}

/** `needs`: what the scene takes that the leader has said last. */
export function readyIn(value: unknown, needs: GameMarks): Ready | null {
  const raw = rawOf(value)
  const scene = countIn(raw?.scene)
  if (!raw || scene === null) return null
  if (raw.lacks === undefined) return { scene }
  const lacks = lacksIn(raw.lacks, needs)
  return lacks && { scene, lacks }
}

export function replyIn(value: unknown): ReplyWord | null {
  const raw = rawOf(value)
  const [scene, number] = [countIn(raw?.scene), countIn(raw?.number)]
  const answer = raw && maybe(raw, 'optionId', nameIn)
  return scene === null || number === null || !answer ? null : { scene, number, ...answer }
}

export function bagWordIn(value: unknown): BagWord | null {
  const raw = rawOf(value)
  const [scene, row] = [countIn(raw?.scene), nameIn(raw?.row)]
  return scene === null || row === null ? null : { scene, row }
}

export function skipWordIn(value: unknown): SkipWord | null {
  const raw = rawOf(value)
  const [scene, number] = [countIn(raw?.scene), countIn(raw?.number)]
  return scene === null || number === null ? null : { scene, number }
}

export function wholeIn(value: unknown): Whole | null {
  const raw = rawOf(value)
  const at = raw && momentIn(raw)
  if (!raw || !at || !rawOf(raw.record)) return null
  const [cast, places, view] = [castIn(raw.cast), placesIn(raw.places), viewIn(raw.view)]
  const open = listIn(raw.open, saidIn, 4)
  const playing = playingIn(raw.playing)
  if (!cast || !places || !view || !open || playing === null) return null
  const traces = tracesIn(raw.traces)
  const since = maybe(raw, 'since', sinceIn)
  if (!since) return null
  return { ...at, record: migrateSaveRecord(raw.record), playing, traces, cast, ...since, places, view, open }
}

/** Without it every number of a thing would mean another one: no whole is better than a wrong one. */
function sinceIn(value: unknown): ThingsSince | null {
  const raw = rawOf(value)
  const [placed, removed] = [listIn(raw?.placed, nameIn), listIn(raw?.removed, nameIn)]
  return placed && removed ? { placed, removed } : null
}

export function stepIn(value: unknown): Step | null {
  const raw = rawOf(value)
  const at = raw && momentIn(raw)
  if (!raw || !at) return null
  const cast = raw.cast === undefined ? undefined : castIn(raw.cast)
  const places = raw.places === undefined ? undefined : placesIn(raw.places)
  const view = raw.view === undefined ? undefined : viewIn(raw.view)
  const playing = raw.playing === undefined ? undefined : playingIn(raw.playing)
  if (cast === null || places === null || view === null || playing === null) return null
  // One event nobody here can read is no reason to lose the others.
  const said = Array.isArray(raw.said)
    ? raw.said
        .slice(0, MOST_SAID)
        .map(saidIn)
        .filter((one) => one !== null)
    : []
  return {
    ...at,
    ...(rawOf(raw.record) && { record: migrateSaveRecord(raw.record) }),
    ...(playing !== undefined && { playing }),
    ...(raw.traces !== undefined && { traces: tracesIn(raw.traces) }),
    ...(cast && { cast }),
    ...(places && { places }),
    ...(view && { view }),
    ...(said.length > 0 && { said }),
  }
}

/** So many events in one frame no game has. */
const MOST_SAID = 1000

export function placesIn(value: unknown): Places | null {
  const raw = rawOf(value)
  const at = raw && momentIn(raw)
  const [number, jumps] = [countIn(raw?.number), countIn(raw?.jumps)]
  const all = listIn(raw?.all, placeIn)
  if (!at || number === null || jumps === null || !all) return null
  return { ...at, number, jumps, playedMs: numberIn(raw?.playedMs), all }
}

function momentIn(raw: Raw): { scene: number; atMs: number } | null {
  const [scene, atMs] = [countIn(raw.scene), numberIn(raw.atMs)]
  return scene === null || atMs === null ? null : { scene, atMs }
}

function playingIn(value: unknown): number | null {
  const playing = countIn(value)
  return playing !== null && playing >= 1 && playing <= MAX_SEATS ? playing : null
}

/** They are only something to see: a word nobody can read leaves the floor clean. */
function tracesIn(value: unknown): readonly FloorTrace[] {
  return listIn(value, traceIn, MOST_TRACES) ?? []
}

function traceIn(value: unknown): FloorTrace | null {
  const raw = rawOf(value)
  const [tileX, tileY, picture] = [countIn(raw?.tileX), countIn(raw?.tileY), spriteIn(raw?.picture)]
  const towards = raw?.towards
  return tileX === null || tileY === null || !picture || !isFacing(towards) ? null : { tileX, tileY, picture, towards }
}

function castIn(value: unknown): Cast | null {
  const raw = rawOf(value)
  const [away, others, fired] = [listIn(raw?.away, countIn), listIn(raw?.others, otherIn), listIn(raw?.fired, countIn)]
  if (!away || !others || !fired) return null
  // Whoever cannot be read plays where nobody here sees them: no reason to lose those who are here.
  const elsewhere = Array.isArray(raw?.elsewhere)
    ? raw.elsewhere.slice(0, MAX_SEATS).flatMap((one) => elsewhereIn(one) ?? [])
    : []
  return { away, others, fired, ...(elsewhere.length > 0 && { elsewhere }) }
}

function elsewhereIn(value: unknown): PlaysElsewhere | null {
  const raw = rawOf(value)
  const [playerId, mapId, number] = [nameIn(raw?.playerId), nameIn(raw?.mapId), playingIn(raw?.number)]
  const name = raw && maybe(raw, 'name', nameIn)
  const [hp, maxHp] = [countIn(rawOf(raw?.hearts)?.hp), countIn(rawOf(raw?.hearts)?.maxHp)]
  if (playerId === null || mapId === null || number === null || !name) return null
  return { playerId, number, mapId, ...name, ...(hp !== null && maxHp !== null && { hearts: { hp, maxHp } }) }
}

function otherIn(value: unknown): OtherBody | null {
  const raw = rawOf(value)
  const is = rawOf(raw?.is)
  const key = countIn(raw?.key)
  if (key === null || !is) return null
  const hero = nameIn(is.hero)
  if (hero !== null) {
    const number = countIn(is.number)
    const [level, name] = [maybe(is, 'level', countIn), maybe(is, 'name', nameIn)]
    return number !== null && number >= 1 && number <= MAX_SEATS && level && name
      ? { key, is: { hero, number, ...level, ...name } }
      : null
  }
  const friend = friendIn(is.friend)
  if (friend) return { key, is: { friend, hasLeft: is.hasLeft === true } }
  const thing = nameIn(is.thing)
  if (thing !== null) return { key, is: { thing } }
  const drop = rawOf(is.drop)
  const [id, itemId, tileX, tileY] = [
    nameIn(drop?.id),
    nameIn(drop?.itemId),
    countIn(drop?.tileX),
    countIn(drop?.tileY),
  ]
  if (id === null || itemId === null || tileX === null || tileY === null) return null
  return { key, is: { drop: { id, itemId, tileX, tileY, layerId: nameIn(drop?.layerId) ?? '' } } }
}

function viewIn(value: unknown): View | null {
  const raw = rawOf(value)
  if (!raw) return null
  const focus = raw.focus === null ? null : focusIn(raw.focus)
  if (focus === undefined) return null
  const [isLocked, isPaused, isTitle] = [raw.isLocked === true, raw.isPaused === true, raw.isTitle === true]
  const turn = nameIn(raw.turn)
  const skip = ledSkipIn(raw.skip)
  return {
    focus,
    isLocked,
    isPaused,
    isTitle,
    ...(raw.isAsked === true && { isAsked: true }),
    ...(turn !== null && { turn }),
    ...(skip && { skip }),
  }
}

function ledSkipIn(value: unknown): LedSkip | null {
  const raw = rawOf(value)
  const number = countIn(raw?.number)
  return number === null ? null : { number, isWorth: raw?.isWorth === true }
}

function focusIn(value: unknown): CameraWish | undefined {
  const raw = rawOf(value)
  const easeMs = countIn(raw?.easeMs)
  const [tileX, tileY] = [raw?.tileX, raw?.tileY].map((tile) => (tile === null ? null : numberIn(tile)))
  const isTile = (raw?.tileX === null) === (tileX === null) && (raw?.tileY === null) === (tileY === null)
  return raw && easeMs !== null && isTile ? { tileX, tileY, easeMs } : undefined
}

// ─────────────────────────────────────────────── a place in few letters

const FACINGS = ['down', 'up', 'left', 'right'] as const satisfies readonly Facing[]
const WALKS = 8
const POSED = 16
const ON_FOOT = 32
const PER_PIXEL = 10

/** `[key, x, y, look, tileX, tileY, hp, maxHp, blinkMs, restMs, carries]`, without the zeros at the end. It is sent twenty times a second. */
export type PackedPlace = readonly number[]

export function packPlace(place: Place): PackedPlace {
  const { key, x, y, facing, tileX, tileY, hearts, blinkMs, restMs, carries, ...is } = place
  const look =
    (facing === null ? 0 : 1 + FACINGS.indexOf(facing)) +
    (is.walks ? WALKS : 0) +
    (is.posed ? POSED : 0) +
    (is.onFoot ? ON_FOOT : 0)
  // One heart more than there are, so that none left is not the same as none known.
  const packed = [
    key,
    Math.round(x * PER_PIXEL),
    Math.round(y * PER_PIXEL),
    look,
    tileX,
    tileY,
    hearts ? hearts.hp + 1 : 0,
    hearts?.maxHp ?? 0,
    Math.ceil(blinkMs),
    Math.ceil(restMs),
    // Two numbers for each thing, from two on: without and with room to throw it. Below zero there is none to put it down.
    carries ? (carries.key * 2 + (carries.canBeThrown ? 3 : 2)) * (carries.isInReach ? 1 : -1) : 0,
  ]
  while (packed.length > 3 && packed[packed.length - 1] === 0) packed.pop()
  return packed
}

export function placeIn(value: unknown): Place | null {
  if (!Array.isArray(value) || value.length < 3 || value.length > 11) return null
  if (!value.every((one) => Number.isInteger(one) && numberIn(one) !== null)) return null
  const [key, x, y, look = 0, tileX = 0, tileY = 0, hp = 0, maxHp = 0, blinkMs = 0, restMs = 0, over = 0] =
    value as number[]
  const facing = look & 7
  if (key < 0 || look < 0 || facing > FACINGS.length || hp < 0 || maxHp < 0) {
    return null
  }
  return {
    key,
    x: x / PER_PIXEL,
    y: y / PER_PIXEL,
    facing: facing === 0 ? null : FACINGS[facing - 1],
    walks: (look & WALKS) !== 0,
    posed: (look & POSED) !== 0,
    onFoot: (look & ON_FOOT) !== 0,
    tileX,
    tileY,
    hearts: hp === 0 ? null : { hp: hp - 1, maxHp },
    blinkMs: Math.max(0, blinkMs),
    restMs: Math.max(0, restMs),
    carries: carriesIn(over),
  }
}

function carriesIn(over: number): Place['carries'] {
  const number = Math.abs(over)
  if (number < 2) return null
  return { key: Math.floor(number / 2) - 1, isInReach: over > 0, canBeThrown: number % 2 === 1 }
}

/** `places` as they are sent. */
export function packPlaces({ all, playedMs, ...rest }: Places): Record<string, unknown> {
  return { ...rest, ...(playedMs !== null && { playedMs }), all: all.map(packPlace) }
}
