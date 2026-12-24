/**
 * Project-operation message kinds — reliable-channel messages that
 * mutate PROJECT-LEVEL data (the `entityLibrary` — characters + objects,
 * the `playerActorId`, sprite-sets, project metadata, and per-map
 * editor data) rather than scene/map runtime state. The
 * `__project/` prefix is the discriminator that keeps them OUT of the
 * command registry (they aren't `Command`s — they don't operate on a
 * `Scene`) and out of the session-protocol snapshot path.
 *
 * Why a separate channel rather than a `Command`:
 *   - `Command.apply(scene)` only gets a `Scene`; project metadata
 *     (entity library, sprite-sets) lives on the `GameProjectResource`,
 *     not the scene. Commands can't reach it.
 *   - Cast / library editing happens where there is NO live engine/scene
 *     at all. So the command/op-log path isn't even attached.
 * These ops therefore ride the always-present `PeerSession` op channel
 * and are applied directly to each peer's `GameProjectData` by the
 * maker's CollabSession ↔ ProjectStore wiring — see
 * `docs/concepts/collaboration-and-multiplayer.md`.
 *
 * Coarse-grained UPSERT semantics (rather than one op per editable
 * field) keep the surface small + the apply idempotent: an entity edit
 * re-sends the whole affected {@link EntityDefinition}; the receiver
 * replaces-by-id. `player.set` carries the new `playerActorId`; a remove
 * op carries just the id.
 *
 * Naming mirrors `session-protocol.ts`: `__`-prefixed, kinds use `.`
 * after the prefix segment (`__project/entity.upsert`). Any future
 * `__project/*` kind an older peer doesn't recognise is ignored, same
 * forward-compat contract as session-protocol.
 */

