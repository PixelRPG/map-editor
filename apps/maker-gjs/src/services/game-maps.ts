import GLib from '@girs/glib-2.0'
import {
  type Command,
  applyMapCreate,
  applyMapEditorData,
  applyMapMoodSet,
  applyMapMusicSet,
  applyMapRemove,
  applyMapRename,
  applyStartupSet,
  assertMapPaths,
  createMapEditorDataOp,
  type Engine,
  type GameProjectData,
  type GameProjectResource,
  isLocalizedText,
  isPlainFilename,
  isSameValue,
  type LocalizedText,
  type MapCreatePayload,
  type MapData,
  type MapEditorDataOp,
  type MapMood,
  type MapMusic,
  type MapName,
  type MapReference,
  type Named,
  resolvePlacementDefinition,
  type TextLanguages,
  withNameText,
  withTypedName,
} from '@pixelrpg/engine'
import type { SampleScene } from '@pixelrpg/gjs'

import { type DeletedMap, type DeletedParts, type PartToKeep } from './deleted-parts.ts'
import type { DeletedSheets } from './deleted-sheets.ts'
import { doorsToNowhere, type NotMended, onFreeSpot, withoutWhatIsGone } from './map-comes-back.ts'
import { type MapStepPorts, stepOnOpenMap } from './own-map-edit.ts'
import { buildAtlasScenes, savedAtlasPlace } from './project-loader.ts'
import {
  broadcastMapCreate,
  broadcastMapMood,
  broadcastMapMusic,
  broadcastMapRemove,
  broadcastMapRename,
  broadcastStartupSet,
  type ProjectOpSender,
  type ProjectSyncSession,
} from './project-store-broadcast.ts'
import type { ProjectStoreEvents } from './project-store-events.ts'
import {
  draftMapData,
  duplicateMapData,
  duplicateMapName,
  freeAtlasSlot,
  type MapGround,
  type MapSize,
  mapReferenceFor,
  mapsLeadingTo,
  nextMapName,
  uniqueMapId,
} from './project-store-maps.ts'
import {
  deleteMapFile,
  type MapPaths,
  mapPaths,
  type ProjectStoreIo,
  writeMapData,
} from './project-store-persistence.ts'
import type { WholeMap } from './step-maps.ts'
import type { TypedEmitter } from './typed-emitter.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** What {@link GameMaps} needs of the open project. */
export interface GameMapsHost {
  io(): ProjectStoreIo
  resource(): GameProjectResource | null
  /** Every map of the game, with what was edited on it. */
  maps(): MapData[]
  /** The engine of the open map, which has a map object of its own. */
  liveEngine(): Pick<Engine, 'gameProjectResource'> | null
  session(): ProjectSyncSession | null
  /** The way out to the friends, `null` without a session. */
  out(): ProjectOpSender | null
  /** What a new id has to carry beside its name, `undefined` alone. */
  idMark(): string | undefined
  languages(): TextLanguages
  saveProject(): void
  readonly deleted: DeletedParts
  readonly deletedSheets: DeletedSheets
  /** What a step on a map needs; `null` without a project. */
  stepPorts(): MapStepPorts | null
}

/**
 * Which maps the game has, what each is called, where it starts, and the music
 * and the mood of each, with the file of every map. What a friend does to them
 * comes in here too; in which order two edits count is for the store.
 */
export class GameMaps {
  constructor(
    private readonly _host: GameMapsHost,
    private readonly _events: Pick<TypedEmitter<ProjectStoreEvents>, 'emit'>,
  ) {}

  private get _resource(): GameProjectResource | null {
    return this._host.resource()
  }

  private get _data(): GameProjectData | null {
    return this._resource?.data ?? null
  }

  private get _session(): ProjectSyncSession | null {
    return this._host.session()
  }

  /** The id of the map the game starts on, or `null` when none is set. */
  startMapId(): string | null {
    return this._data?.startup?.initialMapId ?? null
  }

  /** The names of the maps with a way to `mapId`: deleting it leaves them pointing nowhere. */
  mapsLeadingTo(mapId: string): string[] {
    return mapsLeadingTo(mapId, this._host.maps(), this._data?.entityLibrary ?? [])
  }

