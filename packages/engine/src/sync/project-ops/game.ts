/** Project ops of the settings of the game itself, from its name to its title page. */

import { uiHudErrors } from '../../services/hud-choices.ts'
import { storedTitle } from '../../services/title-config.ts'
import { uiScreenErrors } from '../../services/ui-screen.ts'
import { resolveUiSkin, uiSkinErrors } from '../../services/ui-skin.ts'
import type { TitleConfig } from '../../types/GameStartupConfig.ts'
import { type CreditEntry, sanitizeCredits } from '../../types/data/CreditEntry.ts'
import {
  effectiveLanguages,
  isLocaleCode,
  languagesError,
  type ProjectLanguages,
} from '../../types/data/LocalizedText.ts'
import { sanitizeSounds, type SoundEntry } from '../../types/data/SoundEntry.ts'
import type { GameProjectData, ProjectUi, Properties, UiHud, UiScreen, UiSkin } from '../../types/index.ts'
import { editedLike, type OnOverruled, sameJsonValue } from '../../utils/json-edit.ts'
import { buildChunks, type ChunkBody } from './chunks.ts'
import { putList, type Upsert, upsert } from './edits.ts'
import {
  CREDITS_SET_KIND,
  GAME_SYSTEMS_SET_KIND,
  LANGUAGES_SET_KIND,
  PROJECT_META_UPDATE_KIND,
  SKIN_PICTURE_CHUNK_KIND,
  SOUNDS_SET_KIND,
  STARTUP_SET_KIND,
  TITLE_SET_KIND,
  UI_SET_KIND,
} from './kinds.ts'
import type { FileMarks } from './sheets.ts'

/** The name of a game and what else its Start and About pages say. */
export interface ProjectMeta {
  name: string
  properties: Properties
}

/**
 * Peer → peers: project metadata changed (name / author / version /
 * description / `defaultTileSize`, …). Like `entity.upsert` it carries the
 * WHOLE `name` + `properties` bag, and both as they were `before`: the
 * receiver takes over the fields that differ. `defaultTileSize` rides
 * `properties`, so this is NOT cosmetic-only.
 */
export interface ProjectMetaUpdateOp {
  kind: typeof PROJECT_META_UPDATE_KIND
  payload: ProjectMeta & { before?: ProjectMeta }
  peerId: string
  seq: number
}

/**
 * Peer → peers: the project's enabled game systems changed.
 *
 * Carries the WHOLE `gameSystems` record and the one `before`, like
 * `meta.update`: two people may flip two switches in the same moment.
 *
 * A peer that does not know this kind ignores it (the `__project/*`
 * forward-compat contract) and keeps editing as if the system were off —
 * which is exactly the dormant behaviour, so nothing diverges beyond
 * "that peer sees fewer rows".
 */
export interface GameSystemsSetOp {
  kind: typeof GAME_SYSTEMS_SET_KIND
  payload: Upsert<'gameSystems', NonNullable<GameProjectData['gameSystems']>>
  peerId: string
  seq: number
}

/**
 * Peer → peers: the project's credits changed. Carries the WHOLE list
 * and the one `before`; the entries are matched by id. The receiver sanitises it ({@link applyCreditsSet}) so a peer cannot
 * make the project unsaveable with an invalid entry or a non-http(s) URL.
 */
export interface CreditsSetOp {
  kind: typeof CREDITS_SET_KIND
  payload: Upsert<'credits', CreditEntry[]>
  peerId: string
  seq: number
}

/**
 * Peer → peers: the sound bank changed. Carries the WHOLE list and
 * the one `before`, like `credits.set`. The receiver sanitises it
 * ({@link applySoundsSet}) so a peer cannot make the project unsaveable
 * or point a sound's path outside the project directory.
 */
export interface SoundsSetOp {
  kind: typeof SOUNDS_SET_KIND
  payload: Upsert<'sounds', SoundEntry[]>
  marks?: FileMarks
  peerId: string
  seq: number
}

/**
 * A project's own window picture. It goes ahead of the `ui.set` that names
 * `path`, so the receiver has the file when it is asked to draw from it.
 */
export interface SkinPicturePayload {
  /** As in {@link ProjectOp}: who chose it, when the host passes it on. */
  by?: string
  path: string
  imageBase64: string
}

/** Peer → peers: one chunk of a JSON-serialised {@link SkinPicturePayload}, reassembled by `transferId`. */
export interface SkinPictureChunkOp {
  kind: typeof SKIN_PICTURE_CHUNK_KIND
  payload: ChunkBody
  peerId: string
  seq: number
}

