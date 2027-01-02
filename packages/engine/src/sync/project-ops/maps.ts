/** Project ops of whole maps, and of what is said of a map that need not be open. */

import { type MapMusic, mapMusicError } from '../../types/data/MapData.ts'
import type { MapMood } from '../../types/data/MapMood.ts'
import { isStableId } from '../../types/data/stable-id.ts'
import type { GameProjectData, MapData, MapEditorData, MapReference, SpriteSetReference } from '../../types/index.ts'
import { isPlainFilename, MAP_FOLDER, staysInProject } from '../project-paths.ts'
import { buildChunks, OpChunkReassembler } from './chunks.ts'
import { upsert } from './edits.ts'
import {
  MAP_CREATE_CHUNK_KIND,
  MAP_EDITOR_DATA_KIND,
  MAP_MOOD_SET_KIND,
  MAP_MUSIC_SET_KIND,
  MAP_REMOVE_KIND,
  MAP_RENAME_KIND,
  MAP_SPRITESETS_SET_KIND,
} from './kinds.ts'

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
  payload: { mapId: string; music: MapMusic | null; before?: MapMusic | null }
  peerId: string
  seq: number
}

/** Peer → peers: a map's mood changed; `null` = the map is in full light. Otherwise like {@link MapMusicSetOp}. */
export interface MapMoodSetOp {
  kind: typeof MAP_MOOD_SET_KIND
  payload: { mapId: string; mood: MapMood | null; before?: MapMood | null }
  peerId: string
  seq: number
}

/**
 * Peer → peers: the sprite sets one map references changed (a sheet was put
 * on the map, or taken off it again). Carries the map's WHOLE reference list
 * and the one `before`, so that a sheet somebody else added meanwhile stays.
 * The receiver sanitises it ({@link safeSheetReferences}); a set the peer
 * does not hold yet is still kept, because the chunked sprite-set add
 * may land after this op.
 */
export interface MapSpriteSetsSetOp {
  kind: typeof MAP_SPRITESETS_SET_KIND
  payload: { mapId: string; spriteSets: SpriteSetReference[]; before?: SpriteSetReference[] }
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
  /** As in {@link ProjectOp}: who made it, when the host passes it on. */
  by?: string
  reference: MapReference
  mapData: MapData
  /** The maps that come after it in the list, for one that comes back to its place; without them it is the last. */
  followedBy?: readonly string[]
}

/**
 * Peer → peers: one chunk of a map-create transfer. Chunked for the
 * same reason as a sprite-set add: a real map's `layers` easily exceed
 * the SCTP single-send ceiling (one of 176 × 148 is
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

/** What a map is called, as {@link MapReference} keeps it. */
export type MapName = { name: string } & Pick<MapReference, 'names'>

/**
 * Peer → peers: a map was renamed. Carries the whole new name, keyed by
 * the map's stable id — coarse + idempotent like the other `__project/*`
 * ops. The receiver renames BOTH the project-level {@link MapReference}
 * and the live {@link MapData} (the two names are denormalised copies);
 * the map's `path` is NOT derived from the name, so no file moves.
 *
 * `names`, the name in other languages, is there when it has some or had some.
 * An older app reads `name` alone and does not learn of the others.
 */