  /**
   * The next default name for a new map (`Map 3`) / for a duplicate of
   * `mapId` (`Copy of Forest`). The store is UI-free, so the caller
   * passes the translated template — see {@link nextMapName}.
   */
  suggestMapName(template?: string): string {
    return nextMapName(this._mapNames(), template)
  }

  /** @see suggestMapName */
  suggestDuplicateName(mapId: string, template?: string): string {
    const source = this._host.maps().find((m) => m.id === mapId)
    return duplicateMapName(source?.name ?? mapId, this._mapNames(), template)
  }

  /**
   * Create a blank map: write `maps/<id>.json` FIRST, then register the
   * reference, persist, broadcast and notify. Write-then-commit on
   * purpose — a map whose file cannot be saved is neither registered in
   * `game-project.json` nor broadcast to peers, so no peer ends up with
   * a reference to a file that does not exist here.
   *
   * Returns the new map's id, or `null` when nothing was created. The
   * host loads the file into the live resource on `maps-changed`
   * (`added`) — the store owns no engine loading.
   */
  createMap(name: string, size: MapSize, layerName?: string, ground?: MapGround): string | null {
    const trimmed = name.trim()
    if (!trimmed) return null
    return this._commitNewMap(trimmed, (id, slot) => draftMapData(id, trimmed, size, slot, layerName, ground))
  }

  /** Add a map that is ready to play, such as a room behind a door. `name` is given as it is, or with a number. */
  addMap(name: string, build: (id: string, name: string, slot: { x: number; y: number }) => MapData): string | null {
    const free = duplicateMapName(name, this._mapNames(), '%s')
    return this._commitNewMap(free, (id, slot) => build(id, free, slot))
  }

  /**
   * Duplicate a map under a fresh id + name, placed on the next free
   * atlas slot. Same write-then-commit contract as {@link createMap} —
   * on the wire a duplicate IS a create (`__project/map.create.chunk`
   * carrying the copied map data), so peers need no second vocabulary.
   */
  duplicateMap(mapId: string, name: string): string | null {
    const trimmed = name.trim()
    const source = this._host.maps().find((m) => m.id === mapId)
    if (!trimmed || !source) return null
    return this._commitNewMap(trimmed, (id, slot) => duplicateMapData(source, id, trimmed, slot))
  }

  /**
   * Rename a map: both the project-level reference and the live map
   * data (two denormalised copies of the same name), then persist the
   * map file + the project, broadcast and notify. The map's `path` is
   * NOT derived from the name, so no file moves. No-op on a blank
   * name, an unchanged name or an unknown id.
   */
  renameMap(mapId: string, name: string): boolean {
    const data = this._data
    const trimmed = name.trim()
    if (!data || !trimmed) return false
    if (!(data.maps ?? []).some((m) => m.id === mapId)) return false
    if (this._host.maps().find((m) => m.id === mapId)?.name === trimmed) return false
    const before = this.mapName(mapId)
    this._setMapName(mapId, withTypedName({ ...before }, before ?? null, trimmed, this._host.languages()))
    return true
  }

  /** The name of a map in all its languages, as the page of a language writes it. */
  setMapName(mapId: string, text: LocalizedText): boolean {
    const before = this.mapName(mapId)
    if (!before) return false
    this._setMapName(mapId, withNameText(before, text, this._host.languages()))
    return true
  }

  private _setMapName(mapId: string, { name = '', names }: Named): void {
    const before = this.mapName(mapId)
    const to = names ? { name, names } : { name }
    this.putMapName(mapId, to)
    broadcastMapRename(this._host.out(), mapId, to, before)
  }

  /**
   * Delete a map: drop the reference, delete `maps/<id>.json`, evict
   * the live resource, persist, broadcast and notify. Refuses to remove
   * the LAST map — a project with no maps has no resolvable
   * `startup.initialMapId` and would stop validating (the UI keeps
   * Delete insensitive for a lone map; this is the backstop). Doors
   * pointing at the map are left alone: the user was told where they
   * are before confirming, and with the way back they lead there again.
   * `null` when nothing was deleted. It can come back for a month, see
   * {@link bringMapBack}; `isUndo`: it was never more than a step that is undone now.
   * `wasLedTo`: whether something led to it, for a caller who took that away before.
   */
  removeMap(mapId: string, { isUndo = false, wasLedTo = this.mapsLeadingTo(mapId).length > 0 } = {}): UndoOffer | null {
    const data = this._data
    if (!data?.maps || data.maps.length <= 1) return null
    const removed = this.whole(mapId)
    const wasStart = this.startMapId() === mapId
    if (!this.applyMapRemoval(mapId, { wasLedTo })) return null
    if (isUndo) this._host.deleted.drop('map', mapId)
    broadcastMapRemove(this._host.out(), mapId)
    const startSince = this.startMapId()
    return {
      left: () => this._data === data && !data.maps.some(({ id }) => id === mapId),
      undo: () => {
        if (!removed || !this.putMap(removed)) return
        if (wasStart && this.startMapId() === startSince) this.setStartMap(mapId)
      },
    }
  }