/**
 * Peer → peers: the map the game starts on changed
 * (`startup.initialMapId`). Separate from {@link ProjectMetaUpdateOp}
 * because `startup` is its own block with a referential invariant —
 * `GameProjectFormat.validate` rejects a project whose
 * `startup.initialMapId` is not in `maps[]`, so this op is ignored for
 * a map the receiver does not have (rather than making the project
 * unsaveable on that peer).
 */
export interface StartupSetOp {
  kind: typeof STARTUP_SET_KIND
  payload: { initialMapId: string; before?: string }
  peerId: string
  seq: number
}

/**
 * Peer → peers: the title page changed (`startup.title`, `null` = as it is
 * without one). The picture comes as a file of its own, see {@link FileWantedOp}.
 */
export interface TitleSetOp {
  kind: typeof TITLE_SET_KIND
  payload: { title: TitleConfig | null; before?: TitleConfig | null }
  marks?: FileMarks
  peerId: string
  seq: number
}

/**
 * Peer → peers: the languages the game's own text is written in changed.
 * Carries the WHOLE {@link ProjectLanguages} and the block `before`, and the language of plain strings once the project
 * records one (an older version sends none). The receiver validates both
 * ({@link applyLanguagesSet}); a malformed payload is ignored.
 */
export interface LanguagesSetOp {
  kind: typeof LANGUAGES_SET_KIND
  payload: Upsert<'languages', ProjectLanguages> & { plainTextLanguage?: string }
  peerId: string
  seq: number
}

/**
 * One section of the project's `ui`, whole. `null` clears it back to the
 * defaults. `before` as in {@link Upsert}.
 */
export type UiSetPayload =
  | { section: 'skin'; value: UiSkin | null; before?: UiSkin | null }
  | { section: 'screen'; value: UiScreen | null; before?: UiScreen | null }
  | { section: 'hud'; value: UiHud | null; before?: UiHud | null }

/**
 * Peer → peers: one section of the project's `ui` changed, with
 * the section as it was `before`. The receiver validates it
 * ({@link applyUiSet}) and ignores a malformed value or a section it does
 * not know.
 */
export interface UiSetOp {
  kind: typeof UI_SET_KIND
  payload: UiSetPayload
  peerId: string
  seq: number
}