import { type CreditEntry, sanitizeCredits } from '../types/data/CreditEntry.ts'
import { type FlagData, sanitizeFlags } from '../types/data/FlagData.ts'
import { type ItemDefinition, sanitizeItems } from '../types/data/items.ts'
import { effectiveLanguages, isLocaleCode, languagesError, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import { type MapMusic, mapMusicError } from '../types/data/MapData.ts'
import type { MapMood } from '../types/data/MapMood.ts'
import { type RoutineDefinition, sanitizeRoutines } from '../types/data/routines.ts'
import { type SoundEntry, sanitizeSounds } from '../types/data/SoundEntry.ts'
import { isEntityDefinition } from '../types/data/EntityDefinition.ts'
import { isStableId } from '../types/data/stable-id.ts'
import { sanitizeTasks, type TaskData } from '../types/data/TaskData.ts'
import { uiScreenErrors } from '../services/ui-screen.ts'
import { uiHudErrors } from '../services/hud-choices.ts'
import { uiSkinErrors } from '../services/ui-skin.ts'
import type {
  EntityDefinition,
  GameProjectData,
  MapData,
  MapEditorData,
  MapReference,
  ProjectUi,
  Properties,
  SpriteSetData,
  SpriteSetReference,
  UiScreen,
  UiHud,
  UiSkin,
} from '../types/index.ts'
import { editedLike } from '../utils/json-edit.ts'
import { isPlainFilename, MAP_FOLDER, staysInProject } from './project-paths.ts'
import {
  buildChunkEnvelopes,
  CHUNK_SIZE_BYTES,
  type ChunkEnvelope,
  ChunkReassembler as SharedChunkReassembler,
} from './chunking.ts'

export const PROJECT_OP_PREFIX = '__project/'
export const ENTITY_UPSERT_KIND = '__project/entity.upsert'
export const ENTITY_REMOVE_KIND = '__project/entity.remove'
export const PLAYER_SET_KIND = '__project/player.set'
export const PROJECT_META_UPDATE_KIND = '__project/meta.update'
export const GAME_SYSTEMS_SET_KIND = '__project/systems.set'
export const CREDITS_SET_KIND = '__project/credits.set'
export const SOUNDS_SET_KIND = '__project/sounds.set'
export const FLAG_UPSERT_KIND = '__project/flag.upsert'
export const FLAG_REMOVE_KIND = '__project/flag.remove'
export const ITEM_UPSERT_KIND = '__project/item.upsert'
export const ITEM_REMOVE_KIND = '__project/item.remove'
export const ROUTINE_UPSERT_KIND = '__project/routine.upsert'
export const ROUTINE_REMOVE_KIND = '__project/routine.remove'
export const TASK_UPSERT_KIND = '__project/task.upsert'
export const TASK_REMOVE_KIND = '__project/task.remove'
export const TASK_ORDER_KIND = '__project/task.order'
export const MAP_EDITOR_DATA_KIND = '__project/map.editor-data'
export const MAP_MUSIC_SET_KIND = '__project/map.music.set'
export const MAP_MOOD_SET_KIND = '__project/map.mood.set'
export const MAP_SPRITESETS_SET_KIND = '__project/map.spritesets.set'
export const SPRITESET_ADD_CHUNK_KIND = '__project/spriteset.add.chunk'
export const SPRITESET_UPDATE_CHUNK_KIND = '__project/spriteset.update.chunk'
export const SPRITESET_REMOVE_KIND = '__project/spriteset.remove'
export const MAP_CREATE_CHUNK_KIND = '__project/map.create.chunk'
export const MAP_RENAME_KIND = '__project/map.rename'
export const MAP_REMOVE_KIND = '__project/map.remove'
export const STARTUP_SET_KIND = '__project/startup.set'
export const LANGUAGES_SET_KIND = '__project/languages.set'
export const UI_SET_KIND = '__project/ui.set'
export const SKIN_PICTURE_CHUNK_KIND = '__project/ui.skin-picture.chunk'
export const FILE_WANTED_KIND = '__project/file.wanted'
export const FILE_PART_KIND = '__project/file.part'

/** How many bytes of a file go into one {@link FilePartOp}; as base64 they are as large as any other chunk. */
export const FILE_PART_BYTES = (CHUNK_SIZE_BYTES / 4) * 3

/**
 * How many parts answer one {@link FileWantedOp}. The channel is ordered, so
 * this is what an edit may have to wait for on a slow line.
 */
export const FILE_PARTS_PER_ANSWER = 16

/**
 * Per-chunk payload budget for a sprite-set transfer (chars of the
 * JSON-serialised {@link SpriteSetAddPayload}). 16 KiB matches the
 * snapshot-chunk size in `session-protocol.ts` — well under the WebRTC
 * SCTP `max-message-size` ceiling (RFC 8841 default 64 KiB), above
 * which `webrtcbin` silently drops the send.
 */
export const SPRITESET_CHUNK_SIZE = CHUNK_SIZE_BYTES

/**
 * A record as it is now and, for an edit, as it was `before`: a receiver takes
 * over what differs between the two and keeps what somebody else changed.
 * Without `before` the whole record is meant: a new one, or an edit by an
 * older app, which also reads only the whole record.
 */
type Upsert<K extends string, T> = { [key in K]: T } & { before?: T }

/** Peer → peers: an entity definition was created or edited; replace it by id. */
export interface EntityUpsertOp {
  kind: typeof ENTITY_UPSERT_KIND
  payload: Upsert<'entity', EntityDefinition>
  peerId: string
  /** Per-peer monotonic sequence. Same envelope shape as a normal Operation. */
  seq: number
}

/** Peer → peers: an entity definition was removed; drop it by id. */
export interface EntityRemoveOp {
  kind: typeof ENTITY_REMOVE_KIND
  payload: { entityId: string }
  peerId: string
  seq: number
}

/** Peer → peers: the project's player actor changed (`playerActorId`). */
export interface PlayerSetOp {
  kind: typeof PLAYER_SET_KIND
  payload: { playerActorId: string | null }
  peerId: string
  seq: number
}

/**
 * Peer → peers: project metadata changed (name / author / version /
 * description / `defaultTileSize`, …). Coarse like `entity.upsert`:
 * carries the WHOLE `name` + `properties` bag, the receiver replaces
 * both wholesale — one field edit re-sends everything, so applying
 * twice (or applying a stale duplicate) converges. `defaultTileSize`
 * rides `properties`, so this is NOT cosmetic-only.
 */
export interface ProjectMetaUpdateOp {
  kind: typeof PROJECT_META_UPDATE_KIND
  payload: { name: string; properties: Properties }
  peerId: string
  seq: number
}

/**
 * Peer → peers: the project's enabled game systems changed.
 *
 * Carries the WHOLE `gameSystems` record, wholesale — the same coarse,
 * idempotent discipline as `meta.update`: one switch flip re-sends
 * everything, so applying twice (or applying a stale duplicate)
 * converges. The record is small and the alternative (per-system deltas)
 * would need ordering guarantees the op channel does not give.
 *
 * A peer that does not know this kind ignores it (the `__project/*`
 * forward-compat contract) and keeps editing as if the system were off —
 * which is exactly the dormant behaviour, so nothing diverges beyond
 * "that peer sees fewer rows".
 */
export interface GameSystemsSetOp {
  kind: typeof GAME_SYSTEMS_SET_KIND
  payload: { gameSystems: NonNullable<GameProjectData['gameSystems']> }
  peerId: string
  seq: number
}

/**
 * Peer → peers: the project's credits changed. Carries the WHOLE list,
 * wholesale — the same coarse, idempotent discipline as `systems.set`.
 * The receiver sanitises it ({@link applyCreditsSet}) so a peer cannot
 * make the project unsaveable with an invalid entry or a non-http(s) URL.
 */
export interface CreditsSetOp {
  kind: typeof CREDITS_SET_KIND
  payload: { credits: CreditEntry[] }
  peerId: string
  seq: number
}

/**
 * Peer → peers: the sound bank changed. Carries the WHOLE list, wholesale
 * and idempotent like `credits.set`. The receiver sanitises it
 * ({@link applySoundsSet}) so a peer cannot make the project unsaveable
 * or point a sound's path outside the project directory.
 */
export interface SoundsSetOp {
  kind: typeof SOUNDS_SET_KIND
  payload: { sounds: SoundEntry[] }
  peerId: string
  seq: number
}

/**
 * Peer → peers: a map's editor-only data changed (today: the atlas
 * card position `atlasX`/`atlasY` — atlas drags happen in the atlas
 * view where there is NO live scene, so this can't be a `Command`).
 * Keyed by the map's stable `MapData.id`; the payload is a PARTIAL
 * {@link MapEditorData} merged shallowly onto the map's `editorData`,
 * so future editor-data keys (grid, camera, …) ride the same op
 * without a schema change. Idempotent: re-merging the same patch is
 * a no-op.
 */
export interface MapEditorDataOp {
  kind: typeof MAP_EDITOR_DATA_KIND
  payload: { mapId: string; editorData: MapEditorData }
  peerId: string
  seq: number
}

/**
 * Peer → peers: a map's music changed. `music` is the whole value or
 * `null` for "no music" — wholesale and idempotent. Map data, not
 * editor data: the running game reads it.
 */
export interface MapMusicSetOp {
  kind: typeof MAP_MUSIC_SET_KIND
  payload: { mapId: string; music: MapMusic | null }
  peerId: string
  seq: number
}

/** Peer → peers: a map's mood changed; `null` = the map is in full light. Otherwise like {@link MapMusicSetOp}. */
export interface MapMoodSetOp {
  kind: typeof MAP_MOOD_SET_KIND
  payload: { mapId: string; mood: MapMood | null }
  peerId: string
  seq: number
}

/**
 * Peer → peers: the sprite sets one map references changed (a starter
 * pack was put on the map). Carries the map's WHOLE reference list,
 * wholesale — the coarse, idempotent discipline of `systems.set`. The
 * receiver sanitises it ({@link applyMapSpriteSetsSet}); a set the peer
 * does not hold yet is still kept, because the chunked sprite-set add
 * may land after this op.
 */
export interface MapSpriteSetsSetOp {
  kind: typeof MAP_SPRITESETS_SET_KIND
  payload: { mapId: string; spriteSets: SpriteSetReference[] }
  peerId: string
  seq: number
}

/**
 * The data a sprite-set import carries to peers: the descriptor plus
 * the image bytes (base64). The receiver writes the image to
 * `data.image.path` (relative, sibling of the descriptor JSON) and
 * registers the set under `data.id` — keeping the id verbatim so a
 * character that references it resolves on the peer too.
 */
export interface SpriteSetAddPayload {
  data: SpriteSetData
  imageBase64: string
}

/**
 * Peer → peers: one chunk of a sprite-set-add transfer. The sender
 * JSON-serialises a {@link SpriteSetAddPayload}, slices it into
 * {@link SPRITESET_CHUNK_SIZE} pieces, and sends one op per slice;
 * the receiver reassembles by `transferId` (see
 * {@link SpriteSetAddReassembler}). Chunked because the image bytes
 * can exceed the SCTP single-send ceiling.
 */
export interface SpriteSetAddChunkOp {
  kind: typeof SPRITESET_ADD_CHUNK_KIND
  payload: {
    /** Stable id grouping the chunks of one transfer (`<peerId>:<n>`). */
    transferId: string
    chunkIndex: number
    totalChunks: number
    /** Slice of the JSON-serialised {@link SpriteSetAddPayload}. */
    data: string
  }
  peerId: string
  seq: number
}

/**
 * The data a sprite-set DESCRIPTOR update carries to peers: just the
 * {@link SpriteSetData} (NO image bytes — the image already exists on
 * every peer from the original add). Sent when a sprite set's metadata
 * changes without the image: a rename (`data.name`), an animation edit
 * (`data.characterAnimations`), or a tile-property change
 * (`data.sprites[].solid`/`surface`). The receiver overwrites only the
 * descriptor JSON + live data; the reference (`firstGid`) + the image
 * file stay untouched.
 */
export interface SpriteSetUpdatePayload {
  data: SpriteSetData
}

/**
 * A project's own window picture. It goes ahead of the `ui.set` that names
 * `path`, so the receiver has the file when it is asked to draw from it.
 */
export interface SkinPicturePayload {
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

/** "Send me this file, from byte `from` on." Asked by whoever has a game that names a file and not the file. */
export interface FileWantedOp {
  kind: typeof FILE_WANTED_KIND
  payload: { path: string; from: number }
  peerId: string
  seq: number
}

/** The next bytes of a file somebody wanted. No `base64`: the file cannot be had. */
export interface FilePartOp {
  kind: typeof FILE_PART_KIND
  payload: { path: string; from: number; size: number; base64?: string }
  peerId: string
  seq: number
}

/**
 * Peer → peers: one chunk of a sprite-set DESCRIPTOR update. Same
 * chunked transport as {@link SpriteSetAddChunkOp} (a fat tileset
 * descriptor can exceed the SCTP single-send ceiling) but carries a
 * {@link SpriteSetUpdatePayload} — no image bytes. The receiver
 * reassembles by `transferId` and applies the descriptor in place
 * against the set it already has (an update for a set the peer lacks is
 * ignored — adds come via {@link SpriteSetAddChunkOp}).
 */
export interface SpriteSetUpdateChunkOp {
  kind: typeof SPRITESET_UPDATE_CHUNK_KIND
  payload: {
    /** Stable id grouping the chunks of one transfer (`<peerId>:<n>`). */
    transferId: string
    chunkIndex: number
    totalChunks: number
    /** Slice of the JSON-serialised {@link SpriteSetUpdatePayload}. */
    data: string
  }
  peerId: string
  seq: number
}

/**
 * Peer → peers: a sprite-set (tileset) was deleted from the project;
 * drop its reference by id. The image + descriptor files are removed
 * on each peer by the maker's CollabSession ↔ controller wiring — this
 * op carries only the id (the inverse of the chunked
 * {@link SpriteSetAddChunkOp} add). Coarse + idempotent like the
 * character ops: applying twice leaves the same state.
 */
export interface SpriteSetRemoveOp {
  kind: typeof SPRITESET_REMOVE_KIND
  payload: { spriteSetId: string }
  peerId: string
  seq: number
}

/**
 * The data a map creation carries to peers: the project-level
 * {@link MapReference} (id + relative `path` + display name) AND the
 * whole {@link MapData} that belongs at that path, because the receiver
 * has no other way to obtain the file — maps live in their own files
 * next to `game-project.json`, and there is no file-transfer channel.
 *
 * Also the vocabulary for DUPLICATE: a duplicate is a create whose
 * `mapData` is a deep copy of another map under a fresh id/path.
 */
export interface MapCreatePayload {
  reference: MapReference
  mapData: MapData
}

/**
 * Peer → peers: one chunk of a map-create transfer. Chunked for the
 * same reason as a sprite-set add: a real map's `layers` easily exceed
 * the SCTP single-send ceiling (the sample `kokiri-forest.json` is
 * 2.6 MB against a {@link SPRITESET_CHUNK_SIZE} of 16 KiB), and an
 * oversized send is dropped silently by `webrtcbin`. The receiver
 * reassembles by `transferId` — see {@link MapCreateReassembler}.
 */
export interface MapCreateChunkOp {
  kind: typeof MAP_CREATE_CHUNK_KIND
  payload: {
    /** Stable id grouping the chunks of one transfer (`<peerId>:<n>`). */
    transferId: string
    chunkIndex: number
    totalChunks: number
    /** Slice of the JSON-serialised {@link MapCreatePayload}. */
    data: string
  }
  peerId: string
  seq: number
}

/**
 * Peer → peers: a map was renamed. Carries the whole new name, keyed by
 * the map's stable id — coarse + idempotent like the other `__project/*`
 * ops. The receiver renames BOTH the project-level {@link MapReference}
 * and the live {@link MapData} (the two names are denormalised copies);
 * the map's `path` is NOT derived from the name, so no file moves.
 */
export interface MapRenameOp {
  kind: typeof MAP_RENAME_KIND
  payload: { mapId: string; name: string }
  peerId: string
  seq: number
}

/**
 * Peer → peers: a map was deleted from the project; drop its reference
 * by id. The map file is removed on each peer by the maker's
 * CollabSession ↔ ProjectStore wiring — this op carries only the id,
 * the inverse of the chunked {@link MapCreateChunkOp}. Applying it
 * repoints `startup.initialMapId` when it pointed at the deleted map,
 * because a project whose start map is missing fails validation.
 */
export interface MapRemoveOp {
  kind: typeof MAP_REMOVE_KIND
  payload: { mapId: string }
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
  payload: { initialMapId: string }
  peerId: string
  seq: number
}

/**
 * Peer → peers: the languages the game's own text is written in changed.
 * Carries the WHOLE {@link ProjectLanguages}, wholesale and idempotent
 * like `systems.set`, and the language of plain strings once the project
 * records one (an older version sends none). The receiver validates both
 * ({@link applyLanguagesSet}); a malformed payload is ignored.
 */
export interface LanguagesSetOp {
  kind: typeof LANGUAGES_SET_KIND
  payload: { languages: ProjectLanguages; plainTextLanguage?: string }
  peerId: string
  seq: number
}

/** One section of the project's `ui`, whole. `null` clears it back to the defaults. */
export type UiSetPayload =
  | { section: 'skin'; value: UiSkin | null }
  | { section: 'screen'; value: UiScreen | null }
  | { section: 'hud'; value: UiHud | null }

/**
 * Peer → peers: one section of the project's `ui` changed. Wholesale and
 * idempotent like `languages.set`, but per section, so two people editing
 * different sections do not overwrite each other. The receiver validates it
 * ({@link applyUiSet}) and ignores a malformed value or a section it does
 * not know.
 */
export interface UiSetOp {
  kind: typeof UI_SET_KIND
  payload: UiSetPayload
  peerId: string
  seq: number
}

/**
 * Peer → peers: a flag was created or edited; replace it by id. The
 * receiver validates it ({@link applyFlagUpsert}) and ignores a malformed
 * one.
 */
export interface FlagUpsertOp {
  kind: typeof FLAG_UPSERT_KIND
  payload: Upsert<'flag', FlagData>
  peerId: string
  seq: number
}

/**
 * Peer → peers: a flag was removed. Carries just the id. The sender
 * refuses a flag that is still used; the receiver applies it as sent.
 */
export interface FlagRemoveOp {
  kind: typeof FLAG_REMOVE_KIND
  payload: { flagId: string }
  peerId: string
  seq: number
}

/**
 * Peer → peers: an item was created or edited; replace it by id. The
 * receiver validates it ({@link applyItemUpsert}) and ignores a malformed
 * one.
 */
export interface ItemUpsertOp {
  kind: typeof ITEM_UPSERT_KIND
  payload: Upsert<'item', ItemDefinition>
  peerId: string
  seq: number
}

/**
 * Peer → peers: an item was removed. Carries just the id. The sender
 * refuses an item that is still used; the receiver applies it as sent.
 */
export interface ItemRemoveOp {
  kind: typeof ITEM_REMOVE_KIND
  payload: { itemId: string }
  peerId: string
  seq: number
}

/**
 * Peer → peers: a routine was created or edited; replace it by id. The
 * receiver validates it ({@link applyRoutineUpsert}) and ignores a
 * malformed one.
 */
export interface RoutineUpsertOp {
  kind: typeof ROUTINE_UPSERT_KIND
  payload: Upsert<'routine', RoutineDefinition>
  peerId: string
  seq: number
}

/** Peer → peers: a routine was removed. Carries just the id. */
export interface RoutineRemoveOp {
  kind: typeof ROUTINE_REMOVE_KIND
  payload: { routineId: string }
  peerId: string
  seq: number
}

/**
 * Peer → peers: a task was created or edited; replace it by id. The
 * receiver validates it ({@link applyTaskUpsert}) and ignores a malformed
 * one.
 */
export interface TaskUpsertOp {
  kind: typeof TASK_UPSERT_KIND
  payload: Upsert<'task', TaskData>
  peerId: string
  seq: number
}

/** Peer → peers: a task was removed. Carries just the id. */
export interface TaskRemoveOp {
  kind: typeof TASK_REMOVE_KIND
  payload: { taskId: string }
  peerId: string
  seq: number
}

/** Peer → peers: the author moved a task. Carries the ids in their new order. */
export interface TaskOrderOp {
  kind: typeof TASK_ORDER_KIND
  payload: { taskIds: string[] }
  peerId: string
  seq: number
}

export type ProjectOp = (
  | TaskUpsertOp
  | TaskRemoveOp
  | TaskOrderOp
  | RoutineUpsertOp
  | RoutineRemoveOp
  | FlagUpsertOp
  | FlagRemoveOp
  | ItemUpsertOp
  | ItemRemoveOp
  | LanguagesSetOp
  | UiSetOp
  | SkinPictureChunkOp
  | FileWantedOp
  | FilePartOp
  | EntityUpsertOp
  | EntityRemoveOp
  | PlayerSetOp
  | ProjectMetaUpdateOp
  | GameSystemsSetOp
  | CreditsSetOp
  | SoundsSetOp
  | MapEditorDataOp
  | MapMusicSetOp
  | MapMoodSetOp
  | MapSpriteSetsSetOp
  | MapCreateChunkOp
  | MapRenameOp
  | MapRemoveOp
  | StartupSetOp
  | SpriteSetAddChunkOp
  | SpriteSetUpdateChunkOp
  | SpriteSetRemoveOp
) & {
  /**
   * How many project ops of the guest the host had taken in when it sent this
   * one, as `Operation.seen` for map edits. Only a host says it; an older one does not.
   */
  seen?: number
}

/**
 * Discriminator: is this raw op a project-level message that should be
 * routed AROUND both the command registry and the session-protocol
 * snapshot handler? Command/snapshot kinds return false.
 */
export function isProjectOp(rawOp: unknown): rawOp is ProjectOp {
  if (!rawOp || typeof rawOp !== 'object') return false
  const k = (rawOp as { kind?: unknown }).kind
  return typeof k === 'string' && k.startsWith(PROJECT_OP_PREFIX)
}

/** In bytes, with room for the rest of the op: WebRTC drops a message above 64 KiB without a word. */
const MAX_UPSERT_BYTES = 48 * 1024

/** The record with what it was before, unless both together would be too much for one message. */
function upsert<P extends object, T>(record: P, before: T | undefined): P & { before?: T } {
  if (before === undefined) return record
  const both = { ...record, before }
  return new TextEncoder().encode(JSON.stringify(both)).length > MAX_UPSERT_BYTES ? record : both
}

/**
 * Put `sent` into `list` in place of the record with its id, or at the end.
 * With `before`, only what differs between the two is changed, and a record
 * that is gone stays gone: somebody removed it meanwhile. When the two edits
 * together make something the file does not take, the sent record counts whole.
 * Answers what is stored now, or `null` when nothing was.
 */
function putRecord<T extends { id: string }>(
  list: T[],
  sent: unknown,
  before: unknown,
  valid: (value: unknown) => T | null,
): T | null {
  const whole = valid(sent)
  if (!whole) return null
  const at = list.findIndex(({ id }) => id === whole.id)
  if (typeof before !== 'object' || before === null) {
    if (at < 0) list.push(whole)
    else list[at] = whole
    return whole
  }
  if (at < 0) return null
  const stored = valid({ ...editedLike<object>(list[at], before, whole), id: whole.id }) ?? whole
  list[at] = stored
  return stored
}

/** Build an entity-upsert envelope. */
export function createEntityUpsertOp(args: {
  peerId: string
  seq: number
  entity: EntityDefinition
  before?: EntityDefinition
}): EntityUpsertOp {
  return {
    kind: ENTITY_UPSERT_KIND,
    payload: upsert({ entity: args.entity }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build an entity-remove envelope. */
export function createEntityRemoveOp(args: { peerId: string; seq: number; entityId: string }): EntityRemoveOp {
  return {
    kind: ENTITY_REMOVE_KIND,
    payload: { entityId: args.entityId },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a player-set envelope. */
export function createPlayerSetOp(args: { peerId: string; seq: number; playerActorId: string | null }): PlayerSetOp {
  return {
    kind: PLAYER_SET_KIND,
    payload: { playerActorId: args.playerActorId },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a project-meta-update envelope (whole name + properties bag). */
export function createProjectMetaUpdateOp(args: {
  peerId: string
  seq: number
  name: string
  properties: Properties
}): ProjectMetaUpdateOp {
  return {
    kind: PROJECT_META_UPDATE_KIND,
    payload: { name: args.name, properties: args.properties },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a game-systems envelope (the whole enabled-set record). */
export function createGameSystemsSetOp(args: {
  peerId: string
  seq: number
  gameSystems: NonNullable<GameProjectData['gameSystems']>
}): GameSystemsSetOp {
  return {
    kind: GAME_SYSTEMS_SET_KIND,
    payload: { gameSystems: args.gameSystems },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a credits-set envelope (the whole list). */
export function createCreditsSetOp(args: { peerId: string; seq: number; credits: CreditEntry[] }): CreditsSetOp {
  return {
    kind: CREDITS_SET_KIND,
    payload: { credits: args.credits },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * Replace the project's whole `credits` list IN PLACE. Idempotent.
 * Invalid entries (unknown role, non-http(s) url, duplicate id) are
 * dropped — see {@link sanitizeCredits}. Returns the stored list.
 */
export function applyCreditsSet(data: GameProjectData, credits: readonly unknown[]): CreditEntry[] {
  data.credits = sanitizeCredits(credits)
  return data.credits
}

/** Build a sounds-set envelope (the whole list). */
export function createSoundsSetOp(args: { peerId: string; seq: number; sounds: SoundEntry[] }): SoundsSetOp {
  return {
    kind: SOUNDS_SET_KIND,
    payload: { sounds: args.sounds },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * Replace the project's whole `sounds` list IN PLACE. Idempotent.
 * Invalid entries (unknown kind, escaping path, non-http(s) url,
 * duplicate id) are dropped — see {@link sanitizeSounds}. Returns the
 * stored list.
 */
export function applySoundsSet(data: GameProjectData, sounds: readonly unknown[]): SoundEntry[] {
  data.sounds = sanitizeSounds(sounds)
  return data.sounds
}

/** Build a flag-upsert envelope. */
export function createFlagUpsertOp(args: {
  peerId: string
  seq: number
  flag: FlagData
  before?: FlagData
}): FlagUpsertOp {
  return {
    kind: FLAG_UPSERT_KIND,
    payload: upsert({ flag: args.flag }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a flag-remove envelope. */
export function createFlagRemoveOp(args: { peerId: string; seq: number; flagId: string }): FlagRemoveOp {
  return { kind: FLAG_REMOVE_KIND, payload: { flagId: args.flagId }, peerId: args.peerId, seq: args.seq }
}

/**
 * Create or replace the flag with the same id IN PLACE. Idempotent. A
 * malformed flag (bad id, empty name, unknown kind, an `initial` that does
 * not fit the kind) is rejected: nothing changes and `null` is returned;
 * otherwise the stored copy.
 */
export function applyFlagUpsert(data: GameProjectData, flag: unknown, before?: unknown): FlagData | null {
  const flags = data.flags ?? []
  const stored = putRecord(flags, flag, before, (value) => sanitizeFlags([value])[0] ?? null)
  if (stored) data.flags = flags
  return stored
}

/**
 * Drop the flag with this id IN PLACE. Idempotent; `false` when there was
 * none. References are NOT checked here — the editing side refuses a used
 * flag (`findFlagUsages`) before it sends the op.
 */
export function applyFlagRemove(data: GameProjectData, flagId: string): boolean {
  const at = (data.flags ?? []).findIndex((f) => f.id === flagId)
  if (at < 0 || !data.flags) return false
  data.flags.splice(at, 1)
  return true
}

/** Build an item-upsert envelope. */
export function createItemUpsertOp(args: {
  peerId: string
  seq: number
  item: ItemDefinition
  before?: ItemDefinition
}): ItemUpsertOp {
  return {
    kind: ITEM_UPSERT_KIND,
    payload: upsert({ item: args.item }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build an item-remove envelope. */
export function createItemRemoveOp(args: { peerId: string; seq: number; itemId: string }): ItemRemoveOp {
  return { kind: ITEM_REMOVE_KIND, payload: { itemId: args.itemId }, peerId: args.peerId, seq: args.seq }
}

/**
 * Create or replace the item with the same id IN PLACE. Idempotent. A
 * malformed item (bad id, empty name, unknown kind, a negative price …)
 * is ignored and `null` returned, so a peer cannot make the project
 * unsaveable. Returns the stored (sanitised) item.
 */
export function applyItemUpsert(data: GameProjectData, item: unknown, before?: unknown): ItemDefinition | null {
  const items = data.items ?? []
  const stored = putRecord(items, item, before, (value) => sanitizeItems([value])[0] ?? null)
  if (stored) data.items = items
  return stored
}

/**
 * Drop the item with this id IN PLACE. Idempotent; `false` when there was
 * nothing to drop. The SENDER checks usages (`findItemUsages`) before it
 * sends the op.
 */
export function applyItemRemove(data: GameProjectData, itemId: string): boolean {
  const at = (data.items ?? []).findIndex((i) => i.id === itemId)
  if (at < 0 || !data.items) return false
  data.items.splice(at, 1)
  return true
}

/** Build a routine-upsert envelope. */
export function createRoutineUpsertOp(args: {
  peerId: string
  seq: number
  routine: RoutineDefinition
  before?: RoutineDefinition
}): RoutineUpsertOp {
  return {
    kind: ROUTINE_UPSERT_KIND,
    payload: upsert({ routine: args.routine }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a routine-remove envelope. */
export function createRoutineRemoveOp(args: { peerId: string; seq: number; routineId: string }): RoutineRemoveOp {
  return { kind: ROUTINE_REMOVE_KIND, payload: { routineId: args.routineId }, peerId: args.peerId, seq: args.seq }
}

/**
 * Create or replace the routine with the same id IN PLACE. Idempotent. A
 * malformed routine is ignored and `null` returned, so a peer cannot make
 * the project unsaveable. Returns the stored (sanitised) routine.
 */
export function applyRoutineUpsert(
  data: GameProjectData,
  routine: unknown,
  before?: unknown,
): RoutineDefinition | null {
  const routines = data.routines ?? []
  const stored = putRecord(routines, routine, before, (value) => sanitizeRoutines([value])[0] ?? null)
  if (stored) data.routines = routines
  return stored
}

/** Drop the routine with this id IN PLACE. Idempotent; `false` when there was nothing to drop. */
export function applyRoutineRemove(data: GameProjectData, routineId: string): boolean {
  const at = (data.routines ?? []).findIndex((r) => r.id === routineId)
  if (at < 0 || !data.routines) return false
  data.routines.splice(at, 1)
  return true
}

/** Build a task-upsert envelope. */
export function createTaskUpsertOp(args: {
  peerId: string
  seq: number
  task: TaskData
  before?: TaskData
}): TaskUpsertOp {
  return {
    kind: TASK_UPSERT_KIND,
    payload: upsert({ task: args.task }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a task-remove envelope. */
export function createTaskRemoveOp(args: { peerId: string; seq: number; taskId: string }): TaskRemoveOp {
  return { kind: TASK_REMOVE_KIND, payload: { taskId: args.taskId }, peerId: args.peerId, seq: args.seq }
}

/** Build a task-order envelope. */
export function createTaskOrderOp(args: { peerId: string; seq: number; taskIds: string[] }): TaskOrderOp {
  return { kind: TASK_ORDER_KIND, payload: { taskIds: args.taskIds }, peerId: args.peerId, seq: args.seq }
}

/**
 * Put the tasks in the order of `taskIds` IN PLACE. Ids nobody has are
 * skipped, and a task the list does not name (another person just made it)
 * stays behind the named ones. Anything that is no list of ids is ignored.
 * `false` when nothing moved.
 */
export function applyTaskOrder(data: GameProjectData, taskIds: unknown): boolean {
  const tasks = data.tasks
  if (!tasks || !Array.isArray(taskIds) || !taskIds.every(isStableId)) return false
  const rank = new Map(taskIds.map((id, at) => [id, at]))
  const next = [...tasks].sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size))
  if (next.every((task, at) => task === tasks[at])) return false
  tasks.splice(0, tasks.length, ...next)
  return true
}

/**
 * Create or replace the task with the same id IN PLACE. Idempotent. A
 * malformed task is ignored and `null` returned, so a peer cannot make the
 * project unsaveable. Returns the stored (sanitised) task.
 */
export function applyTaskUpsert(data: GameProjectData, task: unknown, before?: unknown): TaskData | null {
  const tasks = data.tasks ?? []
  const stored = putRecord(tasks, task, before, (value) => sanitizeTasks([value])[0] ?? null)
  if (stored) data.tasks = tasks
  return stored
}

/** Drop the task with this id IN PLACE. Idempotent; `false` when there was nothing to drop. */
export function applyTaskRemove(data: GameProjectData, taskId: string): boolean {
  const at = (data.tasks ?? []).findIndex((t) => t.id === taskId)
  if (at < 0 || !data.tasks) return false
  data.tasks.splice(at, 1)
  return true
}

/** Build a languages-set envelope (the whole block). */
export function createLanguagesSetOp(args: {
  peerId: string
  seq: number
  languages: ProjectLanguages
  plainTextLanguage?: string
}): LanguagesSetOp {
  const { languages, plainTextLanguage } = args
  return {
    kind: LANGUAGES_SET_KIND,
    payload: {
      languages: { default: languages.default, others: [...languages.others] },
      ...(plainTextLanguage === undefined ? {} : { plainTextLanguage }),
    },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * Replace the project's `languages` IN PLACE. Idempotent. A malformed
 * payload (bad locale code, duplicate, default listed in `others`) is
 * rejected: nothing changes and `false` is returned.
 *
 * THE place that records the language of plain strings: the first time the
 * default changes, it is the default there was. Without `plainTextLanguage`
 * (a local edit, an undo, an older version) a recorded one stays.
 */
export function applyLanguagesSet(data: GameProjectData, languages: unknown, plainTextLanguage?: unknown): boolean {
  if (languagesError(languages) !== null) return false
  if (plainTextLanguage !== undefined && !isLocaleCode(plainTextLanguage)) return false
  const l = languages as ProjectLanguages
  const sent = plainTextLanguage as string | undefined
  const before = effectiveLanguages(data.languages).default
  const plain = sent ?? data.plainTextLanguage ?? (l.default === before ? undefined : before)
  if (plain !== undefined) data.plainTextLanguage = plain
  data.languages = { default: l.default, others: [...l.others] }
  return true
}

/** Build a ui-set envelope (one whole section, `null` to clear it). */
export function createUiSetOp(args: { peerId: string; seq: number } & UiSetPayload): UiSetOp {
  return {
    kind: UI_SET_KIND,
    payload: { section: args.section, value: args.value } as UiSetPayload,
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

/**
 * Replace or clear one section of the project's `ui` IN PLACE. Idempotent.
 * An unknown section or a malformed value is rejected: nothing changes and
 * `false` is returned. The other sections stay as they are, and a `ui` left
 * without any is removed, so clearing brings back the file as it was.
 */
export function applyUiSet(data: GameProjectData, payload: unknown): boolean {
  const { section, value } = (payload ?? {}) as { section?: unknown; value?: unknown }
  if (!isUiSection(section)) return false
  if (value !== null && UI_SECTION_ERRORS[section](value).length > 0) return false
  const ui: ProjectUi = typeof data.ui === 'object' && !Array.isArray(data.ui) ? { ...data.ui } : {}
  if (value === null) delete ui[section]
  else Object.assign(ui, { [section]: JSON.parse(JSON.stringify(value)) })
  if (Object.keys(ui).length > 0) data.ui = ui
  else delete data.ui
  return true
}

/** Build a map-editor-data envelope (partial patch keyed by map id). */
export function createMapEditorDataOp(args: {
  peerId: string
  seq: number
  mapId: string
  editorData: MapEditorData
}): MapEditorDataOp {
  return {
    kind: MAP_EDITOR_DATA_KIND,
    payload: { mapId: args.mapId, editorData: args.editorData },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * Apply an entity upsert to project data IN PLACE: replace the
 * `entityLibrary` entry with the same id, or append a new one.
 * Idempotent — applying the same op twice yields the same state.
 */
export function applyEntityUpsert(
  data: GameProjectData,
  entity: EntityDefinition,
  before?: unknown,
): EntityDefinition | null {
  data.entityLibrary ??= []
  return putRecord(data.entityLibrary, entity, before, (value) => (isEntityDefinition(value) ? value : null))
}

/** Remove an entity definition from project data IN PLACE by id. Idempotent. */
export function applyEntityRemove(data: GameProjectData, entityId: string): void {
  if (!data.entityLibrary) return
  data.entityLibrary = data.entityLibrary.filter((e) => e.id !== entityId)
  // A removed entity can't remain the player.
  if (data.playerActorId === entityId) data.playerActorId = undefined
}

/** Set the project's player actor IN PLACE. Idempotent. */
export function applyPlayerSet(data: GameProjectData, playerActorId: string | null): void {
  data.playerActorId = playerActorId ?? undefined
}

/**
 * Apply a project-meta update to project data IN PLACE: replace the
 * `name` and the WHOLE `properties` bag (coarse, like entity.upsert
 * replaces the whole entity). Idempotent — applying the same payload
 * twice yields the same state.
 */
export function applyProjectMetaUpdate(data: GameProjectData, payload: ProjectMetaUpdateOp['payload']): void {
  // A game without a name cannot be saved.
  if (payload.name.trim()) data.name = payload.name
  data.properties = { ...payload.properties }
}

/**
 * Replace the project's whole `gameSystems` record IN PLACE. Idempotent.
 *
 * Wholesale on purpose: an entry the sender does not have is an entry the
 * project no longer has. Note that this preserves `enabled: false`
 * entries — switching a system off is dormancy, not deletion, and the
 * record is what remembers it. An empty record leaves no key, as in a
 * project that never switched anything on.
 */
export function applyGameSystemsSet(
  data: GameProjectData,
  gameSystems: NonNullable<GameProjectData['gameSystems']>,
): void {
  if (Object.keys(gameSystems).length > 0) data.gameSystems = { ...gameSystems }
  else delete data.gameSystems
}

/**
 * Apply a map-editor-data patch to the map with the matching stable id
 * IN PLACE: shallow-merge the payload's partial {@link MapEditorData}
 * onto the map's `editorData` (keys present in the patch win, absent
 * keys stay). Idempotent. Returns the patched map so the caller can
 * persist it (the engine layer is filesystem-agnostic), or `null` when
 * no map matches — an op for a map this peer lacks is ignored.
 */
export function applyMapEditorData(maps: Iterable<MapData>, payload: MapEditorDataOp['payload']): MapData | null {
  for (const map of maps) {
    if (map.id !== payload.mapId) continue
    map.editorData = { ...map.editorData, ...payload.editorData }
    return map
  }
  return null
}

/** Build a map-music envelope (`music: null` clears it). */
export function createMapMusicSetOp(args: {
  peerId: string
  seq: number
  mapId: string
  music: MapMusic | null
}): MapMusicSetOp {
  return {
    kind: MAP_MUSIC_SET_KIND,
    payload: { mapId: args.mapId, music: args.music },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * Apply a map-music change to the map with the matching id IN PLACE.
 * Idempotent. A malformed value is rejected (map unchanged, `null`),
 * as is an unknown map id; otherwise returns the patched map to persist.
 */
export function applyMapMusicSet(maps: Iterable<MapData>, payload: MapMusicSetOp['payload']): MapData | null {
  if (payload.music !== null && mapMusicError(payload.music) !== null) return null
  for (const map of maps) {
    if (map.id !== payload.mapId) continue
    if (payload.music === null) delete map.music
    else
      map.music =
        payload.music.volume === undefined
          ? { soundId: payload.music.soundId }
          : { soundId: payload.music.soundId, volume: payload.music.volume }
    return map
  }
  return null
}

/** Build a map-mood envelope (`mood: null` clears it). */
export function createMapMoodSetOp(args: {
  peerId: string
  seq: number
  mapId: string
  mood: MapMood | null
}): MapMoodSetOp {
  return {
    kind: MAP_MOOD_SET_KIND,
    payload: { mapId: args.mapId, mood: args.mood },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * Apply a map-mood change to the map with the matching id IN PLACE.
 * Idempotent. Returns the patched map to persist, or `null` for an unknown
 * map or a value that is no name at all. The name of a mood only a newer
 * build knows is kept, as it is in a file.
 */
export function applyMapMoodSet(maps: Iterable<MapData>, payload: MapMoodSetOp['payload']): MapData | null {
  const { mapId, mood } = payload
  if (mood !== null && !isStableId(mood)) return null
  for (const map of maps) {
    if (map.id !== mapId) continue
    if (mood === null) delete map.mood
    else map.mood = mood
    return map
  }
  return null
}

/** Build a map sprite-set-list envelope (whole list, keyed by map id). */
export function createMapSpriteSetsSetOp(args: {
  peerId: string
  seq: number
  mapId: string
  spriteSets: readonly SpriteSetReference[]
}): MapSpriteSetsSetOp {
  return {
    kind: MAP_SPRITESETS_SET_KIND,
    payload: { mapId: args.mapId, spriteSets: args.spriteSets.map((r) => ({ ...r })) },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * Replace the sprite-set list of the map with the matching id IN PLACE
 * with the sanitised payload list (entries with a non-string id or path,
 * a `path` that leaves the project, an id that is not a
 * single safe segment, or a non-finite `firstGid`, are dropped; duplicates by id keep the
 * first). Idempotent. Returns the map so the caller can persist it, or
 * `null` when no map matches.
 */
export function applyMapSpriteSetsSet(
  maps: Iterable<MapData>,
  payload: { mapId: string; spriteSets: readonly unknown[] },
): MapData | null {
  for (const map of maps) {
    if (map.id !== payload.mapId) continue
    const seen = new Set<string>()
    const refs: SpriteSetReference[] = []
    for (const raw of Array.isArray(payload.spriteSets) ? payload.spriteSets : []) {
      const r = raw as Partial<SpriteSetReference> | null
      if (!r || !isPlainFilename(r.id) || !staysInProject(MAP_FOLDER, r.path)) continue
      if (typeof r.firstGid !== 'number' || !Number.isFinite(r.firstGid) || seen.has(r.id)) continue
      seen.add(r.id)
      refs.push({ id: r.id, path: r.path, type: 'spriteset', firstGid: r.firstGid })
    }
    map.spriteSets = refs
    return map
  }
  return null
}

/** Build a map-rename envelope (whole new name, keyed by map id). */
export function createMapRenameOp(args: { peerId: string; seq: number; mapId: string; name: string }): MapRenameOp {
  return {
    kind: MAP_RENAME_KIND,
    payload: { mapId: args.mapId, name: args.name },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a map-remove envelope. */
export function createMapRemoveOp(args: { peerId: string; seq: number; mapId: string }): MapRemoveOp {
  return {
    kind: MAP_REMOVE_KIND,
    payload: { mapId: args.mapId },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a startup-set envelope (the map the game starts on). */
export function createStartupSetOp(args: { peerId: string; seq: number; initialMapId: string }): StartupSetOp {
  return {
    kind: STARTUP_SET_KIND,
    payload: { initialMapId: args.initialMapId },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * Add or replace a map reference in project data IN PLACE, keyed by id
 * (so re-applying a duplicate transfer is idempotent). The id and
 * `path` are kept verbatim so both peers end up with the same file
 * layout. The caller writes the `mapData` to that path (the engine
 * layer is filesystem-agnostic).
 *
 * Keeps the `startup.initialMapId ∈ maps[]` invariant: a project whose
 * start map does not resolve — the very first map of an empty project,
 * or one whose start map was deleted — starts on the new map.
 */
export function applyMapCreate(data: GameProjectData, reference: MapReference): void {
  data.maps ??= []
  const maps = data.maps
  const idx = maps.findIndex((m) => m.id === reference.id)
  if (idx >= 0) maps[idx] = reference
  else maps.push(reference)
  const startup = data.startup
  if (startup && !maps.some((m) => m.id === startup.initialMapId)) startup.initialMapId = reference.id
}

/**
 * Rename the map with the matching stable id IN PLACE — both the
 * project-level {@link MapReference} and, when the live map is loaded,
 * its {@link MapData.name}. Idempotent. Returns the renamed `MapData`
 * so the caller can persist the map file, or `null` when that map is
 * not loaded (the reference is still renamed — the project file is the
 * one that has to agree).
 */
export function applyMapRename(
  data: GameProjectData,
  maps: Iterable<MapData>,
  payload: MapRenameOp['payload'],
): MapData | null {
  for (const reference of data.maps ?? []) {
    if (reference.id === payload.mapId) reference.name = payload.name
  }
  for (const map of maps) {
    if (map.id !== payload.mapId) continue
    map.name = payload.name
    return map
  }
  return null
}

/**
 * Remove a map reference from project data IN PLACE by id. Idempotent —
 * returns `null` when the id isn't present. Does not touch the on-disk
 * map file; the caller deletes it (the engine layer is
 * filesystem-agnostic) using the returned reference's `path`.
 *
 * When the removed map was the start map, `startup.initialMapId` moves
 * to the first remaining map so the project still validates. Removing
 * the LAST map leaves a dangling `initialMapId` — callers must refuse
 * that case (the UI keeps Delete insensitive for a lone map).
 */
export function applyMapRemove(data: GameProjectData, mapId: string): MapReference | null {
  const maps = data.maps ?? []
  const removed = maps.find((m) => m.id === mapId)
  if (!removed) return null
  data.maps = maps.filter((m) => m.id !== mapId)
  const startup = data.startup
  if (startup && startup.initialMapId === mapId && data.maps[0]) startup.initialMapId = data.maps[0].id
  return removed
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

/** Build a sprite-set-remove envelope. */
export function createSpriteSetRemoveOp(args: { peerId: string; seq: number; spriteSetId: string }): SpriteSetRemoveOp {
  return {
    kind: SPRITESET_REMOVE_KIND,
    payload: { spriteSetId: args.spriteSetId },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * Remove a sprite-set reference from project data IN PLACE by id.
 * Idempotent — a no-op when the id isn't present. Does not touch the
 * on-disk image/descriptor files; the caller deletes those (the engine
 * layer is filesystem-agnostic).
 */
export function applySpriteSetRemove(data: GameProjectData, spriteSetId: string): void {
  if (!data.spriteSets) return
  data.spriteSets = data.spriteSets.filter((s) => s.id !== spriteSetId)
}

/** The shared body of every chunked project-op (add + update). */
type ChunkBody = ChunkEnvelope

/**
 * Slice a JSON string into ordered {@link ChunkBody} envelopes tagged
 * with `kind` (without the per-op `peerId`/`seq`, which the transport
 * stamps). Always emits at least one chunk so an empty/tiny payload
 * still round-trips. `transferId` groups the chunks for reassembly.
 */
function buildChunks<K extends string>(
  kind: K,
  transferId: string,
  json: string,
): Array<{ kind: K; payload: ChunkBody }> {
  return buildChunkEnvelopes(transferId, json, SPRITESET_CHUNK_SIZE).map((payload) => ({ kind, payload }))
}

/**
 * Slice a {@link SpriteSetAddPayload} into ordered chunk-op bodies.
 * See {@link buildChunks}.
 */
export function chunkSpriteSetAdd(args: {
  transferId: string
  payload: SpriteSetAddPayload
}): Array<Omit<SpriteSetAddChunkOp, 'peerId' | 'seq'>> {
  return buildChunks(SPRITESET_ADD_CHUNK_KIND, args.transferId, JSON.stringify(args.payload))
}

/**
 * Slice a {@link SpriteSetUpdatePayload} (descriptor-only — no image
 * bytes) into ordered chunk-op bodies. Mirrors {@link chunkSpriteSetAdd}
 * but tags the chunks {@link SPRITESET_UPDATE_CHUNK_KIND}.
 */
export function chunkSpriteSetUpdate(args: {
  transferId: string
  payload: SpriteSetUpdatePayload
}): Array<Omit<SpriteSetUpdateChunkOp, 'peerId' | 'seq'>> {
  return buildChunks(SPRITESET_UPDATE_CHUNK_KIND, args.transferId, JSON.stringify(args.payload))
}

export function createFileWantedOp(args: { peerId: string; seq: number; path: string; from: number }): FileWantedOp {
  const { peerId, seq, path, from } = args
  return { kind: FILE_WANTED_KIND, payload: { path, from }, peerId, seq }
}

export function createFilePartOp(args: { peerId: string; seq: number } & FilePartOp['payload']): FilePartOp {
  const { peerId, seq, ...payload } = args
  return { kind: FILE_PART_KIND, payload, peerId, seq }
}

/** Slice a {@link SkinPicturePayload} into ordered chunk-op bodies. See {@link buildChunks}. */
export function chunkSkinPicture(args: {
  transferId: string
  payload: SkinPicturePayload
}): Array<Omit<SkinPictureChunkOp, 'peerId' | 'seq'>> {
  return buildChunks(SKIN_PICTURE_CHUNK_KIND, args.transferId, JSON.stringify(args.payload))
}

/**
 * Slice a {@link MapCreatePayload} (reference + the whole map) into
 * ordered chunk-op bodies. See {@link buildChunks}.
 */
export function chunkMapCreate(args: {
  transferId: string
  payload: MapCreatePayload
}): Array<Omit<MapCreateChunkOp, 'peerId' | 'seq'>> {
  return buildChunks(MAP_CREATE_CHUNK_KIND, args.transferId, JSON.stringify(args.payload))
}

/**
 * Accumulates chunk ops by `transferId` until a transfer is complete,
 * then returns the parsed payload of type `T`. Thin adapter over the
 * shared validated {@link SharedChunkReassembler} (`chunking.ts`):
 * protocol violations (malformed envelope, mid-stream `totalChunks`
 * change, parse failure) are logged via `console.warn` and the
 * transfer is dropped — project-ops are best-effort upserts, so
 * "warn + wait for the next full re-send" beats failing the session.
 */
export class OpChunkReassembler<T> {
  private readonly inner = new SharedChunkReassembler<T>()

  /** Feed one chunk; returns the payload once the last chunk arrives, else null. */
  accept(op: { payload: ChunkBody }): T | null {
    const result = this.inner.accept(op.payload)
    if (result.status === 'done') return result.payload
    if (result.status === 'error') {
      console.warn(`[project-operations] dropped chunked transfer: ${result.reason}`)
    }
    return null
  }

  /** Drop any partially-received transfers (e.g. on session close). */
  clear(): void {
    this.inner.clear()
  }
}

/**
 * Reassembles {@link SpriteSetAddChunkOp}s into a {@link SpriteSetAddPayload}.
 * Thin alias over {@link OpChunkReassembler} kept for call-site clarity at
 * the sprite-set add path.
 */
export class SpriteSetAddReassembler extends OpChunkReassembler<SpriteSetAddPayload> {}

/**
 * Reassembles {@link MapCreateChunkOp}s into a {@link MapCreatePayload}.
 * Thin alias over {@link OpChunkReassembler} kept for call-site clarity
 * at the map-create path.
 */
export class MapCreateReassembler extends OpChunkReassembler<MapCreatePayload> {}

/**
 * Add or replace a sprite-set reference in project data IN PLACE,
 * keyed by id (so re-applying is idempotent). The id is kept verbatim
 * so characters that reference the set still resolve on the peer.
 */
export function applySpriteSetReference(data: GameProjectData, reference: SpriteSetReference): void {
  data.spriteSets ??= []
  const sets = data.spriteSets
  const idx = sets.findIndex((s) => s.id === reference.id)
  if (idx >= 0) sets[idx] = reference
  else sets.push(reference)
}

/**
 * Merge an inbound sprite-set DESCRIPTOR update into the locally-held
 * descriptor: take the peer's data wholesale (name, animations,
 * `sprites[].solid`/`tileProperties`, …) but pin the image to the local
 * one, also when there is none — an update never carries image bytes (the `<id>.png` on disk is
 * unchanged) and a peer must not be able to repoint our image file.
 * Pure + idempotent; the caller swaps the result into its live resource
 * and persists.
 */
export function applySpriteSetUpdate(local: SpriteSetData, payload: SpriteSetUpdatePayload): SpriteSetData {
  const { image: _theirs, ...data } = payload.data
  return local.image ? { ...data, image: local.image } : data
}