  /**
   * The maps that were deleted here or by a friend, and are not back yet. Each
   * side keeps what it had, and whoever has a map in this list may bring it back:
   * it is an edit like any other, and the other one can delete it again.
   */
  mapsToBringBack(): DeletedMap[] {
    const there = new Set(this._data?.maps?.map(({ id }) => id))
    return this._data ? this._host.deleted.list('map').filter(({ reference }) => !there.has(reference.id)) : []
  }

  /** Bring a map of {@link mapsToBringBack} back, as far as it still fits; `null` when it is not there. */
  bringMapBack(mapId: string): NotMended | null {
    const data = this._data
    const kept = this.mapsToBringBack().find(({ reference }) => reference.id === mapId)
    if (!data || !kept) return null
    const { map, tiles, things } = withoutWhatIsGone(kept.mapData, data)
    const placed = onFreeSpot(map, this._host.maps())
    if (!this.putMap({ ...kept, data: placed })) return null
    return {
      tiles,
      things,
      doorsNowhere: doorsToNowhere(map, new Set(data.maps?.map(({ id }) => id)), (placement) =>
        resolvePlacementDefinition(placement, data.entityLibrary ?? []),
      ),
      isCutOff: kept.wasLedTo && this.mapsLeadingTo(mapId).length === 0,
    }
  }

  /**
   * Point `startup.initialMapId` at a map — "Start the game here".
   * Persists, broadcasts and notifies. Returns `false` (changing
   * nothing) for an unknown map or when it is already the start map.
   */
  setStartMap(mapId: string): boolean {
    const data = this._data
    const before = data?.startup?.initialMapId
    if (!data || before === mapId) return false
    if (!this.putStartMap(mapId)) return false
    broadcastStartupSet(this._host.out(), mapId, before)
    return true
  }

  /**
   * The ONE create path behind {@link createMap} and
   * {@link duplicateMap}: allocate an id + a place on the atlas, let
   * `build` shape the map, then write-then-commit — file first, and
   * only once that succeeded the reference, the persist, the broadcast
   * and the event. Returns the new id, or `null` when the file could
   * not be written (nothing registered, nothing broadcast).
   */
  private _commitNewMap(name: string, build: (id: string, slot: { x: number; y: number }) => MapData): string | null {
    const id = uniqueMapId(name, this.takenMapIds(), this._host.idMark())
    const map = this._placed(build(id, freeAtlasSlot(buildAtlasScenes(this._host.maps()))))
    const reference = withTypedName(mapReferenceFor(id, name, `./maps/${id}.json`), null, name, this._host.languages())
    return this.putMap({ reference, data: map }) ? id : null
  }

  /** The ids no new map may get: those of the maps there are and of deleted ones, which doors still name, and of their files. */
  takenMapIds(): Set<string> {
    const gone = this._host.deleted.list('map').map(({ reference }) => reference)
    return new Set(
      [...(this._data?.maps ?? []), ...gone].flatMap(({ id, path }) => [
        id,
        GLib.path_get_basename(path).replace(/\.json$/, ''),
      ]),
    )
  }

  /** A map and its place in the list, as they are now, with a stroke on it that is in no file yet. */
  whole(mapId: string): WholeMap | null {
    this._host.liveEngine()?.gameProjectResource?.getMapResource?.(mapId)?.syncShadowToMapData()
    const maps = this._data?.maps ?? []
    const index = maps.findIndex(({ id }) => id === mapId)
    const data = this._host.maps().find(({ id }) => id === mapId)
    return index < 0 || !data
      ? null
      : { reference: maps[index], data, followedBy: maps.slice(index + 1).map(({ id }) => id) }
  }