/** Build a project-meta-update envelope (whole name + properties bag). */
export function createProjectMetaUpdateOp(args: {
  peerId: string
  seq: number
  name: string
  properties: Properties
  before?: ProjectMeta
}): ProjectMetaUpdateOp {
  return {
    kind: PROJECT_META_UPDATE_KIND,
    payload: upsert({ name: args.name, properties: args.properties }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a game-systems envelope (the whole enabled-set record). */
export function createGameSystemsSetOp(args: {
  peerId: string
  seq: number
  gameSystems: NonNullable<GameProjectData['gameSystems']>
  before?: NonNullable<GameProjectData['gameSystems']>
}): GameSystemsSetOp {
  return {
    kind: GAME_SYSTEMS_SET_KIND,
    payload: upsert({ gameSystems: args.gameSystems }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a credits-set envelope (the whole list). */
export function createCreditsSetOp(args: {
  peerId: string
  seq: number
  credits: CreditEntry[]
  before?: CreditEntry[]
}): CreditsSetOp {
  return {
    kind: CREDITS_SET_KIND,
    payload: upsert({ credits: args.credits }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * Put a list of credits into the project IN PLACE. Idempotent. Without
 * `before` it replaces the whole list, with it only what differs between the
 * two is changed. Invalid entries (unknown role, non-http(s) url, duplicate
 * id) are dropped — see {@link sanitizeCredits}. Returns the stored list.
 */
export function applyCreditsSet(
  data: GameProjectData,
  credits: readonly unknown[],
  before?: unknown,
  tell?: OnOverruled,
): CreditEntry[] {
  data.credits = putList(data.credits, credits, before, sanitizeCredits, tell)
  return data.credits
}

/** Build a sounds-set envelope (the whole list). */
export function createSoundsSetOp(args: {
  peerId: string
  seq: number
  sounds: SoundEntry[]
  before?: SoundEntry[]
}): SoundsSetOp {
  return {
    kind: SOUNDS_SET_KIND,
    payload: upsert({ sounds: args.sounds }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * Put a list of sounds into the project IN PLACE, as {@link applyCreditsSet}
 * does. Invalid entries (unknown kind, escaping path, non-http(s) url,
 * duplicate id) are dropped — see {@link sanitizeSounds}. Returns the
 * stored list.
 */
export function applySoundsSet(
  data: GameProjectData,
  sounds: readonly unknown[],
  before?: unknown,
  tell?: OnOverruled,
): SoundEntry[] {
  data.sounds = putList(data.sounds, sounds, before, sanitizeSounds, tell)
  return data.sounds
}

/** Build a languages-set envelope (the whole block). */
export function createLanguagesSetOp(args: {
  peerId: string
  seq: number
  languages: ProjectLanguages
  plainTextLanguage?: string
  before?: ProjectLanguages
}): LanguagesSetOp {
  const { languages, plainTextLanguage, before } = args
  return {
    kind: LANGUAGES_SET_KIND,
    payload: {
      ...upsert({ languages: { default: languages.default, others: [...languages.others] } }, before),
      ...(plainTextLanguage === undefined ? {} : { plainTextLanguage }),
    },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * What {@link editedLike} is for objects, for the languages: which there are
 * counts code by code, and which is the first one is a choice of its own. The
 * first one is always in, also when somebody took it out in the same moment.
 */
function editedLanguages(
  now: ProjectLanguages,
  from: ProjectLanguages,
  to: ProjectLanguages,
  tell?: OnOverruled,
): ProjectLanguages {
  const all = (languages: ProjectLanguages) => [languages.default, ...languages.others]
  const [mine, before, after] = [all(now), all(from), all(to)]
  const first = editedLike({ default: now.default }, { default: from.default }, { default: to.default }, tell).default
  const kept = after.filter((code) => mine.includes(code) || !before.includes(code))
  const theirs = mine.filter((code) => !after.includes(code) && !before.includes(code))
  return { ...editedLike(now, from, to), default: first, others: [...kept, ...theirs].filter((code) => code !== first) }
}

/**
 * Put the project's `languages` in place. Idempotent. With `before`, only what
 * differs between the two is changed. A malformed
 * payload (bad locale code, duplicate, default listed in `others`) is
 * rejected: nothing changes and `false` is returned.
 *
 * THE place that records the language of plain strings: the first time the
 * default changes, it is the default there was. Without `plainTextLanguage`
 * (a local edit, an undo, an older version) a recorded one stays.
 */
export function applyLanguagesSet(
  data: GameProjectData,
  languages: unknown,
  plainTextLanguage?: unknown,
  before?: unknown,
  tell?: OnOverruled,
): boolean {
  if (languagesError(languages) !== null) return false
  if (plainTextLanguage !== undefined && !isLocaleCode(plainTextLanguage)) return false
  const now = effectiveLanguages(data.languages)
  const l =
    before === undefined || languagesError(before) !== null
      ? (languages as ProjectLanguages)
      : editedLanguages(now, before as ProjectLanguages, languages as ProjectLanguages, tell)
  const sent = plainTextLanguage as string | undefined
  const plain = sent ?? data.plainTextLanguage ?? (l.default === now.default ? undefined : now.default)
  if (plain !== undefined) data.plainTextLanguage = plain
  data.languages = { ...l, others: [...l.others] }
  return true
}

/** Build a ui-set envelope (one whole section, `null` to clear it). */
export function createUiSetOp(args: { peerId: string; seq: number } & UiSetPayload): UiSetOp {
  return {
    kind: UI_SET_KIND,
    payload: upsert<object, unknown>({ section: args.section, value: args.value }, args.before) as UiSetPayload,
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** What is wrong with a value, per section of `ui` this build knows. */
const UI_SECTION_ERRORS: Record<UiSetPayload['section'], (value: unknown) => string[]> = {
  skin: uiSkinErrors,
  screen: uiScreenErrors,
  hud: uiHudErrors,
}

function isUiSection(section: unknown): section is UiSetPayload['section'] {
  return typeof section === 'string' && Object.hasOwn(UI_SECTION_ERRORS, section)
}

/** What a section that says nothing stands for, so that an edit of one is about its own part only. */
function emptySection(section: UiSetPayload['section']): object {
  return section === 'skin' ? { base: resolveUiSkin(undefined).base } : {}
}

/** `value` put on top of the section there is; `value` itself where the two together are nothing the file takes. */
function editedSection(
  section: UiSetPayload['section'],
  now: unknown,
  from: unknown,
  value: object | null,
  tell?: OnOverruled,
): unknown {
  const empty = emptySection(section)
  const next = editedLike<unknown>(now ?? empty, from ?? empty, value ?? empty, tell)
  if (value === null && sameJsonValue(next, empty)) return null
  return UI_SECTION_ERRORS[section](next).length > 0 ? value : next
}

/**
 * Put one section of the project's `ui` in place, or clear it. Idempotent.
 * With `before`, only what differs between the two is changed.
 * An unknown section or a malformed value is rejected: nothing changes and
 * `false` is returned. The other sections stay as they are, and a `ui` left
 * without any is removed, so clearing brings back the file as it was.
 */
export function applyUiSet(data: GameProjectData, payload: unknown, tell?: OnOverruled): boolean {
  const { section, value, before } = (payload ?? {}) as { section?: unknown; value?: unknown; before?: unknown }
  if (!isUiSection(section)) return false
  if (value !== null && UI_SECTION_ERRORS[section](value).length > 0) return false
  const ui: ProjectUi = typeof data.ui === 'object' && !Array.isArray(data.ui) ? { ...data.ui } : {}
  const next = before === undefined ? value : editedSection(section, ui[section], before, value as object | null, tell)
  if (next === null) delete ui[section]
  else Object.assign(ui, { [section]: JSON.parse(JSON.stringify(next)) })
  if (Object.keys(ui).length > 0) data.ui = ui
  else delete data.ui
  return true
}

/** The name and the properties of a project, as {@link applyProjectMetaUpdate} takes them. */
export function projectMetaOf({ name, properties }: GameProjectData): ProjectMeta {
  return { name, properties: { ...properties } }
}

/**
 * Apply a project-meta update to project data IN PLACE. With `before`, only
 * the fields that differ between the two are changed; without, the `name` and
 * the WHOLE `properties` bag are replaced. Idempotent.
 */
export function applyProjectMetaUpdate(
  data: GameProjectData,
  payload: ProjectMetaUpdateOp['payload'],
  tell?: OnOverruled,
): void {
  const { before, ...sent } = payload
  const next = before ? editedLike(projectMetaOf(data), before, sent, tell) : sent
  // A game without a name cannot be saved.
  if (next.name.trim()) data.name = next.name
  data.properties = { ...next.properties }
}

/**
 * Put the project's `gameSystems` record in place. Idempotent.
 *
 * With `before`, only what differs between the two is changed; without, an
 * entry the sender does not have is an entry the project no longer has. Note
 * that this preserves `enabled: false`
 * entries — switching a system off is dormancy, not deletion, and the
 * record is what remembers it. An empty record leaves no key, as in a
 * project that never switched anything on.
 */
export function applyGameSystemsSet(
  data: GameProjectData,
  gameSystems: NonNullable<GameProjectData['gameSystems']>,
  before?: GameProjectData['gameSystems'],
  tell?: OnOverruled,
): void {
  const next = before ? editedLike(data.gameSystems ?? {}, before, gameSystems, tell) : gameSystems
  if (Object.keys(next).length > 0) data.gameSystems = { ...next }
  else delete data.gameSystems
}

/** Build a startup-set envelope (the map the game starts on). */
export function createStartupSetOp(args: {
  peerId: string
  seq: number
  initialMapId: string
  before?: string
}): StartupSetOp {
  const { initialMapId, before } = args
  return {
    kind: STARTUP_SET_KIND,
    payload: upsert({ initialMapId }, before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a title-set envelope. */
export function createTitleSetOp(args: {
  peerId: string
  seq: number
  title: TitleConfig | null
  before?: TitleConfig | null
}): TitleSetOp {
  const { title, before, peerId, seq } = args
  return { kind: TITLE_SET_KIND, payload: upsert({ title }, before), peerId, seq }
}

/**
 * Point `startup.initialMapId` at a map IN PLACE. Idempotent. Returns
 * false (and changes nothing) when the id is not among `data.maps` —
 * see {@link StartupSetOp} for why an unknown map is ignored rather
 * than trusted.
 */
export function applyStartupSet(data: GameProjectData, initialMapId: string): boolean {
  if (!data.startup) return false
  if (!(data.maps ?? []).some((m) => m.id === initialMapId)) return false
  data.startup.initialMapId = initialMapId
  return true
}

/** Set the title page IN PLACE. What is not usable counts as absent. */
export function applyTitleSet(data: GameProjectData, title: TitleConfig | null): boolean {
  if (!data.startup) return false
  const stored = storedTitle(title)
  if (stored) data.startup.title = stored
  else delete data.startup.title
  return true
}

/** Slice a {@link SkinPicturePayload} into ordered chunk-op bodies. See {@link buildChunks}. */
export function chunkSkinPicture(args: {
  transferId: string
  payload: SkinPicturePayload
}): Array<Omit<SkinPictureChunkOp, 'peerId' | 'seq'>> {
  return buildChunks(SKIN_PICTURE_CHUNK_KIND, args.transferId, JSON.stringify(args.payload))
}