export interface MapRenameOp {
  kind: typeof MAP_RENAME_KIND
  payload: { mapId: string; before?: string } & MapName & { beforeNames?: MapName['names'] }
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
  before?: MapMusic | null
}): MapMusicSetOp {
  return {
    kind: MAP_MUSIC_SET_KIND,
    payload: upsert({ mapId: args.mapId, music: args.music }, args.before),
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
  before?: MapMood | null
}): MapMoodSetOp {
  return {
    kind: MAP_MOOD_SET_KIND,
    payload: upsert({ mapId: args.mapId, mood: args.mood }, args.before),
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
  before?: readonly SpriteSetReference[]
}): MapSpriteSetsSetOp {
  const copy = (refs: readonly SpriteSetReference[]) => refs.map((r) => ({ ...r }))
  return {
    kind: MAP_SPRITESETS_SET_KIND,
    payload: upsert(
      { mapId: args.mapId, spriteSets: copy(args.spriteSets) },
      args.before === undefined ? undefined : copy(args.before),
    ),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/**
 * What a peer says a map's sheets are, without the entries that have a
 * non-string id or path, a `path` that leaves the project, an id that is not a
 * single safe segment, or a non-finite `firstGid`. Duplicates by id keep the first.
 */
export function safeSheetReferences(list: unknown): SpriteSetReference[] {
  const refs = new Map<string, SpriteSetReference>()
  for (const raw of Array.isArray(list) ? list : []) {
    const r = raw as Partial<SpriteSetReference> | null
    if (!r || !isPlainFilename(r.id) || !staysInProject(MAP_FOLDER, r.path)) continue
    if (typeof r.firstGid !== 'number' || !Number.isFinite(r.firstGid) || refs.has(r.id)) continue
    refs.set(r.id, { ...r, id: r.id, path: r.path, type: 'spriteset', firstGid: r.firstGid })
  }
  return [...refs.values()]
}

/**
 * Replace the sprite-set list of the map with the matching id IN PLACE
 * with the {@link safeSheetReferences} of the payload. Idempotent. Returns the
 * map so the caller can persist it, or `null` when no map matches.
 */
export function applyMapSpriteSetsSet(
  maps: Iterable<MapData>,
  payload: { mapId: string; spriteSets: readonly unknown[] },
): MapData | null {
  for (const map of maps) {
    if (map.id !== payload.mapId) continue
    map.spriteSets = safeSheetReferences(payload.spriteSets)
    return map
  }
  return null
}

/** Build a map-rename envelope (whole new name, keyed by map id). */
export function mapRenamePayload({
  mapId,
  to,
  before,
}: {
  mapId: string
  to: MapName
  before?: Partial<MapName>
}): MapRenameOp['payload'] {
  const [names, beforeNames] = [to.names ?? {}, before?.names ?? {}]
  const hasOthers = Object.keys({ ...names, ...beforeNames }).length > 0
  return { ...upsert({ mapId, name: to.name }, before?.name), ...(hasOthers && { names, beforeNames }) }
}

export function createMapRenameOp(args: {
  peerId: string
  seq: number
  mapId: string
  to: MapName
  before?: Partial<MapName>
}): MapRenameOp {
  const { peerId, seq, ...edit } = args
  return { kind: MAP_RENAME_KIND, payload: mapRenamePayload(edit), peerId, seq }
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
 *
 * A new one goes before the first of `followedBy` that is there. Names and not
 * an index: with a friend's list some maps may be new or gone.
 */
export function applyMapCreate(
  data: GameProjectData,
  reference: MapReference,
  followedBy: readonly string[] = [],
): void {
  data.maps ??= []
  const maps = data.maps
  const idx = maps.findIndex((m) => m.id === reference.id)
  const next = followedBy.map((id) => maps.findIndex((m) => m.id === id)).find((at) => at >= 0)
  if (idx >= 0) maps[idx] = reference
  else maps.splice(next ?? maps.length, 0, reference)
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
  payload: { mapId: string } & MapName,
): MapData | null {
  for (const reference of data.maps ?? []) {
    if (reference.id !== payload.mapId) continue
    reference.name = payload.name
    if (payload.names && Object.keys(payload.names).length > 0) reference.names = { ...payload.names }
    else delete reference.names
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
 * Reassembles {@link MapCreateChunkOp}s into a {@link MapCreatePayload}.
 * Thin alias over {@link OpChunkReassembler} kept for call-site clarity
 * at the map-create path.
 */
export class MapCreateReassembler extends OpChunkReassembler<MapCreatePayload> {}