  /**
   * Adds a map that is ready, with an id that is none of {@link takenMapIds}, or one that comes back: before
   * the first map of its `followedBy` that is there, else at the end. `false` when its file could not be written.
   */
  putMap(map: WholeMap): boolean {
    const add = this.writeMaps([map])
    add?.()
    return add !== null
  }

  /**
   * Writes the files of maps that are ready, all of them or none, and answers what adds the maps to the game: nobody
   * hears of a map that has no file. `null` when one could not be written.
   */
  writeMaps(maps: readonly WholeMap[]): (() => void) | null {
    const [data, resource] = [this._data, this._resource]
    if (!data || !resource) return null
    const io = this._host.io()
    const ready: { reference: MapReference; mapData: MapData; followedBy?: readonly string[]; paths: MapPaths }[] = []
    for (const { reference, data: made, followedBy } of maps) {
      // A sheet can have been deleted since.
      const spriteSets = made.spriteSets && this._host.deletedSheets.withoutGone(reference.id, made.spriteSets)
      const mapData = { ...made, ...(spriteSets && { spriteSets }) }
      // The game does not know it yet, so its own entry says where the file is.
      const paths = isPlainFilename(reference.id) ? mapPaths(resource.path, reference.id, reference.path) : null
      if (!paths || !writeMapData(io, paths.project, paths.file, mapData)) {
        for (const one of ready) deleteMapFile(io, one.paths)
        this._events.emit('notice', { kind: 'map-save-failed' })
        return null
      }
      ready.push({ reference, mapData, followedBy, paths })
    }
    return () => {
      for (const { reference, mapData, followedBy } of ready) {
        applyMapCreate(data, reference, followedBy)
        this._host.saveProject()
        broadcastMapCreate(this._session, reference, mapData, followedBy)
        this._takeNewMap(mapData)
        this._host.deleted.drop('map', reference.id)
        this._events.emit('maps-changed', { added: reference.id })
      }
    }
  }

  /** A new map where somebody looks, if the World page knows where that is. */
  private _placed(map: MapData): MapData {
    const corner = this.placeForNewMap?.(buildAtlasScenes([map])[0])
    if (!corner) return map
    const { x, y } = savedAtlasPlace(map, corner)
    return { ...map, editorData: { ...map.editorData, atlasX: x, atlasY: y } }
  }

  /** Where the card of a new map goes on the World page; `null` when the page cannot tell. */
  placeForNewMap: ((map: SampleScene) => { x: number; y: number } | null) | null = null

  /**
   * Apply an inbound map CREATE (or duplicate) from a peer: write the
   * map file into this project's `maps/`, register the reference —
   * keeping the sender's id so every door that targets it still
   * resolves — persist, and notify so the host loads it live.
   * Idempotent: re-applying overwrites the same file and replaces the
   * reference by id. Does NOT re-broadcast.
   * A host that had to move it answers with the map as it lies now, for the
   * others to get (see `FileSink`): they do not know the map yet, so the edit
   * that tells its maker the new place says nothing to them.
   */
  applyRemoteMapCreate(payload: MapCreatePayload): boolean | Pick<MapCreatePayload, 'mapData'> {
    const data = this._data
    if (!data) return false
    const id = payload.reference.id
    // SECURITY: `id` is peer-supplied and feeds a filesystem path. The
    // path is DERIVED from the vetted id rather than taken from the
    // peer's `reference.path`, so the only peer string that reaches the
    // FS is one that cannot escape `maps/`.
    const paths = this._mapPaths(id)
    if (!paths) {
      console.warn('[ProjectStore] Rejected peer map with unsafe id:', id)
      return false
    }
    const mapData = { ...payload.mapData, id }
    const others = this._host.maps().filter((map) => map.id !== id)
    try {
      assertMapPaths(mapData)
      // The copy of a map can come behind the end of a sheet it still names.
      if (mapData.spriteSets) mapData.spriteSets = this._host.deletedSheets.withoutGone(id, mapData.spriteSets)
    } catch (error) {
      console.warn('[ProjectStore] Rejected peer map:', error)
      return false
    }
    // Two who make a map in the same moment take the same free place; the host knows both maps.
    const placed = this._session?.isGuest === false ? onFreeSpot(mapData, others) : mapData
    if (!writeMapData(this._host.io(), paths.project, paths.file, placed)) {
      console.warn('[ProjectStore] Failed to write peer map:', paths.file)
      return false
    }
    const followedBy = Array.isArray(payload.followedBy) ? payload.followedBy : []
    applyMapCreate(data, { ...payload.reference, id, path: paths.referencePath }, followedBy)
    this._host.saveProject()
    this._takeNewMap(placed)
    if (placed !== mapData) this._tellPlace(placed)
    const isBack = this._host.deleted.list('map').some(({ reference }) => reference.id === id)
    this._host.deleted.drop('map', id)
    this._events.emit('maps-changed', { added: id, byPeer: true, isBack })
    return placed === mapData || { mapData: placed }
  }

  private _tellPlace({ id: mapId, editorData }: MapData): void {
    const { atlasX, atlasY } = editorData ?? {}
    this._host.out()?.sendProjectOp((ctx) => createMapEditorDataOp({ ...ctx, mapId, editorData: { atlasX, atlasY } }))
  }

  private _takeNewMap(mapData: MapData): void {
    try {
      this._resource?.addMap(mapData)
    } catch (error) {
      console.warn('[ProjectStore] The new map was written but cannot be used:', mapData.id, error)
    }
  }

  /**
   * Drop a map everywhere it is held — reference, live resource entry,
   * its file — then persist and notify. Shared by the local
   * {@link removeMap} and the inbound `__project/map.remove`, so both
   * paths leave exactly the same state behind. Returns whether anything
   * was removed; does NOT broadcast (the local caller does).
   */
  applyMapRemoval(
    mapId: string,
    { wasLedTo, byPeer = false, passOn = () => {} }: { wasLedTo: boolean; byPeer?: boolean; passOn?: () => void },
  ): boolean {
    const data = this._data
    // The reference that names the file goes with the map.
    const paths = this._mapPaths(mapId)
    const wasStart = this.startMapId() === mapId
    const kept = this._asDeleted(mapId, wasLedTo)
    if (!data || !applyMapRemove(data, mapId)) return false
    if (kept) this._host.deleted.keep(kept)
    if (paths) deleteMapFile(this._host.io(), paths)
    this._resource?.maps.delete(mapId)
    // The engine too: when the map comes back it would show the old one, and what is painted there is never saved.
    this._host.liveEngine()?.gameProjectResource?.maps.delete(mapId)
    this._host.saveProject()
    // Before we say where the game starts now.
    passOn()
    this._events.emit('maps-changed', { removed: mapId, byPeer })
    if (wasStart) this.tellStart()
    return true
  }

  private _asDeleted(mapId: string, wasLedTo: boolean): PartToKeep | null {
    // A friend can delete the map that is open here.
    const map = this.whole(mapId)
    return (
      map && { kind: 'map', reference: map.reference, mapData: map.data, followedBy: map.followedBy ?? [], wasLedTo }
    )
  }

  /**
   * When the start map goes, the game starts on the first one there is, and
   * that need not be the same map on both sides. The host says which it is.
   */
  tellStart(): void {
    const start = this.startMapId()
    if (start && this._session && !this._session.isGuest) broadcastStartupSet(this._host.out(), start)
  }

  mapName(mapId: string): Named | undefined {
    const reference = this._data?.maps?.find(({ id }) => id === mapId)
    // The project file may leave the name to the map.
    const name = reference && (reference.name ?? this._host.maps().find(({ id }) => id === mapId)?.name)
    return reference && { name, ...(reference.names && { names: reference.names }) }
  }

  /** The reference and the map itself both carry the name. */
  putMapName(mapId: string, { name, names }: MapName): boolean {
    const data = this._data
    if (typeof name !== 'string' || (names !== undefined && (!isLocalizedText(names) || typeof names === 'string')))
      return false
    if (!data?.maps?.some(({ id }) => id === mapId)) return false
    // The file of the map holds the one string alone.
    const isInMapFile = this._host.maps().some((map) => map.id === mapId && map.name !== name)
    const renamed = applyMapRename(data, this._host.maps(), { mapId, name, names })
    if (renamed && isInMapFile) this.persistMap(renamed)
    this._host.saveProject()
    this._events.emit('maps-changed', { renamed: mapId })
    return true
  }

  putMapMusic(mapId: string, music: MapMusic | null): boolean {
    const patched = applyMapMusicSet(this._host.maps(), { mapId, music })
    if (!patched) return false
    this.persistMap(patched)
    this._events.emit('map-music-changed', { mapId })
    return true
  }

  putMapMood(mapId: string, mood: MapMood | null): boolean {
    const patched = applyMapMoodSet(this._host.maps(), { mapId, mood })
    if (!patched) return false
    this.persistMap(patched)
    this._events.emit('map-mood-changed', { mapId })
    return true
  }

  putStartMap(mapId: string): boolean {
    if (!this._data || !applyStartupSet(this._data, mapId)) return false
    this._host.saveProject()
    this._events.emit('maps-changed', { startupChanged: true })
    return true
  }

  /**
   * Shallow-merge the patch onto the matching map's `editorData`.
   * Map-file persistence + atlas refresh belong to the host (the owner
   * of map IO) — hand it the patched map's id.
   */
  applyRemoteMapEditorData(payload: MapEditorDataOp['payload']): void {
    const maps = this._resource?.maps
    if (!maps) return
    const mapDatas = [...maps.values()].flatMap((m) => (m.mapData ? [m.mapData] : []))
    if (applyMapEditorData(mapDatas, payload)) {
      this._events.emit('map-editor-data-changed', { mapId: payload.mapId })
    }
  }

  /**
   * Set (or clear, with `null`) the music a map plays: patch the live map
   * data, persist the map file, broadcast and notify. Returns false for an
   * unknown map, a malformed value or no change.
   */
  setMapMusic(mapId: string, music: MapMusic | null): boolean {
    const before = this.mapMusic(mapId)
    if (isSameValue(before, music) || !this.putMapMusic(mapId, music)) return false
    broadcastMapMusic(this._host.out(), mapId, music, before)
    return true
  }

  /** The music a map plays now, or `null`. */
  mapMusic(mapId: string): MapMusic | null {
    return this._host.maps().find((m) => m.id === mapId)?.music ?? null
  }

  /**
   * Set the mood of a map, or put it back into full light with `null`: patch
   * the live map data, persist the map file, broadcast and notify. Returns
   * false for an unknown map or no change.
   */
  setMapMood(mapId: string, mood: MapMood | null): boolean {
    const before = this.mapMood(mapId)
    if (before === mood || !this.putMapMood(mapId, mood)) return false
    broadcastMapMood(this._host.out(), mapId, mood, before)
    return true
  }

  /** The mood a map has, or `null`. It may be one this build does not know. */
  mapMood(mapId: string): MapMood | null {
    return this._host.maps().find((m) => m.id === mapId)?.mood ?? null
  }

  /** Do several commands on the open map as one step, see {@link stepOnOpenMap}. */
  stepOnOpenMap(mapId: string, make: (map: MapData) => readonly Command[], prepare: () => void): Command | null {
    return stepOnOpenMap(this._host.stepPorts(), mapId, make, prepare)
  }

  /** Display names of every map in the project (reference name, falling back to the id). */
  private _mapNames(): string[] {
    const loaded = this._host.maps()
    return (this._data?.maps ?? []).map((ref) => ref.name ?? loaded.find((m) => m.id === ref.id)?.name ?? ref.id)
  }

  /**
   * Where a map's file lives in the OPEN project, by the project's own word if
   * it knows the map: the maps' other writer, `MapPersistenceController`, goes
   * by that too, and a map must not get a second file. `null` when no
   * project is open or the id could escape `maps/`. The one gate every
   * filesystem path for a (possibly peer-supplied) map id passes
   * through.
   */
  private _mapPaths(id: string): MapPaths | null {
    const resource = this._resource
    if (!resource || !isPlainFilename(id)) return null
    return mapPaths(resource.path, id, resource.data?.maps?.find((map) => map.id === id)?.path)
  }

  /**
   * Write one map back to its file. Best-effort, like the
   * project file: a failed write toasts but the in-memory map stays
   * changed, so the UI doesn't snap back on a transient disk error.
   */
  persistMap(mapData: MapData): void {
    const paths = this._mapPaths(mapData.id)
    if (!paths) return
    if (!writeMapData(this._host.io(), paths.project, paths.file, mapData)) {
      this._events.emit('notice', { kind: 'map-save-failed' })
    }
  }
}
