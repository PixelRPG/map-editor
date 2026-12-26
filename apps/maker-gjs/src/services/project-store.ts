import GLib from '@girs/glib-2.0'
import {
  type AudioSettings,
  applyCreditsSet,
  applySoundsSet,
  applyFlagRemove,
  applyFlagUpsert,
  applyItemRemove,
  applyItemUpsert,
  applyRoutineRemove,
  applyRoutineUpsert,
  applyTaskOrder,
  applyTaskRemove,
  applyTaskUpsert,
  applyEntityRemove,
  applyEntityUpsert,
  applyGameSystemsSet,
  applyLanguagesSet,
  applyUiSet,
  assertMapPaths,
  isPlainFilename,
  applyMapCreate,
  applyMapEditorData,
  applyMapMoodSet,
  applyMapMusicSet,
  applyMapSpriteSetsSet,
  applyMapRemove,
  applyMapRename,
  applyPlayerSet,
  applyProjectMetaUpdate,
  applyRecordOp,
  applySpriteSetReference,
  applySpriteSetRemove,
  applyStartupSet,
  applyTitleSet,
  storedTitle,
  TITLE_SET_KIND,
  type TitleConfig,
  type ColliderShape,
  type ComponentSpecRegistry,
  newText,
  SOUNDS_SET_KIND,
  type SoundEntry,
  type SoundKind,
  type SoundUsage,
  type TaskData,
  type RoutineDefinition,
  type ItemDefinition,
  findItemUsages,
  newIdMark,
  newItemId,
  type FlagData,
  type FlagKind,
  type FlagScope,
  findFlagUsages,
  findSoundUsages,
  findRoutineUsages,
  newRoutineId,
  type CreditEntry,
  copyRecord,
  editedValue,
  effectiveComponentRegistry,
  effectiveLanguages,
  projectHasSimpleViewHiddenContent,
  type EntityDefinition,
  type ImageReference,
  FILE_PART_KIND,
  FILE_WANTED_KIND,
  isProjectRelativePath,
  isSkinFile,
  isSkinFilePath,
  licenceFileOf,
  MAX_FILE_BYTES,
  MAX_SKIN_FILE_BYTES,
  namedFiles,
  projectPathFrom,
  receivedFile,
  receivedSkinFile,
  resolveText,
  sanitizeSounds,
  resolveUiSkin,
  type ProjectFileKind,
  type SkinPicturePayload,
  type TextLanguages,
  UI_SET_KIND,
  type UiSetPayload,
  type ProjectLanguages,
  CollisionPreset,
  type Engine,
  type GameProjectData,
  type GameProjectResource,
  MAP_EDITOR_DATA_KIND,
  type MapMood,
  type MapMusic,
  type MapReference,
  getSpriteGidSpan,
  nextFirstGid,
  firstGidOfAdded,
  MAP_REMOVE_KIND,
  type MapCreatePayload,
  type MapBounds,
  type MapData,
  type MissingPicture,
  type MapEditorDataOp,
  type ProjectOp,
  SPRITESET_REMOVE_KIND,
  SPRITESET_UPDATE_KIND,
  type ValueOp,
  type ValueRef,
  valueRefOf,
  type NewSheetPicture,
  type SpriteSetAddPayload,
  type SpriteSetData,
  type SpriteSetReference,
  SpriteSetResource,
  type SheetPiece,
  type TerrainData,
  textLanguages,
  withGameSystemConfig,
  withGameSystemEnabled,
  writableCollisionPreset,
  ENTITY_UPSERT_KIND,
  ENTITY_REMOVE_KIND,
  PLAYER_SET_KIND,
  isRecordOp,
  isSameValue,
  bytesToBase64,
  freePictureIds,
  grownSheet,
  isValueOp,
  pngSize,
  projectDigest,
  projectMetaOf,
  type Command,
  type Overruled,
  withPayloadValue,
  differences,
  type LostEdit,
  type ObjectPlacement,
  type LocalizedText,
  removedUnder,
  resolvePlacementDefinition,
  writtenOver,
  writtenOverOnMap,
  type Properties,
  type GameSystemSettings,
  type SoundsSetOp,
  RecordOrder,
  type RecordOp,
  type ResizeMapCommand,
  gameNamed,
  isLocalizedText,
  type MapName,
  type Named,
  sameJsonValue,
  withGameNames,
  withNameText,
  withTypedName,
} from '@pixelrpg/engine'
import type { NewPicture, SpriteSetChoice, SpriteSetImportResult } from '@pixelrpg/gjs'
import { importedSound, soundChoices, soundFileExtension } from '@pixelrpg/gjs/sound-picker'
import { uiLanguage } from '@pixelrpg/gjs/ui-locale'
import { closedMapsOf } from './closed-maps.ts'
import { EVERY_TEMPLATE } from './entity-templates.ts'
import { FileExchange } from './file-exchange.ts'
import { asPng } from './png-file.ts'
import { isAboutWords, RecentWords, textsOf } from './recent-words.ts'
import type { ComponentRefOptions } from '@pixelrpg/gjs'
import { soundsStillPlayed } from './sound-bank-edit.ts'
import { SoundPreview } from './sound-preview.ts'
import {
  changePlacement,
  editMap,
  type MapEditPorts,
  type MapStepPorts,
  type PlacementChange,
  resizeMap,
  undoStep,
} from './own-map-edit.ts'
import { askersFor } from './people-asked-for.ts'
import { neededBy } from './things-steps-need.ts'
import { type PlacedThing, placesOf, puttingBack, takenThingIds, takingOff } from './placed-things.ts'
import type { RoutineEditResult, RoutineRemoveResult } from './routines-edit.ts'
import { type FlagEditResult, type FlagRemoveResult, newFlag } from './flags-edit.ts'
import type { ItemEditResult, ItemRemoveResult } from './items-edit.ts'
import { type MapSheet, sheetsOfMap } from './map-sheets.ts'
import { buildAtlasScenes, type LoadedProject } from './project-loader.ts'
import {
  attachSpriteSetReference,
  mapReferenceForSpriteSet,
  mergePackCredit,
  type StarterPack,
} from './starter-packs.ts'
import {
  bindProjectSinks,
  broadcastCredits,
  broadcastSkinPicture,
  broadcastSounds,
  broadcastEntityRemove,
  broadcastEntityUpsert,
  broadcastFlagRemove,
  broadcastFlagUpsert,
  broadcastItemRemove,
  broadcastItemUpsert,
  broadcastRoutineRemove,
  broadcastRoutineUpsert,
  broadcastTaskOrder,
  broadcastTaskRemove,
  broadcastTaskUpsert,
  broadcastGameSystems,
  broadcastLanguages,
  broadcastUi,
  broadcastMapCreate,
  broadcastMapRemove,
  broadcastMapRename,
  broadcastMapMood,
  broadcastMapMusic,
  broadcastMapSpriteSets,
  broadcastPlayerSet,
  broadcastProjectMeta,
  broadcastSpriteSetAdd,
  broadcastSpriteSetRemove,
  broadcastSpriteSetUpdate,
  broadcastStartupSet,
  broadcastTitle,
  type ProjectOpSender,
  type ProjectSyncSession,
  type SharedRecord,
} from './project-store-broadcast.ts'
import {
  buildRefOptions,
  friendsOption,
  peopleNames,
  placementChoices,
  taskChoices,
  type PlacementOption,
  type RoutineOption,
  itemChoices,
  type FlagOption,
  findEntityById,
  type RefOption,
} from './project-store-entities.ts'
import { CHOICE_EVENTS, RECORD_EVENTS } from './project-store-events.ts'
import type {
  EntityLibraryChangeSource,
  ProjectSaveNotice,
  ProjectStoreEvents,
  ProjectStoreNotice,
} from './project-store-events.ts'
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
  DEFAULT_PROJECT_STORE_IO,
  deleteMapFile,
  deleteSpriteSetFiles,
  type MapPaths,
  mapPaths,
  contentMark,
  newSkinPicturePath,
  projectFile,
  type ProjectStoreIo,
  type SpriteSetPaths,
  spriteSetPaths,
  writeMapData,
  writeProjectData,
  writeSkinPicture,
  writeSpriteSetDescriptor,
} from './project-store-persistence.ts'
import {
  buildImportedSpriteSetData,
  draftSpriteSetData,
  orderSpriteSetReferences,
  type TerrainTileWrite,
  uniqueIdFrom,
  withImagePath,
  writeTileBridge,
  writeTileCollision,
  writeTerrainTiles,
  writeTileShapes,
  writeTileSurface,
} from './project-store-sprite-sets.ts'
import { isUsed, type SheetUsers, sheetUsers } from './sheet-users.ts'
import { namesFollowLanguage, speakersFollow } from './text-places.ts'
import { TypedEmitter } from './typed-emitter.ts'
import type { UndoOffer } from './undo-toasts.ts'
import { spriteSetLabel } from './figures.ts'

export { uniqueIdFrom } from './project-store-sprite-sets.ts'
export type { ProjectStoreIo } from './project-store-persistence.ts'
export type { ProjectSyncSession } from './project-store-broadcast.ts'
export type { EntityLibraryChangeSource, ProjectStoreEvents, ProjectStoreNotice } from './project-store-events.ts'

/** Numbers kept free behind a sheet whose file is missing: nobody knows how many tiles it has when it is back. */
const UNREAD_SHEET_SPAN = 4096

/** The project folder. Plain text work: the specs run on Node as well, without GLib. */
const folderOf = ({ path }: GameProjectResource) => path.slice(0, path.lastIndexOf('/')) || '.'

/** The two ways to a sound that is not in the bank yet: a file, and the microphone. */
export type SoundWays = Pick<ComponentRefOptions, 'importSound' | 'recordSound'>

/**
 * THE single write pipeline for project-level data — the one owner of:
 *
 *   - the active {@link LoadedProject} reference (controllers are
 *     lenses over it, they hold NO project copy of their own),
 *   - persistence of `game-project.json` + `spritesets/<id>.json`
 *     (atomic Gio writes via `project-store-persistence.ts`),
 *   - every `entityLibrary` / `playerActorId` mutation,
 *   - sprite-set CRUD (import / delete / rename / reorder / descriptor
 *     mutation) including the on-disk `<id>.png` + `<id>.json` pair,
 *   - map CRUD (create / duplicate / rename / delete / start map)
 *     including the on-disk `maps/<id>.json`,
 *   - the collab broadcast for all of the above
 *     (`project-store-broadcast.ts`), and
 *   - the application of inbound peer ops (the single-applier role) —
 *     {@link applyRemoteProjectOp} / {@link applyRemoteSpriteSetAdd} /
 *     {@link applyRemoteMapCreate} / {@link applyRemoteSkinPicture}.
 *
 * The class itself is the coordinator: it holds the state, the write
 * ORDER and the event emission. The decisions each step makes are pure
 * module functions in the three `project-store-*` siblings (data
 * transforms, wire construction, disk paths) so they unit-test without
 * a project, a session or a filesystem.
 *
 * Every mutation follows the same sequence: mutate the in-memory
 * `GameProjectData` (via the engine's idempotent `apply*` functions),
 * persist, broadcast (local mutations only — remote applies never
 * re-broadcast), then emit a typed change event. Routing both lenses
 * (Cast + Objects) and every other consumer through this one pipeline
 * makes "persisted but not broadcast" structurally impossible — the
 * drift class the anti-parallel-state rule exists to prevent.
 *
 * **Error policy — two families, deliberately different:**
 *
 * - `game-project.json` (entity library, player, metadata, sprite-set
 *   REFERENCES): best-effort. {@link _persistProject} toasts on failure
 *   but the in-memory state still updates, so the UI doesn't snap back
 *   on a transient disk error. The in-memory project is the source of
 *   truth for the whole open session.
 * - a NEW `maps/<id>.json` (create / duplicate / inbound peer create):
 *   write-then-commit via {@link _commitNewMap}. The file is written
 *   FIRST and the reference, the persist and the broadcast only follow
 *   once that succeeded — a map that cannot be saved is neither
 *   registered nor broadcast, so no peer ends up holding a reference to
 *   a file that does not exist here. A rename writes the EXISTING file
 *   best-effort instead (the name already lives in the project file).
 * - `spritesets/<id>.json` (descriptor CONTENT — name, animations, tile
 *   properties): write-then-commit via {@link _commitSpriteSet}. The
 *   next descriptor is built as a detached object, serialised + written
 *   FIRST, and only replaces the live one once the write succeeded.
 *   A rejected or unwritable edit therefore persists nothing,
 *   broadcasts nothing and emits nothing. Broadcasting a descriptor we
 *   could not save would put peers and disk permanently out of step,
 *   and this path is reachable from an inbound peer chunk, not just
 *   from local UI.
 *
 * Every descriptor write path goes through {@link _commitSpriteSet} —
 * a new one that hand-rolls its own persist re-opens the exact drift
 * this class exists to prevent. `project-store.spec.ts` keeps a
 * table-driven guard over that family; extend it with the path.
 */
export class ProjectStore {
  private _project: LoadedProject | null = null
  /**
   * Active collab session, when one is live. Set by the host window on
   * session start/stop. While set, every local mutation also broadcasts
   * the matching `__project/*` op so peers stay in sync; inbound ops
   * arrive via the sinks registered in {@link setCollabSession}. Null in
   * solo editing (the common case) — then mutations only persist locally.
   */
  private _session: ProjectSyncSession | null = null
  private readonly _events = new TypedEmitter<ProjectStoreEvents>()

  constructor(private readonly io: ProjectStoreIo = DEFAULT_PROJECT_STORE_IO) {}

  /** Subscribe to a store event. Returns an unsubscribe closure. */
  on<K extends keyof ProjectStoreEvents>(event: K, listener: (payload: ProjectStoreEvents[K]) => void): () => void {
    return this._events.on(event, listener)
  }

  /** What {@link refOptions} answers may have changed: ask it again. */
  onChoicesChanged(listener: () => void): void {
    for (const event of CHOICE_EVENTS) this._events.on(event, listener)
  }

  /** The window tells it for the open map, which is edited in its engine. */
  thingsChanged(): void {
    this._events.emit('things-changed', undefined)
  }

  /** The active project, or `null` when none is open. */
  get project(): LoadedProject | null {
    return this._project
  }

  /** The active project's engine resource (sprite-set / map lookups). */
  get resource(): LoadedProject['resource'] | null {
    return this._project?.resource ?? null
  }

  /** The active project's data, or `null` when none is open. */
  get data(): LoadedProject['resource']['data'] | null {
    return this._project?.resource?.data ?? null
  }

  /**
   * Swap the active project. Pass `null` to clear (e.g. when the user
   * closes the project). Lenses re-hydrate via `project-changed`.
   */
  setProject(project: LoadedProject | null): void {
    this._project = project
    for (const order of this._orders.values()) order.open(this.data, this._session?.recordStart)
    this._mayGive = new Set(this._namedFiles().keys())
    this._unsaved = null
    this._deletedSheets.clear()
    this._deletedThings.clear()
    // Old maps named flags by text: loading them added flags to the project, which
    // must reach the file before a map is saved with ids alone.
    if (project?.resource.flagsMigrated || project?.resource.itemsMigrated) {
      project.resource.flagsMigrated = false
      project.resource.itemsMigrated = false
      this._persistProject()
    }
    this._events.emit('project-changed', project)
    // (Re)evaluate sink registration: on the joiner the session attaches
    // (setCollabSession) BEFORE the snapshot project finishes loading, so
    // the sinks must be (re)registered here once a project is present —
    // that drains any project ops the session buffered in the meantime.
    this._refreshSessionSinks()
  }

  /**
   * Attach/detach the live collab session. While attached, mutations
   * broadcast to peers and the store registers itself as the single
   * applier of inbound project ops; detaching (null) returns to
   * local-only editing.
   */
  setCollabSession(session: ProjectSyncSession | null): void {
    if (session !== this._session) {
      this._session = session
      this._orders.clear()
      // Now: it keeps the game as the host has it, without what is done here from now on.
      if (session?.isGuest) this._order()
    }
    this._refreshSessionSinks()
  }

  /** By line: a host counts with every guest on its own. */
  private readonly _orders = new Map<string, RecordOrder>()

  private _order(from = ''): RecordOrder {
    const line = this._session?.isGuest ? '' : from
    const known = this._orders.get(line)
    if (known) return known
    const order = new RecordOrder(this._session?.isGuest ?? false)
    order.open(this.data, this._session?.recordStart)
    this._orders.set(line, order)
    return order
  }

  /**
   * What a new id has to carry, so that it cannot be the one a friend makes in
   * the same moment. `undefined` alone: ids stay as plain as their names.
   */
  idMark(): string | undefined {
    return this._session ? newIdMark() : undefined
  }

  /** Whether what is being stored now was typed over words of the friend. The window knows, it has the fields. */
  isWritingOver: () => boolean = () => false
  /** What was written here lately: only of these words it is news that they are gone. */
  private readonly _written = new RecentWords()

  /** The way out for every `__project/*` edit: past {@link _order}, which counts them. `null` without a session. */
  private get _out(): ProjectOpSender | null {
    const session = this._session
    if (!session) return null
    return {
      sendProjectOp: (build) =>
        session.sendProjectOp((stamp) => {
          const op = this._order(stamp.to).sent(build(stamp))
          if (isRecordOp(op) || isValueOp(op)) this._written.add(textsOf(writtenOver(op)?.changes, op.payload))
          return this.isWritingOver() ? { ...op, over: true } : op
        }),
    }
  }

  /** Host only: what came by the line `from` is in our game now, and the other guests get it in this place of the order. */
  private _passOn(op: ProjectOp, from: string | undefined): void {
    if (from === undefined) return
    this._session?.passOn?.(from, ({ peerId, seq, to = '', by }) => {
      const knew = this._order(from).firstUnseen(op, to)
      const { knew: _, ...edit } = op
      const passed = { ...edit, peerId, seq, by: by ?? op.peerId, ...(knew === undefined ? {} : { knew }) } as ProjectOp
      return this._order(to).sent(passed, { line: from, seq: op.seq })
    })
  }

  /**
   * Register (or clear) the inbound project-op sinks on the active
   * session. Sinks are registered ONLY once a project is present so the
   * single-applier (`applyRemote*`) always has a `GameProjectData` to
   * mutate; until then inbound ops stay buffered in the session and drain
   * the moment the sink is assigned. Symmetric: with no project (or no
   * session) the sinks are cleared, returning the session to buffering.
   */
  private _refreshSessionSinks(): void {
    this._files.clear()
    if (!this._session) return
    bindProjectSinks(
      this._session,
      this._project
        ? {
            projectOp: (op, from) => this.applyRemoteProjectOp(op, from),
            spriteSetAdd: (payload, from) => this.applyRemoteSpriteSetAdd(payload, from),
            mapCreate: (payload) => this.applyRemoteMapCreate(payload),
            skinPicture: (payload) => this.applyRemoteSkinPicture(payload),
            closedMaps: this._closedMaps(this._project.resource),
            projectRecord: this._sharedRecord(this._project.resource.data),
            isWritingOver: () => this.isWritingOver(),
            mapWrittenOver: (mapId, command) => this._mapWrittenOver(mapId, command),
            mapEditLost: (lost) => this._sayRemoved(lost),
          }
        : null,
    )
    if (this._session.isGuest) this._filesOf()?.want(this._namedFiles().keys())
  }

  private _sharedRecord(data: GameProjectData): SharedRecord {
    const [sheets, maps] = [this._sheetsLoading, this._mapsLoading]
    return {
      digest: (line) => this._order(line).digest(data, (ref) => this._valueNow(ref)),
      counts: (line) => this._order(line).counts,
      get isLoading() {
        return sheets.size > 0 || maps.size > 0
      },
      shared: (line) => this._order(line).shared(),
      confirm: (seen, line) => this._order(line).confirm(seen),
      gone: (line) => {
        this._orders.delete(line)
        this._files.get(line)?.close()
        this._files.delete(line)
      },
    }
  }

  private _closedMaps(resource: GameProjectResource) {
    return closedMapsOf(resource, (mapId) => {
      this._events.emit('closed-map-edited', { mapId })
      this.thingsChanged()
    })
  }

  /** Set by the window: the engine there is right now, or `null`. A map it shows is edited in it. */
  liveEngine: () => (NonNullable<MapStepPorts['engine']> & Pick<Engine, 'gameProjectResource'>) | null = () => null

  /**
   * Change one thing on a map from outside the map editor. `change` gets the
   * thing as it is at that moment and answers `null` to leave it. `false` when
   * nothing was changed: the thing or its map is gone.
   */
  changePlacement(mapId: string, placementId: string, change: PlacementChange): boolean {
    return changePlacement(this._mapEditPorts(), mapId, placementId, change)
  }

  private _mapEditPorts(): () => MapEditPorts | null {
    const resource = this.resource
    return () =>
      resource && resource === this.resource
        ? { maps: this._closedMaps(resource), engine: this.liveEngine(), session: this._session }
        : null
  }

  /** The names of the maps where the thing `entityId` stands. */
  mapsWith(entityId: string): string[] {
    const ids = new Set(placesOf(entityId, this.mapDatas()).map(({ mapId }) => mapId))
    return this.mapDatas()
      .filter(({ id }) => ids.has(id))
      .map(({ id, name }) => name?.trim() || id)
  }

  /** The names of everything whose conditions ask for the thing `entityId`. */
  askersFor(entityId: string): string[] {
    return this._namesOf(askersFor, entityId)
  }

  /** The names of everything with a step about the thing `entityId`. */
  needersOf(entityId: string): string[] {
    return this._namesOf(neededBy, entityId)
  }

  private _namesOf(find: typeof askersFor, entityId: string): string[] {
    const project = this.data
    if (!project) return []
    const owners = find({ project, maps: this.mapDatas(), characterIds: [] }, entityId)
    return [...new Set(owners.map(({ ownerName }) => ownerName))]
  }

  /** Take the thing `entityId` off every map; the answer is what {@link putOnMaps} needs to bring it back. */
  takeOffMaps(entityId: string): PlacedThing[] {
    const places = placesOf(entityId, this.mapDatas())
    for (const place of places) editMap(this._mapEditPorts(), place.mapId, takingOff(place))
    return places
  }

  /** Take one thing off its map. The command that did it, or `null` when it was gone. */
  takeOffMap(place: PlacedThing): Command | null {
    let done: Command | null = null
    const take = takingOff(place)
    editMap(this._mapEditPorts(), place.mapId, (map) => {
      done = take(map)
      return done
    })
    return done
  }

  putOnMaps(places: readonly PlacedThing[]): void {
    for (const place of places) editMap(this._mapEditPorts(), place.mapId, puttingBack(place))
  }

  /** The things deleted here. An undo on a map can still bring one back to its place there. */
  private readonly _deletedThings = new Set<string>()

  /** The ids a new thing must not get, see {@link takenThingIds}. */
  takenThingIds(): Set<string> {
    const taken = this.data ? takenThingIds(this.data, this.mapDatas()) : []
    return new Set([...taken, ...this._deletedThings])
  }

  private _stepPorts(): MapStepPorts | null {
    const project = this._project
    if (!project) return null
    const { resource, editHistories: histories } = project
    return { maps: this._closedMaps(resource), engine: this.liveEngine(), session: this._session, histories }
  }

  /** Give a map other edges, see {@link resizeMap}; `null` when nothing was changed. */
  resizeMap(mapId: string, bounds: MapBounds): ResizeMapCommand | null {
    return resizeMap(this._stepPorts(), mapId, bounds)
  }

  /** Take a resize back while it is the newest step of its map. */
  undoResize(mapId: string, command: ResizeMapCommand): boolean {
    return undoStep(this._stepPorts(), mapId, command)
  }

  /** Whether `command` still is what an undo on this map would take back. */
  isNewestStep(mapId: string, command: ResizeMapCommand): boolean {
    return this._project?.editHistories.newest(mapId) === command
  }

  /** Gets and gives the sounds, licence texts and the title picture while a session is on. */
  /** By line, like {@link _orders}: whoever told of a file has it. */
  private readonly _files = new Map<string, FileExchange>()

  private _filesOf(from = ''): FileExchange | null {
    const line = this._session?.isGuest ? '' : from
    const { _session: session, resource } = this
    if (!session || !resource) return null
    const files = this._files.get(line) ?? this._fileExchange(session, resource, line)
    this._files.set(line, files)
    return files
  }

  /**
   * The files this side named itself or received. Somebody else can name any
   * file in the folder with an edit, and must not get it for that.
   */
  private _mayGive = new Set<string>()

  /**
   * An edit of somebody else names a file that lies here and that this side
   * never named. Such a name is not taken over: once saved, it would look like
   * one of our own the next time the game is opened. Except when the mark in the
   * name fits what lies here: then they have the same file already.
   */
  private _isNotTheirs(path: string | null | undefined): boolean {
    const resource = this.resource
    const inside = path && resource ? projectPathFrom('', path) : null
    if (!resource || !inside || this._mayGive.has(inside)) return false
    if (!this.io.exists(`${folderOf(resource)}/${inside}`)) return false
    const mark = /^(?:sounds|title)\/.*-([0-9a-f]{16})\.\w+$/.exec(inside)?.[1]
    const bytes = mark ? this.io.readInFolder(folderOf(resource), inside, MAX_FILE_BYTES.sound) : null
    if (bytes && contentMark(bytes) === mark) {
      this._mayGive.add(inside)
      return false
    }
    console.warn(`[ProjectStore] Somebody else's edit names "${inside}", which lies here: not taken over`)
    return true
  }

  private _theirSounds(sounds: readonly SoundEntry[]): SoundEntry[] {
    return sanitizeSounds(sounds)
      .filter(({ path }) => !this._isNotTheirs(path))
      .map(({ licenseFile, ...sound }) =>
        licenseFile === undefined || this._isNotTheirs(licenseFile) ? sound : { ...sound, licenseFile },
      )
  }

  private _theirSheet(data: SpriteSetData): SpriteSetData {
    if (!this._isNotTheirs(licenceFileOf(`spritesets/${data.id}.json`, data))) return data
    const { licenseFile: _, ...properties } = data.properties ?? {}
    return { ...data, properties }
  }

  private _fileExchange(session: ProjectSyncSession, resource: GameProjectResource, line: string): FileExchange {
    const folder = folderOf(resource)
    return new FileExchange({
      send: (build) => session.sendProjectOp(build, line || undefined),
      awaited: (path) => {
        for (const other of this._files.values()) {
          const here = other.awaited(path)
          if (here) return here
        }
        return null
      },
      named: () => this._namedFiles(),
      has: (path) => this.io.exists(`${folder}/${path}`),
      read: (path, kind) => (this._mayGive.has(path) ? this.io.readInFolder(folder, path, MAX_FILE_BYTES[kind]) : null),
      store: (path, bytes) => {
        const isStored = this.io.addInFolder(folder, path, bytes)
        if (isStored) this._mayGive.add(path)
        return isStored
      },
      done: ({ arrived, leftOut }) => {
        // It was built while they were missing.
        if (arrived.length > 0) this._forgetPreview()
        const picture = this.title()?.image?.path
        if (picture && arrived.includes(picture)) this._events.emit('maps-changed', { startupChanged: true })
        if (leftOut.length > 0)
          this._events.emit('notice', { kind: 'files-left-out', names: leftOut.map(this._fileName) })
      },
    })
  }

  private _namedFiles(): Map<string, ProjectFileKind> {
    const resource = this.resource
    if (!resource?.data) return new Map()
    const sets = (resource.data.spriteSets ?? []).flatMap(({ id, path }) => {
      const data = resource.spriteSets.get(id)?.data
      return data ? [{ path, data }] : []
    })
    return namedFiles(resource.data, sets)
  }

  /** What a person knows a file of the project by. */
  private readonly _fileName = (path: string): string => {
    const sound = this.sounds().find((entry) => projectPathFrom('', entry.path) === path)
    return sound ? resolveText(sound.name, uiLanguage(), sound.id) : GLib.path_get_basename(path)
  }

  /** The languages the game's own text is written in; English only when the project has no block. */
  languages(): TextLanguages {
    return textLanguages(this.data)
  }

  /**
   * Change the project's languages: persist + broadcast a
   * `__project/languages.set` + notify. A malformed value is rejected
   * (returns `false`, nothing changes). Setting the value it replaced is
   * the undo: words keep their language either way.
   */
  setLanguages(languages: ProjectLanguages): boolean {
    const data = this.data
    if (!data) return false
    const { default: first, others } = this.languages()
    if (!applyLanguagesSet(data, languages)) return false
    this._persistProject()
    broadcastLanguages(this._out, this.languages(), data.plainTextLanguage, { default: first, others })
    if (this.languages().default !== first) namesFollowLanguage(this, first)
    this._events.emit('languages-changed', undefined)
    return true
  }

  /**
   * Replace one section of the project's `ui`, or clear it with `null`:
   * persist + broadcast a `__project/ui.set` + notify. A malformed value is
   * rejected (returns `false`, nothing changes). With `before`, the state the
   * edit began with, only what differs between the two is changed, which is
   * how an undo takes back only its own part.
   */
  setUi(edit: UiSetPayload): boolean {
    const data = this.data
    const { section } = edit
    const before = structuredClone(data?.ui?.[section] ?? null)
    const pictureBefore = resolveUiSkin(data?.ui?.skin).image?.path
    if (!data || !applyUiSet(data, edit)) return false
    const value = data.ui?.[section] ?? null
    this._persistProject()
    const picture = resolveUiSkin(data.ui?.skin).image?.path
    // Also when an undo brings it back: somebody who joined in between never got it.
    if (picture && picture !== pictureBefore) this._sendSkinPicture(picture)
    broadcastUi(this._out, { section, value, before } as UiSetPayload)
    this._events.emit('ui-changed', { section, value } as UiSetPayload)
    return true
  }

  /**
   * Copy a picture for the windows into the project, `bytes` being checked
   * already. Nothing is drawn from it until {@link setUi} names it. One
   * nothing names any more goes with `putLeftOversAway`, not before: Undo and
   * other people's projects may still name it.
   */
  addSkinPicture(bytes: Uint8Array): ImageReference | null {
    const resource = this.resource
    if (!resource) return null
    const path = newSkinPicturePath(bytes)
    if (writeSkinPicture(this.io, resource.path, path, bytes)) return { id: 'windows', type: 'image', path }
    this._events.emit('notice', { kind: 'image-copy-failed' })
    return null
  }

  /** Store the window picture a peer sent ahead of its `ui.set`. Checked like a local one, and never over another file. */
  applyRemoteSkinPicture(payload: SkinPicturePayload): boolean {
    const resource = this.resource
    const bytes = receivedSkinFile(payload?.imageBase64)
    if (!resource || !bytes || !isSkinFilePath(payload.path)) {
      console.warn('[ProjectStore] Rejected a window picture from a peer')
      return false
    }
    if (!writeSkinPicture(this.io, resource.path, payload.path, bytes)) {
      console.warn('[ProjectStore] Failed to store the window picture from a peer:', payload.path)
    }
    return true
  }

  private _sendSkinPicture(path: string): void {
    const resource = this.resource
    if (!this._session || !resource || !isSkinFilePath(path)) return
    const bytes = this.io.readInFolder(GLib.path_get_dirname(resource.path), path, MAX_SKIN_FILE_BYTES)
    if (bytes && isSkinFile(bytes)) broadcastSkinPicture(this._session, path, GLib.base64_encode(bytes))
  }

  // ────────────────────────────────────────────────────────────
  // Entity library (+ player)
  // ────────────────────────────────────────────────────────────

  /** Every entity definition in the project library. */
  entities(): EntityDefinition[] {
    return this.data?.entityLibrary ?? []
  }

  /** The entity definition with the given id, or `null`. */
  findEntity(id: string): EntityDefinition | null {
    return findEntityById(this.entities(), id)
  }

  /** Project ref-picker options (maps + appearance sheets) for the component inspectors. */
  refOptions(): {
    maps: RefOption[]
    appearances: RefOption[]
    languages: TextLanguages
    flags: FlagOption[]
    items: RefOption[]
    tasks: RefOption[]
    placements: PlacementOption[]
    peopleNames: () => LocalizedText[]
    createFlag: (name: string, kind?: FlagKind, scope?: FlagScope) => string | null
    createItem: (name: string) => string | null
    routines: RoutineOption[]
    createRoutine: (name: string) => string | null
    sounds: { value: string; label: string; kind: SoundKind }[]
    previewSound: (soundId: string) => void
    stopSound: () => void
  } & SoundWays {
    const resource = this.resource
    return {
      ...buildRefOptions(
        resource?.data?.maps,
        resource?.spriteSets,
        undefined,
        this.flags(),
        itemChoices(resource?.data),
        this.routines(),
        placementChoices(this.mapDatas(), this.entities(), this.data?.routines),
      ),
      ...friendsOption(resource?.data),
      languages: this.languages(),
      tasks: taskChoices(this.tasks(), this.languages().default),
      peopleNames: () => peopleNames(this.data),
      createFlag: (name, kind, scope) => this.createFlag(name, kind, scope),
      createItem: (name) => this.createItem(name),
      createRoutine: (name) => this.createRoutine(name),
      sounds: soundChoices(this.sounds(), undefined, uiLanguage()),
      previewSound: (id) => this._soundPreview().play(id),
      stopSound: () => this._preview?.stop(),
      ...this.soundWays,
    }
  }

  /** How a picker gets a sound that is not in the bank yet; the window sets it. */
  soundWays: SoundWays = {}

  private _preview: SoundPreview | null = null
  private _audioSettings: AudioSettings | undefined

  /** The device volume and mute wishes the pickers' previews play at. */
  setAudioSettings(settings: AudioSettings | undefined): void {
    this._audioSettings = settings
    this._forgetPreview()
  }

  private _forgetPreview(): void {
    this._preview?.dispose()
    this._preview = null
  }

  private _soundPreview(): SoundPreview {
    this._preview ??= new SoundPreview({
      sounds: () => this.sounds(),
      resolvePath: (path) => this.resource?.resolvePath(path),
      settings: () => this._audioSettings,
    })
    return this._preview
  }

  /**
   * Put a sound into the project's `sounds/` folder and the bank; answers its
   * id. A file gets a line in the credits (licence to be filled in Game ›
   * Credits), a recording of one's `own` is called that and asks for nothing.
   */
  addSound(kind: SoundKind, fileName: string, bytes: Uint8Array, own?: string): string | null {
    const resource = this.resource
    if (!resource?.data) return null
    const { sound, credit } = importedSound(
      own === undefined ? fileName : `${own}${soundFileExtension(fileName)}`,
      contentMark(bytes),
      kind,
      this.sounds().map((x) => x.id),
      this.credits().map((x) => x.id),
      this.idMark(),
    )
    const dest = projectFile(resource.path, sound.path)
    // The same sound again: its file is there, and Undo or a friend's copy may still use it.
    if (!this.io.exists(dest) && !this.io.writeBinary(dest, bytes)) {
      this._events.emit('notice', { kind: 'sound-copy-failed' })
      return null
    }
    this.setSounds([...this.sounds(), own === undefined ? sound : { ...sound, name: own }])
    if (own === undefined) this.setCredits([...this.credits(), credit])
    return sound.id
  }

  /** Where each sound is played, by its id. */
  soundUsages(): ReadonlyMap<string, readonly SoundUsage[]> {
    const { data, resource } = this
    if (!data) return new Map()
    const sheets = [...(resource?.spriteSets.values() ?? [])].map((sheet) => sheet.data)
    return findSoundUsages(data, this.mapDatas(), sheets)
  }

  /**
   * The picker's "New…": make a plain item called `name` and return its
   * id (`null` for an empty name). The kind, picture and price are set in
   * Game › Items.
   */
  createItem(name: string): string | null {
    const label = name.trim()
    if (!label) return null
    const made = this.upsertItem({
      id: newItemId(this.items(), label, this.idMark()),
      name: newText(label, this.languages()),
      kind: 'thing',
    })
    return made?.item.id ?? null
  }

  /** "New routine…": make an empty routine called `name` and return its id, or `null` for an empty name. */
  createRoutine(name: string): string | null {
    const label = name.trim()
    if (!label) return null
    const made = this.upsertRoutine({
      id: newRoutineId(this.routines(), label, this.idMark()),
      name: label,
      actions: [],
    })
    return made?.routine.id ?? null
  }

  /** Told after {@link createFlag} made a flag (the window shows a toast). */
  onFlagCreated: ((flag: FlagData) => void) | null = null

  /**
   * The picker's "New…": make a flag called `name` of `kind` and `scope`
   * and return its id (`null` for an empty name). No Undo toast: the action that asked
   * for it uses the flag at once, and a used flag cannot be removed. The
   * flag is remembered so {@link pruneUnusedPickerFlags} can take it back
   * when an undo leaves nothing using it.
   */
  createFlag(name: string, kind: FlagKind = 'yes-no', scope: FlagScope = 'game'): string | null {
    if (!name.trim()) return null
    const made = this.upsertFlag(newFlag(this.flags(), name, kind, scope, this.idMark()))
    if (!made) return null
    if (!made.previous) this._pickerFlags.add(made.flag.id)
    this.onFlagCreated?.(made.flag)
    return made.flag.id
  }

  /** Flags the picker's "New…" made and that have not been removed since. */
  private readonly _pickerFlags = new Set<string>()

  /**
   * Undoing the step that first used a flag made by "New…" must not leave
   * the flag behind in the project list: remove every such flag nothing
   * names any more. Used flags stay (`removeFlag` refuses them). Returns
   * the removed ids.
   */
  pruneUnusedPickerFlags(): string[] {
    const removed: string[] = []
    for (const id of [...this._pickerFlags]) {
      if (!this.flags().some((f) => f.id === id)) {
        this._pickerFlags.delete(id)
        continue
      }
      if (this.removeFlag(id).removed) {
        this._pickerFlags.delete(id)
        removed.push(id)
      }
    }
    return removed
  }

  /**
   * Replace-or-append an entity in `entityLibrary`: persist + broadcast
   * a `__project/entity.upsert` + notify. The single write path for
   * every create / rename / component edit from either lens.
   *
   * With `from`, the state the edit began with, only what differs between the
   * two is changed: what somebody else changed since stays, and a thing they
   * removed stays gone (`false`). That is also how an undo takes back only its
   * own part. The same holds for items, routines, tasks and flags below.
   */
  upsertEntity(edited: EntityDefinition, source: EntityLibraryChangeSource, from?: EntityDefinition): boolean {
    const data = this.data
    if (!data) return false
    const previous = this.findEntity(edited.id)
    const entity = this._withTypedName(edited, previous)
    const stored = applyEntityUpsert(data, entity, from)
    if (!stored) return false
    this._persistProject()
    broadcastEntityUpsert(this._out, stored, startOf(previous, entity))
    this._events.emit('entity-library-changed', { source })
    if (previous) speakersFollow(this, previous)
    return true
  }

  /** Whoever edits a figure writes its name alone; which language that is counts once the first one changed. */
  private _withTypedName(entity: EntityDefinition, previous: EntityDefinition | null): EntityDefinition {
    const languages = this.languages()
    const isTyped = entity.name !== previous?.name && sameJsonValue(entity.names, previous?.names)
    if (languages.plain === languages.default || !isTyped) return entity
    return withTypedName(entity, previous, entity.name, languages)
  }

  /**
   * Drop an entity from `entityLibrary` (also clears `playerActorId`
   * when it was the player): persist + broadcast a
   * `__project/entity.remove` + notify. Returns `false` for an unknown
   * id (nothing mutated, persisted or broadcast).
   */
  removeEntity(entityId: string, source: EntityLibraryChangeSource): boolean {
    const data = this.data
    if (!data || !findEntityById(data.entityLibrary ?? [], entityId)) return false
    applyEntityRemove(data, entityId)
    this._deletedThings.add(entityId)
    this._persistProject()
    broadcastEntityRemove(this._out, entityId)
    this._events.emit('entity-library-changed', { source })
    return true
  }

  /** Write + broadcast `playerActorId` (`null` clears it) + notify. */
  setPlayerActor(playerActorId: string | null, source: EntityLibraryChangeSource): void {
    const data = this.data
    if (!data) return
    const before = data.playerActorId ?? null
    applyPlayerSet(data, playerActorId)
    this._persistProject()
    broadcastPlayerSet(this._out, playerActorId, before)
    this._events.emit('entity-library-changed', { source })
  }

  // ────────────────────────────────────────────────────────────
  // Project metadata
  // ────────────────────────────────────────────────────────────

  /** Give the game another name; `false` for an empty one, which the file does not take. */
  renameProject(name: string): boolean {
    if (!this.data || !name.trim()) return false
    const now = gameNamed(this.data)
    this._putGameName(withTypedName(now, now, name, this.languages()))
    return true
  }

  /** The name of the game in all its languages, as the page of a language writes it. */
  setGameName(text: LocalizedText): boolean {
    if (!this.data) return false
    this._putGameName(withNameText(gameNamed(this.data), text, this.languages()))
    this._events.emit('project-meta-changed', undefined)
    return true
  }

  private _putGameName(named: Named): void {
    const { name = '' } = named
    const old = this.data?.properties ?? {}
    // Another language alone is no edit of the name: a friend may be giving it a new one.
    const next = withGameNames(name === this.data?.name ? old : { ...old, gameTitle: name }, named)
    this._setProjectMeta(
      name,
      next,
      Object.keys(old).filter((key) => !(key in next)),
    )
  }

  /** Change some of what the game says about itself (author, version, …); the rest stays. */
  editProjectProperties(changes: Properties): void {
    if (!this.data) return
    // Translations of the old description are not translations of the new one.
    const stale =
      'description' in changes
        ? Object.keys(this.data.properties ?? {}).filter((key) => key.startsWith('description.'))
        : []
    this._setProjectMeta(this.data.name, changes, stale)
  }

  /**
   * Persist + broadcast the project's name and properties. A local edit does
   * NOT emit `project-meta-changed` — the editing view already shows the
   * value; the event is for inbound peer updates.
   */
  private _setProjectMeta(name: string, changes: Properties, removed: readonly string[] = []): void {
    const data = this.data
    if (!data) return
    const before = projectMetaOf(data)
    const properties = { ...before.properties, ...changes }
    for (const key of removed) delete properties[key]
    applyProjectMetaUpdate(data, { name, properties })
    this._persistProject()
    broadcastProjectMeta(this._out, projectMetaOf(data), before)
  }

  // ────────────────────────────────────────────────────────────
  // Game systems
  // ────────────────────────────────────────────────────────────

  /**
   * The component types this project may edit and spawn — base systems
   * plus whatever it switched on. Every surface that renders or builds
   * components takes this rather than `BUILT_IN_COMPONENT_SPECS`, so a
   * component whose game system is off stays dormant instead of looking
   * live.
   */
  componentRegistry(): ComponentSpecRegistry {
    return effectiveComponentRegistry(this.data)
  }

  /**
   * Whether the project holds content Simple view cannot show — a
   * Full-view-only component or a `states[]` overlay no template made — in the library, in
   * an inline placement or in a placement override of any loaded map.
   * The Library's honesty banner is derived from this; it carries no
   * state of its own.
   */
  hasSimpleViewHiddenContent(): boolean {
    const maps = this.resource?.maps
    const mapDatas = maps ? [...maps.values()].flatMap((m) => (m.mapData ? [m.mapData] : [])) : []
    return projectHasSimpleViewHiddenContent(this.data, mapDatas, this.componentRegistry(), EVERY_TEMPLATE)
  }

  /**
   * Switch one game system on or off: persist + broadcast a
   * `__project/systems.set` carrying the whole record + notify.
   *
   * Switching off writes `enabled: false` and removes NO component —
   * disabled data is preserved and inert. Switching on also enables
   * whatever the system requires.
   */
  setGameSystemEnabled(id: string, enabled: boolean): void {
    const data = this.data
    if (!data) return
    this.setGameSystems(withGameSystemEnabled(data.gameSystems, id, enabled))
  }

  /** Set one setting of a game system, or take it out (`undefined`), the way {@link setGameSystemEnabled} switches it. */
  setGameSystemConfig(id: string, key: string, value: unknown): void {
    const data = this.data
    if (!data) return
    this.setGameSystems(withGameSystemConfig(data.gameSystems, id, key, value))
  }

  /**
   * Put the record of game systems in place — what {@link setGameSystemEnabled}
   * writes, and how its undo puts it back: with `from`, the record the undone
   * step left, only what that step changed.
   */
  setGameSystems(gameSystems: GameSystemSettings, from?: GameSystemSettings): void {
    const data = this.data
    if (!data) return
    const before = data.gameSystems ?? {}
    applyGameSystemsSet(data, gameSystems, from)
    this._persistProject()
    broadcastGameSystems(this._out, data.gameSystems ?? {}, before)
    this._events.emit('game-systems-changed', undefined)
  }

  /** Credits in file order; empty for a project without any. */
  credits(): readonly CreditEntry[] {
    return this.data?.credits ?? []
  }

  /**
   * Replace the whole credits list: persist + broadcast a
   * `__project/credits.set` + notify. Invalid entries are dropped
   * (see `sanitizeCredits`).
   */
  setCredits(credits: readonly CreditEntry[]): void {
    const data = this.data
    if (!data) return
    const before = data.credits ?? []
    const stored = applyCreditsSet(data, credits)
    this._persistProject()
    broadcastCredits(this._out, stored, before)
    this._events.emit('credits-changed', undefined)
  }

  /** The sound bank in file order; empty for a project without one. */
  sounds(): readonly SoundEntry[] {
    return this.data?.sounds ?? []
  }

  /**
   * Replace the whole sound bank: persist + broadcast a
   * `__project/sounds.set` + notify. Invalid entries are dropped
   * (see `sanitizeSounds`).
   */
  setSounds(sounds: readonly SoundEntry[]): void {
    const data = this.data
    if (!data) return
    const [filesBefore, before] = [this._namedFiles(), data.sounds ?? []]
    const stored = applySoundsSet(data, sounds)
    for (const path of this._namedFiles().keys()) if (!filesBefore.has(path)) this._mayGive.add(path)
    this._persistProject()
    broadcastSounds(this._out, stored, before)
    this._events.emit('sounds-changed', undefined)
  }

  /** The project's flags in file order; empty for a project without any. */
  flags(): readonly FlagData[] {
    return this.data?.flags ?? []
  }

  /**
   * Create or replace a flag by id: persist + broadcast a
   * `__project/flag.upsert` + notify. Returns the stored flag and the one
   * it replaced (the undo step: put `previous` back, or remove the flag
   * when it is `null`); `null` for a malformed flag (nothing changed).
   */
  upsertFlag(flag: FlagData, from?: FlagData): FlagEditResult | null {
    const data = this.data
    if (!data) return null
    const previous = data.flags?.find((f) => f.id === flag.id) ?? null
    const stored = applyFlagUpsert(data, flag, from)
    if (!stored) return null
    this._persistProject()
    broadcastFlagUpsert(this._out, stored, startOf(previous, flag))
    this._events.emit('flags-changed', undefined)
    return { flag: stored, previous: previous ? { ...previous } : null }
  }

  /**
   * Remove a flag: persist + broadcast a `__project/flag.remove` +
   * notify. A flag a door, chest or state still names is REFUSED —
   * removing it would leave those pointing at nothing — and the result
   * says where it is used so the UI can say so.
   */
  removeFlag(flagId: string): FlagRemoveResult {
    const data = this.data
    const previous = data?.flags?.find((f) => f.id === flagId)
    if (!data || !previous) return { removed: false, reason: 'unknown' }
    const usage = findFlagUsages(data, this.mapDatas()).get(flagId) ?? []
    if (usage.length > 0) return { removed: false, reason: 'in-use', usage }
    applyFlagRemove(data, flagId)
    this._persistProject()
    broadcastFlagRemove(this._out, flagId)
    this._events.emit('flags-changed', undefined)
    return { removed: true, previous: { ...previous } }
  }

  /** The project's items in file order; empty for a project without any. */
  items(): readonly ItemDefinition[] {
    return this.data?.items ?? []
  }

  /**
   * Create or replace an item by id: persist + broadcast a
   * `__project/item.upsert` + notify. Returns the stored item and the one
   * it replaced (the undo step); `null` for a malformed item (nothing changed).
   */
  upsertItem(item: ItemDefinition, from?: ItemDefinition): ItemEditResult | null {
    const data = this.data
    if (!data) return null
    const previous = data.items?.find((i) => i.id === item.id) ?? null
    const stored = applyItemUpsert(data, item, from)
    if (!stored) return null
    this._persistProject()
    broadcastItemUpsert(this._out, stored, startOf(previous, item))
    this._events.emit('items-changed', undefined)
    return { item: stored, previous: previous ? { ...previous } : null }
  }

  /**
   * Remove an item: persist + broadcast a `__project/item.remove` +
   * notify. An item a chest, drop or condition still names is REFUSED,
   * and the result says where it is used.
   */
  removeItem(itemId: string): ItemRemoveResult {
    const data = this.data
    const previous = data?.items?.find((i) => i.id === itemId)
    if (!data || !previous) return { removed: false, reason: 'unknown' }
    const usage = findItemUsages(data, this.mapDatas()).get(itemId) ?? []
    if (usage.length > 0) return { removed: false, reason: 'in-use', usage }
    applyItemRemove(data, itemId)
    this._persistProject()
    broadcastItemRemove(this._out, itemId)
    this._events.emit('items-changed', undefined)
    return { removed: true, previous: { ...previous } }
  }

  /** The project's routines in file order; empty for a project without any. */
  routines(): readonly RoutineDefinition[] {
    return this.data?.routines ?? []
  }

  /**
   * Create or replace a routine by id: persist + broadcast a
   * `__project/routine.upsert` + notify. Returns the stored routine and the
   * one it replaced (the undo step); `null` for a malformed one (nothing changed).
   */
  upsertRoutine(routine: RoutineDefinition, from?: RoutineDefinition): RoutineEditResult | null {
    const data = this.data
    if (!data) return null
    const previous = data.routines?.find((r) => r.id === routine.id) ?? null
    const stored = applyRoutineUpsert(data, routine, from)
    if (!stored) return null
    this._persistProject()
    broadcastRoutineUpsert(this._out, stored, startOf(previous, routine))
    this._events.emit('routines-changed', undefined)
    return { routine: stored, previous: previous ? { ...previous } : null }
  }

  /**
   * Remove a routine: persist + broadcast a `__project/routine.remove` +
   * notify. A routine something still calls is REFUSED, and the result
   * says where.
   */
  removeRoutine(routineId: string): RoutineRemoveResult {
    const data = this.data
    const previous = data?.routines?.find((r) => r.id === routineId)
    if (!data || !previous) return { removed: false, reason: 'unknown' }
    const usage = findRoutineUsages(data, this.mapDatas()).get(routineId) ?? []
    if (usage.length > 0) return { removed: false, reason: 'in-use', usage }
    applyRoutineRemove(data, routineId)
    this._persistProject()
    broadcastRoutineRemove(this._out, routineId)
    this._events.emit('routines-changed', undefined)
    return { removed: true, previous: { ...previous } }
  }

  /** What there is to do, in the author's order; empty for a project without any. */
  tasks(): readonly TaskData[] {
    return this.data?.tasks ?? []
  }

  /**
   * Create or replace a task by id: persist + broadcast a
   * `__project/task.upsert` + notify. Returns the stored task and the one it
   * replaced (the undo step); `null` for a malformed one (nothing changed).
   */
  upsertTask(task: TaskData, from?: TaskData): { task: TaskData; previous: TaskData | null } | null {
    const data = this.data
    if (!data) return null
    const previous = this.tasks().find((t) => t.id === task.id) ?? null
    const stored = applyTaskUpsert(data, task, from)
    if (!stored) return null
    this._persistProject()
    broadcastTaskUpsert(this._out, stored, startOf(previous, task))
    this._events.emit('tasks-changed', undefined)
    return { task: stored, previous }
  }

  /** Remove a task: persist + broadcast a `__project/task.remove` + notify. Returns it, `null` if there was none. */
  removeTask(taskId: string): TaskData | null {
    const data = this.data
    const previous = this.tasks().find((t) => t.id === taskId)
    if (!data || !previous) return null
    applyTaskRemove(data, taskId)
    this._persistProject()
    broadcastTaskRemove(this._out, taskId)
    this._events.emit('tasks-changed', undefined)
    return previous
  }

  /** Put the tasks in this order: persist + broadcast a `__project/task.order` + notify. */
  orderTasks(taskIds: string[]): boolean {
    const data = this.data
    if (!data || !applyTaskOrder(data, taskIds)) return false
    this._persistProject()
    broadcastTaskOrder(this._out, taskIds)
    this._events.emit('tasks-changed', undefined)
    return true
  }

  // ────────────────────────────────────────────────────────────
  // Maps (create / duplicate / rename / delete / start map)
  // ────────────────────────────────────────────────────────────

  /** Every loaded map's data, in project order. */
  mapDatas(): MapData[] {
    const maps = this.resource?.maps
    return maps ? [...maps.values()].flatMap((m) => (m.mapData ? [m.mapData] : [])) : []
  }

  /** The id of the map the game starts on, or `null` when none is set. */
  startMapId(): string | null {
    return this.data?.startup?.initialMapId ?? null
  }

  /** The names of the maps with a way to `mapId`: deleting it leaves them pointing nowhere. */
  mapsLeadingTo(mapId: string): string[] {
    return mapsLeadingTo(mapId, this.mapDatas(), this.data?.entityLibrary ?? [])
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
    const source = this.mapDatas().find((m) => m.id === mapId)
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
    const source = this.mapDatas().find((m) => m.id === mapId)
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
    const data = this.data
    const trimmed = name.trim()
    if (!data || !trimmed) return false
    if (!(data.maps ?? []).some((m) => m.id === mapId)) return false
    if (this.mapDatas().find((m) => m.id === mapId)?.name === trimmed) return false
    const before = this._mapName(mapId)
    this._setMapName(mapId, withTypedName({ ...before }, before ?? null, trimmed, this.languages()))
    return true
  }

  /** The name of a map in all its languages, as the page of a language writes it. */
  setMapName(mapId: string, text: LocalizedText): boolean {
    const before = this._mapName(mapId)
    if (!before) return false
    this._setMapName(mapId, withNameText(before, text, this.languages()))
    return true
  }

  private _setMapName(mapId: string, { name = '', names }: Named): void {
    const before = this._mapName(mapId)
    const to = names ? { name, names } : { name }
    this._putMapName(mapId, to)
    broadcastMapRename(this._out, mapId, to, before)
  }

  /**
   * Delete a map: drop the reference, delete `maps/<id>.json`, evict
   * the live resource, persist, broadcast and notify. Refuses to remove
   * the LAST map — a project with no maps has no resolvable
   * `startup.initialMapId` and would stop validating (the UI keeps
   * Delete insensitive for a lone map; this is the backstop). Doors
   * pointing at the map are left alone: the user was told where they
   * are before confirming, and with the way back they lead there again.
   * `null` when nothing was deleted.
   */
  removeMap(mapId: string): UndoOffer | null {
    const data = this.data
    if (!data?.maps || data.maps.length <= 1) return null
    const index = data.maps.findIndex(({ id }) => id === mapId)
    const reference = data.maps[index]
    const followedBy = data.maps.slice(index + 1).map(({ id }) => id)
    const mapData = this.mapDatas().find(({ id }) => id === mapId)
    const wasStart = this.startMapId() === mapId
    if (!this._applyMapRemoval(mapId)) return null
    broadcastMapRemove(this._out, mapId)
    const startSince = this.startMapId()
    return {
      left: () => this.data === data && !data.maps.some(({ id }) => id === mapId),
      undo: () => {
        if (!mapData || !this._bringMapBack(reference, mapData, followedBy)) return
        if (wasStart && this.startMapId() === startSince) this.setStartMap(mapId)
      },
    }
  }

  private _bringMapBack(reference: MapReference, mapData: MapData, followedBy: readonly string[]): boolean {
    const data = this.data
    const { resource } = this
    if (!data || !resource || !isPlainFilename(reference.id)) return false
    const paths = mapPaths(resource.path, reference.id, reference.path)
    if (!writeMapData(this.io, paths.project, paths.file, mapData)) {
      this._events.emit('notice', { kind: 'map-save-failed' })
      return false
    }
    applyMapCreate(data, reference, followedBy)
    this._persistProject()
    broadcastMapCreate(this._session, reference, mapData, followedBy)
    this._readNewMap(reference.id)
    this._events.emit('maps-changed', { added: reference.id })
    return true
  }

  /**
   * Point `startup.initialMapId` at a map — "Start the game here".
   * Persists, broadcasts and notifies. Returns `false` (changing
   * nothing) for an unknown map or when it is already the start map.
   */
  setStartMap(mapId: string): boolean {
    const data = this.data
    const before = data?.startup?.initialMapId
    if (!data || before === mapId) return false
    if (!this._putStartMap(mapId)) return false
    broadcastStartupSet(this._out, mapId, before)
    return true
  }

  /** The title page of the game, `null` for the usual one. */
  title(): TitleConfig | null {
    return this.data?.startup?.title ?? null
  }

  /** Change the title page. Persists, broadcasts and notifies; `false` when nothing changed. */
  setTitle(title: TitleConfig | null): boolean {
    const [before, next] = [this.title(), storedTitle(title)]
    if (isSameValue(before, next) || !this._putTitle(next)) return false
    broadcastTitle(this._out, next, before)
    return true
  }

  /**
   * Copy a picture for the title page into the project, `png` being checked
   * already. Nothing shows it until {@link setTitle} names it. One nothing
   * names any more goes with `putLeftOversAway`, as in {@link addSkinPicture}.
   */
  addTitlePicture(name: string, png: Uint8Array): ImageReference | null {
    const resource = this.resource
    if (!resource) return null
    const path = `title/picture-${contentMark(png)}.png`
    if (!writeSkinPicture(this.io, resource.path, path, png)) {
      this._events.emit('notice', { kind: 'image-copy-failed' })
      return null
    }
    this._mayGive.add(path)
    return { id: name, type: 'image', path }
  }

  // ────────────────────────────────────────────────────────────
  // Remote-op application (single applier)
  // ────────────────────────────────────────────────────────────

  /**
   * Apply an inbound project op from a peer: mutate the in-memory
   * `GameProjectData`, persist, and emit the matching change event so
   * every lens re-hydrates. Does NOT re-broadcast (no loopback).
   * Edits of the project record go through {@link RecordOrder}, so both sides
   * end with the same record whichever edit arrived first.
   */
  applyRemoteProjectOp(op: ProjectOp, from?: string): void {
    const data = this.data
    if (!data) return
    if (isRecordOp(op)) {
      this._applyRemoteRecord(data, op, from)
    } else if (isValueOp(op)) {
      this._applyRemoteValue(op, from)
    } else if (op.kind === SPRITESET_REMOVE_KIND) {
      if (this._applyRemoteSpriteSetRemove(op.payload.spriteSetId)) this._passOn(op, from)
    } else if (op.kind === MAP_EDITOR_DATA_KIND) {
      this._applyRemoteMapEditorData(op.payload)
      this._passOn(op, from)
    } else if (op.kind === FILE_WANTED_KIND) {
      this._filesOf(from)?.give(op)
    } else if (op.kind === FILE_PART_KIND) {
      this._filesOf(from)?.take(op)
    } else if (op.kind === MAP_REMOVE_KIND) {
      const renamed = this._order(from).renamedUnder(op)
      const isRemoved = this._applyMapRemoval(op.payload.mapId, true, () => this._passOn(op, from))
      if (isRemoved && renamed) this._sayRemoved(renamed)
    }
  }

  /** An edit of the project record: things, items, routines, tasks, flags and the settings beside them. */
  private _applyRemoteRecord(data: GameProjectData, op: RecordOp, from?: string): void {
    const filesBefore = op.kind === SOUNDS_SET_KIND ? this._namedFiles() : null
    const soundsBefore = this.sounds()
    const taken = op.kind === SOUNDS_SET_KIND ? this._theirSoundsSet(op) : op
    const lost = this._lost()
    const order = this._order(from)
    const isChanged = order.receive(data, taken, lost.tell)
    this._passOn(op, from)
    if (!isChanged) return
    this._persistProject()
    this._emitRecordChange(data, op)
    if (!order.isOurLoss(op) || !lost.say()) this._writtenOver(op)
    for (const one of removedUnder(op, order.unseenBy(op))) this._sayRemoved(one)
    if (op.kind === SOUNDS_SET_KIND) this._keepPlayedSounds(soundsBefore)
    if (filesBefore) this._filesOf(from)?.want([...this._namedFiles().keys()].filter((path) => !filesBefore.has(path)))
  }

  private _theirSoundsSet(op: SoundsSetOp): SoundsSetOp {
    const { sounds, before } = op.payload
    const payload = { sounds: this._theirSounds(sounds), ...(before ? { before: this._theirSounds(before) } : {}) }
    return { ...op, payload }
  }

  /** A sound the peer deleted and something here plays goes back to both: they could not know. */
  private _keepPlayedSounds(before: readonly SoundEntry[]): void {
    if (before.length === 0) return
    const kept = soundsStillPlayed(before, this.sounds(), this.soundUsages())
    if (kept.length === 0) return
    this.setSounds([...this.sounds(), ...kept])
    for (const { id, name } of kept) {
      this._events.emit('notice', { kind: 'sheet-kept', name: resolveText(name, uiLanguage(), id) })
    }
  }

  /** Collects what an edit of the peer wrote over, to say it in one message. */
  private _lost() {
    const all: Overruled[] = []
    return {
      tell: (one: Overruled) => void all.push(one),
      say: (): boolean => {
        if (all.length === 0) return false
        const { was = '', next = '' } = all.find(isAboutWords) ?? {}
        this._events.emit('notice', { kind: 'overruled', words: String(was), theirs: String(next) })
        return true
      },
    }
  }

  private _emitRecordChange(data: GameProjectData, op: RecordOp): void {
    if (op.kind === UI_SET_KIND) {
      // What holds now: an edit of ours to the same section may count more than theirs.
      const { section } = op.payload
      this._events.emit('ui-changed', { section, value: data.ui?.[section] ?? null } as UiSetPayload)
    } else if (op.kind === ENTITY_UPSERT_KIND || op.kind === ENTITY_REMOVE_KIND || op.kind === PLAYER_SET_KIND) {
      this._events.emit('entity-library-changed', { source: 'remote' })
    } else {
      this._events.emit(RECORD_EVENTS[op.kind], undefined)
    }
  }

  /**
   * Apply an inbound map CREATE (or duplicate) from a peer: write the
   * map file into this project's `maps/`, register the reference —
   * keeping the sender's id so every door that targets it still
   * resolves — persist, and notify so the host loads it live.
   * Idempotent: re-applying overwrites the same file and replaces the
   * reference by id. Does NOT re-broadcast.
   */
  applyRemoteMapCreate(payload: MapCreatePayload): boolean {
    const data = this.data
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
    try {
      assertMapPaths(mapData)
      // The copy of a map can come behind the end of a sheet it still names.
      if (mapData.spriteSets) mapData.spriteSets = mapData.spriteSets.filter((ref) => this._isListed(ref.id))
    } catch (error) {
      console.warn('[ProjectStore] Rejected peer map:', error)
      return false
    }
    if (!writeMapData(this.io, paths.project, paths.file, mapData)) {
      console.warn('[ProjectStore] Failed to write peer map:', paths.file)
      return false
    }
    const followedBy = Array.isArray(payload.followedBy) ? payload.followedBy : []
    applyMapCreate(data, { ...payload.reference, id, path: paths.referencePath }, followedBy)
    this._persistProject()
    this._readNewMap(id)
    this._events.emit('maps-changed', { added: id })
    return true
  }

  /**
   * An edit of a value beside the record: a map's name, music or mood, the
   * start map, a sheet. {@link RecordOrder} says what the value has to be, so
   * both sides end with the same one whichever edit arrived first.
   */
  private _applyRemoteValue(op: ValueOp, from?: string): void {
    const ref = valueRefOf(op)
    const loading = ref.what === 'sheet' ? this._sheetsLoading.get(ref.id) : this._mapsLoading.get(ref.id)
    if (loading) {
      void loading.then(() => this._applyRemoteValue(op, from))
      return
    }
    const now = this._valueNow(ref)
    const lost = this._lost()
    const order = this._order(from)
    const edited = order.receiveValue(now, this._theirValue(op), lost.tell)
    this._passOn(op, from)
    const next = ref.what === 'map-sheets' ? this._withoutDeleted(edited, now) : edited
    if (isSameValue(now, next)) return
    const oldPicture = op.kind === SPRITESET_UPDATE_KIND ? this._takeTheirPictures(op.payload, now, next) : null
    if (!this._putValue(ref, next)) {
      if (ref.what === 'start-map') this._tellStart()
      if (oldPicture) this._putPictureBack(ref.id, oldPicture)
      return
    }
    if (oldPicture) void this._reloadPictures(ref.id)
    if (ref.what === 'title') this._wantTitlePicture(from)
    if (!order.isOurLoss(op) || !lost.say()) this._writtenOver(op)
  }

  /**
   * The sheets of a map without those the project does not have: put on it by
   * one of the two in the moment the other deleted the sheet.
   */
  private _withoutDeleted(edited: unknown, now: unknown): unknown {
    const there = new Set((now as readonly SpriteSetReference[] | undefined)?.map(({ id }) => id))
    return (edited as readonly SpriteSetReference[]).filter(({ id }) => there.has(id) || this._isListed(id))
  }

  /** A new map is read from its file first; until then an edit of the friend, or the end of a sheet, waits. */
  private _readNewMap(id: string): void {
    if (!this.resource) return
    const reading = this.resource
      .loadMap(id)
      .catch(() => {})
      .then(() => {
        if (this._mapsLoading.get(id) === reading) this._mapsLoading.delete(id)
      })
    this._mapsLoading.set(id, reading)
  }

  /**
   * When the start map goes, the game starts on the first one there is, and
   * that need not be the same map on both sides. The host says which it is.
   */
  private _tellStart(): void {
    const start = this.startMapId()
    if (start && this._session && !this._session.isGuest) broadcastStartupSet(this._out, start)
  }

  /**
   * The friend saw what was written here and wrote over it. Who wrote it first
   * has left the field, so this says it, with the way back.
   */
  private _writtenOver(op: RecordOp | ValueOp): void {
    const over = op.over && this._counts(op) ? writtenOver(op) : null
    if (!over) return
    // What was there before comes from the friend's app too.
    const back = isValueOp(over.back)
      ? this._theirValue(over.back)
      : over.back.kind === SOUNDS_SET_KIND
        ? this._theirSoundsSet(over.back)
        : over.back
    this._sayWrittenOver(
      over.changes,
      (words) => this._written.has(words),
      () => this._takeBack(back),
    )
  }

  private _mapWrittenOver(mapId: string, command: Command): void {
    const over = writtenOverOnMap(command)
    if (!over) return
    this._sayWrittenOver(
      over.changes,
      (words) => this._session?.wroteOnMap?.(words) ?? false,
      () => this._asWritingOver(() => editMap(this._mapEditPorts(), mapId, () => over.back)),
    )
  }

  private _sayWrittenOver(
    changes: readonly Overruled[],
    isOurs: (words: string) => boolean,
    takeMine: () => void,
  ): void {
    const lost = changes.find((change) => isAboutWords(change) && isOurs(String(change.was)))
    if (!lost) return
    const { was, next = '' } = lost
    this._events.emit('notice', { kind: 'overruled', words: String(was), theirs: String(next), takeMine })
  }

  /** Whether the friend's edit is what holds here now. A later one of ours may have been on its way. */
  private _counts(op: RecordOp | ValueOp): boolean {
    const data = this.data
    if (!data) return false
    if (isValueOp(op)) {
      const now = this._valueNow(valueRefOf(op))
      return isSameValue(now, editedValue(now, this._theirValue(op)))
    }
    const theirs = copyRecord(data) as GameProjectData
    applyRecordOp(theirs, op)
    return projectDigest(theirs) === projectDigest(data)
  }

  /** The friend removed what was changed here before they could see it. */
  private _sayRemoved({ what, changes }: LostEdit): void {
    // The other way round, `was` is what was written here.
    const words = changes
      .flatMap(({ before, after }) => differences(this._asSeen(after), this._asSeen(before ?? withoutOwnWords(after))))
      .filter(isAboutWords)
      .map(({ was }) => String(was))
    this._events.emit('notice', {
      kind: 'removed-under',
      name: this._nameOf(what),
      words: [...new Set(words)].join('\n'),
    })
  }

  /** A thing of a map as its page shows it: what it has of its own, over what its kind says. */
  private _asSeen(what: unknown): unknown {
    return isPlacement(what) ? (resolvePlacementDefinition(what, this.entities()) ?? what) : what
  }

  /** What a person calls a record, or a thing, zone or layer of a map. */
  private _nameOf(what: unknown): string {
    const { name, title } = this._asSeen(what) as { name?: LocalizedText; title?: LocalizedText }
    const { default: locale } = effectiveLanguages(this.data?.languages)
    return resolveText(name ?? title, locale, locale)
  }

  /** Do an edit that puts words back, here and at the friend's, who hears of it in turn. */
  private _takeBack(back: RecordOp | ValueOp): void {
    const data = this.data
    if (!data) return
    let { kind, payload } = back
    if (isValueOp(back)) {
      const ref = valueRefOf(back)
      const now = this._valueNow(ref)
      const next = editedValue(now, back)
      if (!this._putValue(ref, next)) return
      payload = withPayloadValue(back, now, next).payload
    } else {
      applyRecordOp(data, back)
      this._persistProject()
      this._emitRecordChange(data, back)
    }
    this._asWritingOver(() => {
      this._out?.sendProjectOp(({ peerId, seq }) => ({ kind, payload, peerId, seq }) as ProjectOp)
    })
  }

  private _asWritingOver(edit: () => void): void {
    const before = this.isWritingOver
    this.isWritingOver = () => true
    try {
      edit()
    } finally {
      this.isWritingOver = before
    }
  }

  /** What the peer sends of a sheet names no file of ours that it was not given. */
  private _theirValue(op: ValueOp): ValueOp {
    if (op.kind === TITLE_SET_KIND) {
      const { title, before } = op.payload
      return { ...op, payload: { ...(before === undefined ? {} : { before }), title: this._theirTitle(title) } }
    }
    if (op.kind !== SPRITESET_UPDATE_KIND) return op
    const { data, before } = op.payload
    const payload = { data: this._theirSheet(data), ...(before ? { before: this._theirSheet(before) } : {}) }
    return { ...op, payload }
  }

  private _theirTitle(title: TitleConfig | null): TitleConfig | null {
    const stored = storedTitle(title)
    return this._isNotTheirs(stored?.image?.path) ? storedTitle({ skip: stored?.skip }) : stored
  }

  private _valueNow({ what, id }: ValueRef): unknown {
    switch (what) {
      case 'map-name':
        return this._mapName(id)
      case 'map-music':
        return this.mapMusic(id)
      case 'map-mood':
        return this.mapMood(id)
      case 'map-sheets':
        return this.resource?.maps.get(id)?.mapData?.spriteSets
      case 'start-map':
        return this.startMapId()
      case 'title':
        return this.title()
      case 'sheet':
        return this.resource?.spriteSets.get(id)?.data
    }
  }

  /** Answers whether it was stored: what a peer sends may be nothing the file takes. */
  private _putValue({ what, id }: ValueRef, value: unknown): boolean {
    switch (what) {
      case 'map-name':
        return this._putMapName(id, value as MapName)
      case 'map-music':
        return this._putMapMusic(id, value as MapMusic | null)
      case 'map-mood':
        return this._putMapMood(id, value as MapMood | null)
      case 'map-sheets':
        return this._putMapSheets(id, value as SpriteSetReference[])
      case 'start-map':
        return this._putStartMap(value as string)
      case 'title':
        return this._putTitle(value as TitleConfig | null)
      case 'sheet':
        return this._putTheirSheet(id, value as SpriteSetData)
    }
  }

  private _mapName(mapId: string): Named | undefined {
    const reference = this.data?.maps?.find(({ id }) => id === mapId)
    // The project file may leave the name to the map.
    const name = reference && (reference.name ?? this.mapDatas().find(({ id }) => id === mapId)?.name)
    return reference && { name, ...(reference.names && { names: reference.names }) }
  }

  /** The reference and the map itself both carry the name. */
  private _putMapName(mapId: string, { name, names }: MapName): boolean {
    const data = this.data
    if (typeof name !== 'string' || (names !== undefined && (!isLocalizedText(names) || typeof names === 'string')))
      return false
    if (!data?.maps?.some(({ id }) => id === mapId)) return false
    // The file of the map holds the one string alone.
    const isInMapFile = this.mapDatas().some((map) => map.id === mapId && map.name !== name)
    const renamed = applyMapRename(data, this.mapDatas(), { mapId, name, names })
    if (renamed && isInMapFile) this._persistMap(renamed)
    this._persistProject()
    this._events.emit('maps-changed', { renamed: mapId })
    // One that is still being read has the old name in its file.
    void this._mapsLoading.get(mapId)?.then(() => {
      const now = this._mapName(mapId)
      if (this.data === data && now?.name) this._putMapName(mapId, now as MapName)
    })
    return true
  }

  private _putMapMusic(mapId: string, music: MapMusic | null): boolean {
    const patched = applyMapMusicSet(this.mapDatas(), { mapId, music })
    if (!patched) return false
    this._persistMap(patched)
    this._events.emit('map-music-changed', { mapId })
    return true
  }

  private _putMapMood(mapId: string, mood: MapMood | null): boolean {
    const patched = applyMapMoodSet(this.mapDatas(), { mapId, mood })
    if (!patched) return false
    this._persistMap(patched)
    this._events.emit('map-mood-changed', { mapId })
    return true
  }

  private _putStartMap(mapId: string): boolean {
    if (!this.data || !applyStartupSet(this.data, mapId)) return false
    this._persistProject()
    this._events.emit('maps-changed', { startupChanged: true })
    return true
  }

  private _putTitle(title: TitleConfig | null): boolean {
    if (!this.data || !applyTitleSet(this.data, title)) return false
    this._persistProject()
    this._events.emit('maps-changed', { startupChanged: true })
    return true
  }

  /** The friend's picture is a file of its own, which is not here yet. */
  private _wantTitlePicture(from?: string): void {
    const picture = this.title()?.image?.path
    if (picture) this._filesOf(from)?.want([picture])
  }

  /**
   * Shallow-merge the patch onto the matching map's `editorData`.
   * Map-file persistence + atlas refresh belong to the host (the owner
   * of map IO) — hand it the patched map's id.
   */
  private _applyRemoteMapEditorData(payload: MapEditorDataOp['payload']): void {
    const maps = this.resource?.maps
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
    if (isSameValue(before, music) || !this._putMapMusic(mapId, music)) return false
    broadcastMapMusic(this._out, mapId, music, before)
    return true
  }

  /** The music a map plays now, or `null`. */
  mapMusic(mapId: string): MapMusic | null {
    return this.mapDatas().find((m) => m.id === mapId)?.music ?? null
  }

  /**
   * Set the mood of a map, or put it back into full light with `null`: patch
   * the live map data, persist the map file, broadcast and notify. Returns
   * false for an unknown map or no change.
   */
  setMapMood(mapId: string, mood: MapMood | null): boolean {
    const before = this.mapMood(mapId)
    if (before === mood || !this._putMapMood(mapId, mood)) return false
    broadcastMapMood(this._out, mapId, mood, before)
    return true
  }

  /** The mood a map has, or `null`. It may be one this build does not know. */
  mapMood(mapId: string): MapMood | null {
    return this.mapDatas().find((m) => m.id === mapId)?.mood ?? null
  }

  /** The sheets a map draws from. One that is still on its way from a peer joins the map when it is here. */
  private _putMapSheets(mapId: string, spriteSets: readonly SpriteSetReference[]): boolean {
    const map = this.resource?.maps.get(mapId)
    const were = map?.mapData?.spriteSets ?? []
    const patched = applyMapSpriteSetsSet(this.mapDatas(), { mapId, spriteSets })
    if (!map || !patched) return false
    for (const { id } of were) if (!patched.spriteSets.some((ref) => ref.id === id)) map.dropSpriteSet(id)
    map.takeSpriteSets()
    this._persistMap(patched)
    this._events.emit('sprite-sets-changed', {})
    return true
  }

  /**
   * A peer deleted a sheet nothing drew with on their side. Whoever draws with
   * it by now keeps it and sends it back, so both have it, whichever came
   * first. Idempotent. Answers whether it is gone.
   */
  private _applyRemoteSpriteSetRemove(id: string): boolean {
    if (!this._isListed(id)) return false
    if (!isUsed(this.sheetUsers(id))) {
      this._events.emit('notice', { kind: 'sheet-deleted', name: this._sheetName(id), spriteSetId: id })
      this._dropSpriteSet(id)
      return true
    }
    this._sendSpriteSetBack(id)
    this._events.emit('notice', { kind: 'sheet-kept', name: this._sheetName(id) })
    return false
  }

  private _sendSpriteSetBack(id: string): void {
    const paths = this._spriteSetPaths(id)
    const bytes = paths && this.io.readBinary(paths.image)
    const data = this.resource?.spriteSets.get(id)?.data
    if (data && bytes) broadcastSpriteSetAdd(this._session, { ...data, id }, GLib.base64_encode(asPng(bytes)))
    // Their maps lost the sheet's name with it.
    for (const { id: mapId, spriteSets = [] } of this.mapDatas()) {
      const without = spriteSets.filter((ref) => ref.id !== id)
      if (without.length < spriteSets.length) broadcastMapSpriteSets(this._out, mapId, spriteSets, without)
    }
  }

  private _sheetName(id: string): string {
    return spriteSetLabel(id, this.resource?.spriteSets.get(id)?.data)
  }

  /**
   * Apply an inbound sprite-set import from a peer: write the image +
   * descriptor into this project's `spritesets/`, register the
   * reference (keeping the sender's id so characters that reference it
   * still resolve), load it live, persist, and notify. Idempotent —
   * re-applying overwrites the same files + replaces the ref by id.
   */
  applyRemoteSpriteSetAdd(payload: SpriteSetAddPayload, from?: string): boolean {
    const resource = this.resource
    if (!resource?.data) return false
    const id = payload.data.id
    // SECURITY: `id` is peer-supplied and feeds filesystem paths. The
    // path builder is gated on `isPlainFilename` so a malicious peer
    // can't escape `spritesets/` (path traversal). We also DERIVE the
    // image filename from the validated id rather than trusting the
    // peer's `image.path`, and normalise the descriptor to match — so
    // the only peer string that touches the FS is the vetted id.
    const paths = this._spriteSetPaths(id)
    // `http:a.example?x` is one plain segment, and an address once `.png` is behind it.
    if (!paths || !isProjectRelativePath(paths.imageFile)) {
      console.warn('[ProjectStore] Rejected peer sprite-set with unsafe id:', id)
      return false
    }
    const picture = receivedFile(paths.imageFile, 'picture', payload.imageBase64)
    if (!picture) {
      console.warn('[ProjectStore] Left out the picture of a sprite set from a peer:', id)
      this._events.emit('notice', { kind: 'files-left-out', names: [payload.data.name || id] })
    } else if (!this.io.writeBinary(paths.image, picture)) {
      console.warn('[ProjectStore] Failed to write peer sprite-set image:', paths.image)
      return false
    }
    writeSpriteSetDescriptor(this.io, paths.descriptor, withImagePath(this._theirSheet(payload.data), paths.imageFile))
    // gid space is per-peer; the sender's value may collide with ours, so we
    // assign our own. On re-apply REUSE the existing firstGid — recomputing
    // would shift it (once the set's sprites are loaded `_nextFirstGid` counts
    // this set too), breaking the documented idempotency and the tile-id space.
    const existingRef = resource.data.spriteSets.find((r) => r.id === id)
    const firstGid = typeof existingRef?.firstGid === 'number' ? existingRef.firstGid : this._nextFirstGid()
    applySpriteSetReference(resource.data, {
      id,
      path: `./spritesets/${id}.json`,
      type: 'spriteset',
      firstGid,
    })
    this._persistProject()
    void (async () => {
      const loading = this._loadSpriteSetLive(paths.descriptor, id, 'Peer')
      this._sheetsLoading.set(id, loading)
      await loading
      if (this._sheetsLoading.get(id) === loading) this._sheetsLoading.delete(id)
      this._events.emit('sprite-sets-changed', { spriteSetId: id })
      const licence = licenceFileOf(`spritesets/${id}.json`, payload.data)
      if (licence) this._filesOf(from)?.want([licence])
      if (this._deletedSheets.delete(id))
        this._events.emit('notice', { kind: 'sheet-back', name: payload.data.name || id })
    })()
    return true
  }

  /**
   * Put the pictures a peer added into our picture of the sheet, before the
   * descriptor names them. Answers what the picture was when it is another one now.
   */
  private _takeTheirPictures(
    { pictures = [] }: { pictures?: readonly NewSheetPicture[] },
    now: unknown,
    next: unknown,
  ): Uint8Array | null {
    const [from, to] = [now, next] as [SpriteSetData | undefined, SpriteSetData]
    if (!from) return null
    const isSameGrid = from.rows === to.rows && from.spriteWidth === to.spriteWidth
    if (pictures.length === 0 && isSameGrid) return null
    const places = new Set(to.sprites.map(({ id }) => id))
    const added = pictures.flatMap(({ id, imageBase64 }) => {
      const png = places.has(id) ? receivedFile('picture.png', 'picture', imageBase64) : null
      return png ? [{ id, png }] : []
    })
    const old = this._regrow(from.id, from, to, added)
    if (!old || added.length < pictures.length) {
      this._events.emit('notice', { kind: 'files-left-out', names: [from.name || from.id] })
    }
    // One that cannot be read must not shift the others: the cells may be wider now.
    return old ?? this._regrow(from.id, from, to, [])
  }

  /** Write the picture of a sheet anew, for the cells of `to` and with `pictures` in it. Answers what it was, `null` when nothing was written. */
  private _regrow(
    id: string,
    from: SpriteSetData,
    to: SpriteSetData,
    pictures: readonly NewPicture[],
  ): Uint8Array | null {
    const paths = this._spriteSetPaths(id)
    const image = paths && this.io.readBinary(paths.image)
    const grown = image && this.io.regrownSheet(image, from, to, pictures)
    return grown && this.io.writeBinary(paths.image, grown) ? image : null
  }

  /** The descriptor was not stored: the picture has to fit the one that stays. */
  private _putPictureBack(id: string, image: Uint8Array): void {
    const paths = this._spriteSetPaths(id)
    if (paths) this.io.writeBinary(paths.image, image)
  }

  /** The file of a sheet has more pictures: read it again, and tell everybody who draws from it. */
  private async _reloadPictures(id: string): Promise<void> {
    const sheet = this.resource?.spriteSets.get(id)
    if (!sheet?.data) return
    try {
      await sheet.takePictures(sheet.data)
    } catch (error) {
      console.warn('[ProjectStore] The picture of a sheet cannot be read again:', error)
    }
    this._events.emit('sprite-sets-changed', { spriteSetId: id })
  }

  /**
   * Store the descriptor a peer's edit makes and tell everybody who draws from
   * the sheet. Rides {@link _commitSpriteSet}, so one this project cannot
   * serialise or write leaves ours untouched.
   */
  private _putTheirSheet(id: string, data: SpriteSetData): boolean {
    if (!isPlainFilename(id) || !this._commitSpriteSet(id, () => data)) return false
    this._events.emit('tile-properties-changed', { spriteSetId: id })
    this._events.emit('terrains-changed', { spriteSetId: id })
    this._events.emit('sprite-sets-changed', { spriteSetId: id })
    return true
  }

  // ────────────────────────────────────────────────────────────
  // Sprite-set CRUD
  // ────────────────────────────────────────────────────────────

  /**
   * Import a sprite set into the project: finalise a unique id + a
   * non-overlapping `firstGid`, copy the source image into
   * `spritesets/<id>.png`, write `spritesets/<id>.json`, register the
   * reference in `game-project.json`, and load it into the live
   * resource map so it's usable without reopening the project. Returns
   * the new set as a {@link SpriteSetChoice} for the character dialog to
   * select, or `null` if the copy/write failed. Broadcasts the set to
   * peers (chunked — carries the image bytes). `quiet` leaves it to the
   * caller to say how it went. `isPack` keeps the id: a pack is found by it,
   * and two people who add the same one add the same thing. `isShown`: what
   * becomes of it is on screen at once, so only a failure is told.
   */
  async importSpriteSet(
    { data, sourcePath, image }: SpriteSetImportResult,
    { quiet = false, isPack = false, isShown = false }: { quiet?: boolean; isPack?: boolean; isShown?: boolean } = {},
  ): Promise<SpriteSetChoice | null> {
    const notify = (notice: ProjectStoreNotice) => {
      if (!quiet) this._events.emit('notice', notice)
    }
    const resource = this.resource
    if (!resource?.data) return null
    const taken = isPack ? resource.spriteSets.keys() : this._namedSheets(resource)
    const id = uniqueIdFrom(data.id, new Set(taken), 'item', isPack ? undefined : this.idMark())
    const paths = spriteSetPaths(resource.path, id)
    const finalData = buildImportedSpriteSetData(data, id, paths.imageFile)
    const licence = licenceFileOf(`spritesets/${id}.json`, finalData)
    if (licence) this._mayGive.add(licence)

    const isThere = image ? this.io.writeBinary(paths.image, image) : this.io.copy(sourcePath, paths.image)
    if (!isThere) {
      notify({ kind: 'image-copy-failed' })
      return null
    }
    if (!writeSpriteSetDescriptor(this.io, paths.descriptor, finalData)) {
      notify({ kind: 'sprite-set-save-failed' })
      return null
    }

    resource.data.spriteSets.push({
      id,
      path: `./spritesets/${id}.json`,
      type: 'spriteset',
      firstGid: this._nextFirstGid(),
    })
    this._persistProject()
    await this._loadSpriteSetLive(paths.descriptor, id, 'Imported')
    // Sync to peers (chunked — carries the image bytes). Best-effort:
    // a read failure just means peers won't get this set live.
    if (this._session) {
      const bytes = this.io.readBinary(paths.image)
      if (bytes) broadcastSpriteSetAdd(this._session, finalData, GLib.base64_encode(asPng(bytes)))
    }
    this._events.emit('sprite-sets-changed', { spriteSetId: id })
    if (!isShown)
      notify({
        kind: 'sprite-set-imported',
        name: finalData.name,
        tilesetId: finalData.kind === 'character' ? null : id,
      })
    return { id, name: finalData.name }
  }

  /**
   * Put more pictures on a sheet, with the edit that shows them: one step for
   * who does it, and one op for the friend. `edit` gets the numbers they have
   * now by those they came with. Answers these numbers, `null` when nothing
   * was stored.
   */
  async addPictures(
    spriteSetId: string,
    pictures: readonly NewPicture[],
    edit: (draft: SpriteSetData, ids: ReadonlyMap<number, number>) => boolean | void,
  ): Promise<readonly number[] | null> {
    const before = this.resource?.spriteSets.get(spriteSetId)?.data
    if (!before) return null
    const ids = freePictureIds(before, pictures.length, this._session?.pictureTurn ?? null)
    const width = Math.max(...pictures.map(({ png }) => pngSize(png)?.width ?? 0))
    const next = draftSpriteSetData(grownSheet(before, ids, width))
    if (edit(next, new Map(pictures.map(({ id }, i) => [id, ids[i]]))) === false) return null
    const added = pictures.map(({ png }, i) => ({ id: ids[i], png }))
    const oldPicture = this._regrow(spriteSetId, before, next, added)
    if (!oldPicture) {
      this._events.emit('notice', { kind: 'image-copy-failed' })
      return null
    }
    if (!this._commitSpriteSet(spriteSetId, () => next)) {
      this._putPictureBack(spriteSetId, oldPicture)
      return null
    }
    const sent = added.map(({ id, png }) => ({ id, imageBase64: bytesToBase64(png) }))
    broadcastSpriteSetUpdate(this._out, spriteSetId, { data: next, before, pictures: sent })
    await this._reloadPictures(spriteSetId)
    return ids
  }

  /** The sheets there are, and the ones whose file is missing: those come back, and are not another picture then. */
  private _namedSheets(resource: GameProjectResource): string[] {
    const listed = [resource.data, ...this.mapDatas()].flatMap(
      ({ spriteSets }) => spriteSets?.map(({ id }) => id) ?? [],
    )
    return [...resource.spriteSets.keys(), ...listed]
  }

  /**
   * Put a starter pack on the open map: copy it into the project when it
   * is not there yet (the ordinary chunked sprite-set add, so peers get
   * it too), write its credit, and add the set to the map `mapId`.
   *
   * Idempotent — every step checks before it writes, so a second call
   * changes nothing and a pack the project already holds (the
   * `blank-starter` one) is only attached. Returns the set's id, or `null`
   * when the copy failed.
   *
   * The map's reference is persisted and broadcast whole
   * (`map.spritesets.set`), so peers converge on the same map JSON.
   */
  async addStarterPack(
    pack: StarterPack,
    descriptorPath: string,
    mapId: string | null,
    options: { quiet?: boolean } = {},
  ): Promise<{ spriteSetId: string } | null> {
    const resource = this.resource
    if (!resource?.data) return null
    let spriteSetId = pack.id
    if (!resource.data.spriteSets.some((s) => s.id === pack.id)) {
      const data = this._readSpriteSetFile(descriptorPath)
      if (!data) return null
      const sourcePath = GLib.build_filenamev([GLib.path_get_dirname(descriptorPath), data.image?.path ?? ''])
      // Before the set is sent: whoever gets it asks for the licence at once.
      this._copyLicenseFile(descriptorPath, data, pack.id)
      const imported = await this.importSpriteSet(
        { data: { ...data, id: pack.id }, sourcePath },
        { ...options, isPack: true },
      )
      if (!imported) return null
      spriteSetId = imported.id
    }
    const credits = mergePackCredit(this.credits(), pack.credit)
    if (credits !== this.credits()) this.setCredits(credits)

    if (mapId) this._attachToMap(mapId, spriteSetId)
    return { spriteSetId }
  }

  /**
   * Give the map `mapId` the sheets a copied piece draws from. At once, because
   * the piece is laid right after. A sheet that is no longer in the project, or
   * whose picture did not load, is left out: its tiles would show nothing.
   */
  attachSheets(mapId: string, spriteSetIds: readonly string[]): void {
    const resource = this.resource
    const listed = new Set(resource?.data?.spriteSets?.map(({ id }) => id))
    for (const id of spriteSetIds) {
      if (listed.has(id) && resource?.spriteSets.has(id)) this._attachToMap(mapId, id)
    }
  }

  /**
   * Put one sheet of the project on a map, and say how to take it off again.
   * That holds as long as no tile of it lies there, whoever laid it. `null`
   * when there is nothing to add, or nothing to add it to.
   */
  putSheetOnMap(mapId: string, spriteSetId: string): UndoOffer | null {
    if (this.isSheetOnMap(mapId, spriteSetId)) return null
    this.attachSheets(mapId, [spriteSetId])
    if (!this.isSheetOnMap(mapId, spriteSetId)) return null
    return {
      left: () => this.isSheetOnMap(mapId, spriteSetId) && this._countTilesOf(mapId, spriteSetId) === 0,
      undo: () => this._detachFromMap(mapId, spriteSetId),
    }
  }

  /** The sheets of a map, with how many tiles of each lie there at this moment. */
  sheetsOfMap(mapId: string): MapSheet[] {
    const map = this.resource?.maps.get(mapId)?.mapData
    return this.resource && map ? sheetsOfMap(this.resource, map, (id) => this._countTilesOf(mapId, id)) : []
  }

  /**
   * Take a sheet off a map that has no tile of it; the game keeps it. `null`
   * when it stays, because something of it lies there.
   */
  takeSheetOffMap(mapId: string, spriteSetId: string): UndoOffer | null {
    const sheet = this.sheetsOfMap(mapId).find(({ id }) => id === spriteSetId)
    if (!sheet || sheet.tiles > 0 || sheet.isFloor) return null
    this._detachFromMap(mapId, spriteSetId)
    return {
      left: () => this._isListed(spriteSetId) && !this.isSheetOnMap(mapId, spriteSetId),
      undo: () => this.attachSheets(mapId, [spriteSetId]),
    }
  }

  isSheetOnMap(mapId: string, spriteSetId: string): boolean {
    return this._sheetsOfMap(mapId).some(({ id }) => id === spriteSetId)
  }

  /** The engine has a map object of its own, and a stroke is in ours only once the map is saved. */
  private _countTilesOf(mapId: string, spriteSetId: string): number {
    const engine = this.liveEngine()
    const live = engine?.gameProjectResource?.getMapResource(mapId)
    const maps = live && engine.currentMapId === mapId ? [live] : [live, this.resource?.maps.get(mapId)]
    return Math.max(...maps.map((map) => map?.tilesOf(spriteSetId).length ?? 0))
  }

  private _sheetsOfMap(mapId: string): readonly SpriteSetReference[] {
    return this.resource?.maps.get(mapId)?.mapData?.spriteSets ?? []
  }

  private _detachFromMap(mapId: string, spriteSetId: string): void {
    this._setMapSheets(mapId, (refs) => refs.filter(({ id }) => id !== spriteSetId))
  }

  private _attachToMap(mapId: string, spriteSetId: string): void {
    const firstGid = firstGidOfAdded(spriteSetId, this._sheetsOfMap(mapId), (id) => this._gidSpan(id))
    this._setMapSheets(mapId, (refs) => attachSpriteSetReference(refs, mapReferenceForSpriteSet(spriteSetId, firstGid)))
  }

  private _setMapSheets(
    mapId: string,
    change: (refs: readonly SpriteSetReference[]) => readonly SpriteSetReference[],
  ): void {
    const before = this._sheetsOfMap(mapId)
    const next = change(before)
    if (next === before || !this._putMapSheets(mapId, next)) return
    broadcastMapSpriteSets(this._out, mapId, next, before)
  }

  private _readSpriteSetFile(path: string): SpriteSetData | null {
    try {
      const [ok, bytes] = GLib.file_get_contents(path)
      return ok ? (JSON.parse(new TextDecoder().decode(bytes)) as SpriteSetData) : null
    } catch (err) {
      console.warn('[ProjectStore] Could not read the starter pack descriptor:', err)
      return null
    }
  }

  /**
   * The descriptor names its licence file (`properties.licenseFile`); the
   * copy in the project carries it along, so the licence travels with the art.
   */
  private _copyLicenseFile(descriptorPath: string, data: SpriteSetData, id: string): void {
    const file = data.properties?.licenseFile
    const paths = this._spriteSetPaths(id)
    if (typeof file !== 'string' || !isPlainFilename(file) || !paths) return
    const from = GLib.build_filenamev([GLib.path_get_dirname(descriptorPath), file])
    this.io.copy(from, GLib.build_filenamev([GLib.path_get_dirname(paths.descriptor), file]))
  }

  /** Who draws with the sheet, with what is painted on the open map at this moment. */
  sheetUsers(id: string): SheetUsers {
    const engine = this.liveEngine()
    if (engine?.currentMapId) engine.releaseMap(engine.currentMapId)
    return sheetUsers(id, this.data ?? {}, this.mapDatas())
  }

  /**
   * Delete a sprite set from the project, with its files, and tell peers.
   * One that something draws with is REFUSED, like an item in use: its cells
   * would be empty for good. `null` when nothing was deleted. Built-in sets
   * (`built-in:*`, which have no project files) are guarded by the caller —
   * the Sheets view never offers a delete affordance for them.
   */
  deleteSpriteSet(id: string): UndoOffer | null {
    if (!this._isListed(id) || isUsed(this.sheetUsers(id))) return null
    const resource = this.resource
    const paths = this._spriteSetPaths(id)
    const image = paths && this.io.readBinary(paths.image)
    const data = resource?.spriteSets.get(id)?.data
    const onMaps = this.mapDatas().flatMap((map) => (map.spriteSets?.some((ref) => ref.id === id) ? [map.id] : []))
    this._dropSpriteSet(id)
    this._deletedSheets.add(id)
    broadcastSpriteSetRemove(this._out, id)
    return {
      // Without its picture there is no way back.
      left: () => data !== undefined && !!image && this.resource === resource && !this._isListed(id),
      undo: () => {
        if (data && image) void this._bringSheetBack({ ...data, id }, image, onMaps)
      },
    }
  }

  private async _bringSheetBack(data: SpriteSetData, image: Uint8Array, onMaps: readonly string[]): Promise<void> {
    const { id } = data
    const resource = this.resource
    const paths = this._spriteSetPaths(id)
    if (!resource || !paths) return
    if (!this.io.writeBinary(paths.image, image) || !writeSpriteSetDescriptor(this.io, paths.descriptor, data)) {
      this._events.emit('notice', { kind: 'sprite-set-save-failed' })
      return
    }
    this._deletedSheets.delete(id)
    resource.data.spriteSets.push({
      id,
      path: `./spritesets/${id}.json`,
      type: 'spriteset',
      firstGid: this._nextFirstGid(),
    })
    this._persistProject()
    broadcastSpriteSetAdd(this._session, data, GLib.base64_encode(asPng(image)))
    await this._loadSpriteSetLive(paths.descriptor, id, 'Imported')
    if (resource !== this.resource || !this._isListed(id)) return
    for (const mapId of onMaps) if (resource.maps.has(mapId)) this._attachToMap(mapId, id)
    this._events.emit('sprite-sets-changed', { spriteSetId: id })
  }

  /** The sheets deleted here. A friend who draws with one sends it back, and that has to be said. */
  private readonly _deletedSheets = new Set<string>()

  private _isListed(id: string): boolean {
    return this.data?.spriteSets?.some((ref) => ref.id === id) ?? false
  }

  /** Take out a sheet nothing draws with: its files, and its name in the project and on every map. */
  private _dropSpriteSet(id: string): void {
    const resource = this.resource
    if (!resource) return
    this._removeSpriteSetFiles(id)
    applySpriteSetRemove(resource.data, id)
    resource.spriteSets.delete(id)
    this._persistProject()
    const takeOff = (mapId: string) => {
      const map = resource.maps.get(mapId)
      const { mapData } = map ?? {}
      if (!map || !mapData?.spriteSets?.some((ref) => ref.id === id)) return
      // A map that still names it asks for its file the next time the game opens.
      mapData.spriteSets = mapData.spriteSets.filter((ref) => ref.id !== id)
      map.dropSpriteSet(id)
      this._persistMap(mapData)
    }
    for (const mapId of resource.maps.keys()) takeOff(mapId)
    for (const [mapId, reading] of this._mapsLoading) void reading.then(() => this._isListed(id) || takeOff(mapId))
    this._events.emit('sprite-sets-changed', { spriteSetId: id })
  }

  /**
   * Rename a sprite set's display name (the `name` in its
   * `spritesets/<id>.json`). Works for both a character sheet and a
   * world tileset — the single owner of the file write + collab
   * broadcast. Persists, broadcasts a descriptor update so peers rename
   * too, and notifies so every view re-hydrates. No-op on a blank name,
   * an unchanged name, an unknown id, or a failed write.
   */
  renameSpriteSet(id: string, name: string): void {
    const trimmed = name.trim()
    if (!trimmed) return
    const renamed = this._editSpriteSet(id, (current) =>
      current.name === trimmed ? null : { ...current, name: trimmed },
    )
    if (!renamed) return
    this._events.emit('sprite-sets-changed', { spriteSetId: id })
  }

  /**
   * Rewrite the project's `spriteSets[]` reference order to match
   * `orderedIds` (the Sheets gallery's display order after a drag).
   * References whose id isn't in the list keep their relative order at
   * the end (stable). Persists + notifies. **Local + cosmetic — NOT
   * broadcast over collab**: order carries no editing state, so a
   * peer's gallery order is independent (new joiners still get the
   * host's order via the project snapshot). No-op when the order is
   * already current.
   */
  reorderSpriteSets(orderedIds: string[]): void {
    const data = this.data
    if (!data?.spriteSets) return
    const sorted = orderSpriteSetReferences(data.spriteSets, orderedIds)
    if (!sorted) return
    data.spriteSets = sorted
    this._persistProject()
    this._events.emit('sprite-sets-changed', {})
  }

  /**
   * Apply a closure to a DRAFT of a sprite set's descriptor data, then
   * persist the descriptor JSON + broadcast
   * `__project/spriteset.update` so peers pick the change up. The
   * one write+broadcast path for descriptor content edits (animations).
   * Deliberately does NOT emit `sprite-sets-changed` — the initiating
   * lens refreshes itself; the set LIST didn't change.
   *
   * `mutator` receives a detached copy and returns `false` to REJECT the
   * edit. A rejected edit persists nothing and broadcasts nothing — a
   * local no-op must never ship a full-sheet upsert that clobbers a
   * peer's concurrent edit with stale data. Returns whether the
   * descriptor actually changed (`false` for an unknown id, a rejected
   * mutation, or a failed write).
   */
  // biome-ignore lint/suspicious/noConfusingVoidType: the everyday mutator is a void-returning block (`(d) => { d.name = x }`), which `boolean | undefined` would reject; only an explicit `false` means "rejected"
  mutateSpriteSetData(spriteSetId: string, mutator: (data: SpriteSetData) => boolean | void): boolean {
    return this._editSpriteSet(spriteSetId, (current) => {
      const draft = draftSpriteSetData(current)
      return mutator(draft) === false ? null : draft
    })
  }

  /** Say how tall the pictures of a sheet stand in the game, in map pixels. */
  setWorldHeight(spriteSetId: string, worldHeight: number): boolean {
    const changed = this.mutateSpriteSetData(spriteSetId, (data) => {
      if (data.worldHeight === worldHeight) return false
      data.worldHeight = worldHeight
    })
    if (changed) this._events.emit('sprite-sets-changed', { spriteSetId })
    return changed
  }

  /**
   * Define a terrain brush on a sprite set, or replace the one that
   * already carries `terrain.id` (TERRAIN.md §5) — persist, broadcast
   * and `terrains-changed`.
   *
   * Replace-by-id rather than add-or-fail, because the definition
   * dialog reopens on an existing brush to fix a frame: the second save
   * is the same brush, not a second one.
   *
   * Rejected (`false`, nothing written) when the id is unusable or the
   * table is empty. An empty table is the case worth naming: it would
   * put a chip on the Ground row that paints nothing at all, and the
   * only way to find out would be to try it.
   *
   * `tiles` is what saving the brush says about its tiles (walkable, and
   * "What is it?"). It goes into the same write, so one Save costs one
   * persist and peers get one update with the brush and its tiles.
   */
  setTerrain(spriteSetId: string, terrain: TerrainData, tiles?: TerrainTileWrite): boolean {
    const id = terrain.id?.trim()
    if (!id || Object.keys(terrain.tiles ?? {}).length === 0) return false
    const written: TerrainData = { ...terrain, id }
    const changed = this.mutateSpriteSetData(spriteSetId, (data) => {
      const terrains = data.terrains ?? []
      const at = terrains.findIndex((existing) => existing.id === id)
      data.terrains = at < 0 ? [...terrains, written] : terrains.map((existing, i) => (i === at ? written : existing))
      if (tiles) writeTerrainTiles(data, tiles)
    })
    if (!changed) return false
    this._events.emit('terrains-changed', { spriteSetId })
    if (tiles) this._events.emit('tile-properties-changed', { spriteSetId })
    return true
  }

  /**
   * Drop a terrain brush from a sprite set — `false` when the set has no
   * such brush, so a double-confirm writes the descriptor once.
   *
   * The maps keep their pictures: a cell "is Path" because of the sprite
   * sitting in it (§3.2), so removing the brush removes the way to paint
   * more of it, never the painted tiles. The last brush takes `terrains`
   * with it rather than leaving `[]`, which keeps a sheet that has none
   * indistinguishable from one that never had any.
   */
  removeTerrain(spriteSetId: string, terrainId: string): boolean {
    const changed = this.mutateSpriteSetData(spriteSetId, (data) => {
      const terrains = data.terrains ?? []
      const kept = terrains.filter((existing) => existing.id !== terrainId)
      if (kept.length === terrains.length) return false
      if (kept.length === 0) data.terrains = undefined
      else data.terrains = kept
    })
    if (!changed) return false
    this._events.emit('terrains-changed', { spriteSetId })
    return true
  }

  /**
   * Set a tile's collision from a pictogram preset — the sprite-set
   * `solid` flag plus the preset's shapes (persist + broadcast + notify
   * collision).
   *
   * An unknown preset name and `custom` are both ignored: a hand-made
   * shape is edited in the shape editor, and no picture may silently
   * replace it. The shapes are sized from the sheet's own grid, so a
   * half-tile box is 8 px on a 16 px sheet and 16 px on a 32 px one.
   */
  setTileCollision(spriteSetId: string, spriteId: number, preset: string): void {
    this.setTileCollisions(spriteSetId, [spriteId], preset)
  }

  /**
   * Set the same preset on MANY tiles at once — the Wall brush's write
   * (REDESIGN.md § 6.4), where a single drag can cross a hundred tiles
   * of a 1024-tile set.
   *
   * One descriptor write, one broadcast and one `tile-properties-changed`
   * for the whole stroke: per-tile calls would re-serialise the sprite
   * set once per tile and hand peers a hundred chunks for one gesture.
   * Like the pictograms it leaves no undo entry — see TODO.md.
   */
  setTileCollisions(spriteSetId: string, spriteIds: readonly number[], preset: string): void {
    const chosen = writableCollisionPreset(preset)
    if (!chosen || spriteIds.length === 0) return
    this._mutateSpriteTiles(spriteSetId, spriteIds, (def, data) => {
      writeTileCollision(def, chosen, data.spriteWidth, data.spriteHeight)
    })
  }

  /**
   * Replace a tile's hand-drawn collision shapes — what the Full-view
   * shape editor saves (REDESIGN.md § 6.4).
   *
   * Unlike {@link setTileCollisions} there is no preset to validate
   * against: the shapes come from the editor's own draft, already
   * snapped to the tile grid. Like the pictograms it leaves no undo
   * entry — see TODO.md.
   */
  setTileShapes(spriteSetId: string, spriteId: number, shapes: readonly ColliderShape[]): void {
    this._mutateSpriteTiles(spriteSetId, [spriteId], (def) => writeTileShapes(def, shapes))
  }

  /** Set / clear a tile's surface kind (`tileProperties.surface`) on a sprite-set descriptor. */
  setTileSurface(spriteSetId: string, spriteId: number, surface: string | null): void {
    this._mutateSpriteTiles(spriteSetId, [spriteId], (def) => writeTileSurface(def, surface))
  }

  /**
   * Say what tiles are: the `tags` the search finds each of them by. `null`
   * when nothing changed. The Undo takes back these tags and nothing else.
   */
  setTileTags(spriteSetId: string, tags: ReadonlyMap<number, readonly string[]>): UndoOffer | null {
    const resource = this.resource
    const read = () => {
      const sprites = resource?.spriteSets.get(spriteSetId)?.data?.sprites ?? []
      return new Map(sprites.filter(({ id }) => tags.has(id)).map((sprite) => [sprite.id, sprite.tags]))
    }
    const before = read()
    const write = (next: ReadonlyMap<number, readonly string[] | undefined>) =>
      this._mutateSpriteTiles(spriteSetId, [...next.keys()], (def) => {
        const given = next.get(def.id)
        if (given) def.tags = [...given]
        else delete def.tags
      })
    if ([...before].every(([id, own]) => JSON.stringify(own ?? []) === JSON.stringify(tags.get(id)))) return null
    write(tags)
    return {
      left: () => this.resource === resource && JSON.stringify([...read()]),
      undo: () => write(before),
    }
  }

  /** Make tiles bridges, or no bridges any more. `null` when nothing changed. */
  setTileBridges(spriteSetId: string, spriteIds: readonly number[], on: boolean): UndoOffer | null {
    return this.changeTiles(spriteSetId, spriteIds, (def) => writeTileBridge(def, on))
  }

  /** Change what tiles block or carry; the Undo takes back just that. `null` when nothing changed. */
  changeTiles(
    spriteSetId: string,
    spriteIds: readonly number[],
    change: (def: SpriteSetData['sprites'][number]) => void,
  ): UndoOffer | null {
    const resource = this.resource
    const wanted = new Set(spriteIds)
    const read = () =>
      new Map(
        (resource?.spriteSets.get(spriteSetId)?.data?.sprites ?? [])
          .filter(({ id }) => wanted.has(id))
          .map(({ id, solid, colliders, tileProperties }) => [id, { solid, colliders, tileProperties }]),
      )
    const before = read()
    const state = () => JSON.stringify([...read()])
    const was = state()
    this._mutateSpriteTiles(spriteSetId, spriteIds, change)
    if (state() === was) return null
    return {
      left: () => this.resource === resource && state(),
      undo: () => this._mutateSpriteTiles(spriteSetId, spriteIds, (def) => Object.assign(def, before.get(def.id))),
    }
  }

  /**
   * Say which tiles of a sheet are one picture. `walls` are tiles that stop the
   * hero from now on, like the trunk of a tree: one step with one Undo, which
   * takes back just that. `change` gets `undefined` from a sheet nobody was asked
   * about yet. `null` when nothing changed.
   */
  changePieces(
    spriteSetId: string,
    change: (pieces: readonly SheetPiece[] | undefined) => readonly SheetPiece[],
    walls: readonly number[] = [],
  ): UndoOffer | null {
    const resource = this.resource
    const sheet = () => resource?.spriteSets.get(spriteSetId)?.data
    const isWall = new Set(walls)
    const read = () => {
      const { pieces, sprites = [] } = sheet() ?? {}
      const blocking = sprites.filter(({ id }) => isWall.has(id))
      return { pieces, tiles: blocking.map(({ id, solid, colliders }) => ({ id, solid, colliders })) }
    }
    const before = read()
    const state = () => JSON.stringify(read())
    const was = state()
    const write = (edit: (draft: SpriteSetData) => void) => {
      if (this.mutateSpriteSetData(spriteSetId, edit)) this._events.emit('tile-properties-changed', { spriteSetId })
    }
    const next = change(before.pieces)
    if (walls.length === 0 && JSON.stringify(next) === JSON.stringify(before.pieces)) return null
    write((draft) => {
      draft.pieces = [...next]
      for (const def of draft.sprites) {
        if (isWall.has(def.id)) writeTileCollision(def, CollisionPreset.Wall, draft.spriteWidth, draft.spriteHeight)
      }
    })
    if (state() === was) return null
    return {
      left: () => this.resource === resource && state(),
      undo: () =>
        write((draft) => {
          draft.pieces = before.pieces && [...before.pieces]
          for (const { id, ...own } of before.tiles)
            Object.assign(draft.sprites.find((def) => def.id === id) ?? {}, own)
        }),
    }
  }

  /**
   * Apply a closure to each named sprite definition in a sprite set, then
   * persist the descriptor JSON, broadcast the descriptor update, and
   * emit `tile-properties-changed` so live engine collision refreshes
   * (when a scene is open). One write+broadcast path for every
   * tile-property editor. Unknown sprite ids are skipped; the whole call
   * is a no-op for an unknown set, an empty id list or a failed write.
   */
  private _mutateSpriteTiles(
    spriteSetId: string,
    spriteIds: readonly number[],
    mutator: (def: SpriteSetData['sprites'][number], data: SpriteSetData) => void,
  ): void {
    const changed = this._editSpriteSet(spriteSetId, (current) => {
      const draft = draftSpriteSetData(current)
      const wanted = new Set(spriteIds)
      const targets = draft.sprites.filter((s) => wanted.has(s.id))
      if (targets.length === 0) return null
      for (const def of targets) mutator(def, draft)
      return draft
    })
    if (!changed) return
    this._events.emit('tile-properties-changed', { spriteSetId })
  }

  // ────────────────────────────────────────────────────────────
  // Internals
  // ────────────────────────────────────────────────────────────

  /** Display names of every map in the project (reference name, falling back to the id). */
  private _mapNames(): string[] {
    const loaded = this.mapDatas()
    return (this.data?.maps ?? []).map((ref) => ref.name ?? loaded.find((m) => m.id === ref.id)?.name ?? ref.id)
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
    const resource = this.resource
    if (!resource || !isPlainFilename(id)) return null
    return mapPaths(resource.path, id, resource.data?.maps?.find((map) => map.id === id)?.path)
  }

  /**
   * The ONE create path behind {@link createMap} and
   * {@link duplicateMap}: allocate an id + a free atlas slot, let
   * `build` shape the map, then write-then-commit — file first, and
   * only once that succeeded the reference, the persist, the broadcast
   * and the event. Returns the new id, or `null` when the file could
   * not be written (nothing registered, nothing broadcast).
   */
  private _commitNewMap(name: string, build: (id: string, slot: { x: number; y: number }) => MapData): string | null {
    const data = this.data
    if (!data) return null
    const files = (data.maps ?? []).map((m) => GLib.path_get_basename(m.path).replace(/\.json$/, ''))
    const taken = new Set([...(data.maps ?? []).map((m) => m.id), ...files])
    const id = uniqueMapId(name, taken, this.idMark())
    const paths = this._mapPaths(id)
    if (!paths) return null
    const mapData = build(id, freeAtlasSlot(buildAtlasScenes(this.mapDatas())))
    if (!writeMapData(this.io, paths.project, paths.file, mapData)) {
      this._events.emit('notice', { kind: 'map-save-failed' })
      return null
    }
    const reference = withTypedName(mapReferenceFor(id, name, paths.referencePath), null, name, this.languages())
    applyMapCreate(data, reference)
    this._persistProject()
    broadcastMapCreate(this._session, reference, mapData)
    this._readNewMap(id)
    this._events.emit('maps-changed', { added: id })
    return id
  }

  /**
   * Drop a map everywhere it is held — reference, live resource entry,
   * its file — then persist and notify. Shared by the local
   * {@link removeMap} and the inbound `__project/map.remove`, so both
   * paths leave exactly the same state behind. Returns whether anything
   * was removed; does NOT broadcast (the local caller does).
   */
  private _applyMapRemoval(mapId: string, byPeer = false, passOn = () => {}): boolean {
    const data = this.data
    // The reference that names the file goes with the map.
    const paths = this._mapPaths(mapId)
    const wasStart = this.startMapId() === mapId
    if (!data || !applyMapRemove(data, mapId)) return false
    if (paths) deleteMapFile(this.io, paths)
    this.resource?.maps.delete(mapId)
    // The engine too: when the map comes back it would show the old one, and what is painted there is never saved.
    this.liveEngine()?.gameProjectResource?.maps.delete(mapId)
    this._persistProject()
    // Before we say where the game starts now.
    passOn()
    this._events.emit('maps-changed', { removed: mapId, byPeer })
    if (wasStart) this._tellStart()
    return true
  }

  /**
   * Write one map back to its file. Best-effort, like the
   * project file: a failed write toasts but the in-memory map stays
   * changed, so the UI doesn't snap back on a transient disk error.
   */
  private _persistMap(mapData: MapData): void {
    const paths = this._mapPaths(mapData.id)
    if (!paths) return
    if (!writeMapData(this.io, paths.project, paths.file, mapData)) {
      this._events.emit('notice', { kind: 'map-save-failed' })
    }
  }

  /**
   * An edit of ours on a sheet: store it as {@link _commitSpriteSet} does, then
   * broadcast it with what the sheet was before.
   */
  private _editSpriteSet(spriteSetId: string, next: (current: SpriteSetData) => SpriteSetData | null): boolean {
    const engineSet = this.resource?.spriteSets.get(spriteSetId)
    const before = engineSet?.data
    if (!before || !this._commitSpriteSet(spriteSetId, next)) return false
    broadcastSpriteSetUpdate(this._out, spriteSetId, { data: engineSet.data ?? before, before })
    return true
  }

  /** Sheets of a peer that are being loaded; an edit of one waits for it. */
  private readonly _sheetsLoading = new Map<string, Promise<void>>()
  /** The same for a new map, see {@link _readNewMap}. */
  private readonly _mapsLoading = new Map<string, Promise<void>>()

  /**
   * Load a freshly-written descriptor into the live resource map so the
   * set is usable without reopening the project. Best-effort: a load
   * failure leaves the files + the reference in place, only the live
   * preview is missing until the project is reopened.
   */
  private async _loadSpriteSetLive(descriptorPath: string, id: string, origin: 'Peer' | 'Imported'): Promise<void> {
    const resource = this.resource
    if (!resource) return
    try {
      const engineSet = new SpriteSetResource(descriptorPath, { headless: false })
      await engineSet.load()
      // Deleted while it loaded.
      if (resource.data.spriteSets.some((ref) => ref.id === id)) resource.spriteSets.set(id, engineSet)
    } catch (err) {
      console.warn(`[ProjectStore] ${origin} sprite-set written but failed to load live:`, err)
    }
  }

  /** See `GameProjectResource.missingPictures`; empty with no project open. */
  missingPictures(): MissingPicture[] {
    return this.resource?.missingPictures() ?? []
  }

  /** Load the missing pictures again. Reads files only: nothing to save or to send. */
  async retryMissingPictures(): Promise<boolean> {
    const resource = this.resource
    if (!resource || !(await resource.retryMissingPictures())) return false
    if (resource === this.resource) this._events.emit('sprite-sets-changed', {})
    return true
  }

  /**
   * Where a sprite set's files live in the OPEN project — `null` when
   * no project is open or the id could escape `spritesets/`. The one
   * gate every filesystem path for a (possibly peer-supplied) sprite-set
   * id passes through.
   */
  private _spriteSetPaths(id: string): SpriteSetPaths | null {
    const resource = this.resource
    if (!resource || !isPlainFilename(id)) return null
    return spriteSetPaths(resource.path, id)
  }

  /**
   * Delete the on-disk `<id>.png` + `<id>.json` of a project sprite set.
   * Best-effort — a failed delete doesn't abort the in-memory removal
   * (the reference is gone either way; an orphaned file is harmless).
   */
  private _removeSpriteSetFiles(id: string): void {
    const paths = this._spriteSetPaths(id)
    if (paths) deleteSpriteSetFiles(this.io, paths)
  }

  /** Next non-overlapping `firstGid` for a new sprite set in this project. */
  private _nextFirstGid(): number {
    return this._gidBehind(this.data?.spriteSets ?? [])
  }

  private _gidBehind(references: readonly SpriteSetReference[]): number {
    return nextFirstGid(references, (id) => this._gidSpan(id) || UNREAD_SHEET_SPAN)
  }

  private _gidSpan(id: string): number {
    const set = this.resource?.spriteSets.get(id)
    return set?.data?.sprites ? getSpriteGidSpan(set) : 0
  }

  /**
   * The ONE write+commit step for a sprite-set descriptor
   * (`spritesets/<id>.json`) — every content edit goes through here.
   *
   * `next` receives the live descriptor and returns the DETACHED next
   * one, or `null` to reject the edit (unknown target, no-op, protected
   * role). The returned descriptor is serialised + written FIRST and
   * only then replaces `engineSet.data`, so neither a rejected edit nor
   * a `SpriteSetFormat.serialize` throw can leave the in-memory
   * descriptor ahead of the disk — the shape a per-call-site persist
   * kept getting wrong (and the throw escaped straight out of the
   * inbound-peer sink).
   *
   * Returns whether the descriptor changed. `false` means: persisted
   * nothing — so the caller must not broadcast and must not emit.
   */
  private _commitSpriteSet(spriteSetId: string, next: (current: SpriteSetData) => SpriteSetData | null): boolean {
    const engineSet = this.resource?.spriteSets.get(spriteSetId)
    if (!engineSet?.data) return false
    const paths = this._spriteSetPaths(spriteSetId)
    if (!paths) return false
    const committed = next(engineSet.data)
    if (!committed) return false
    if (!writeSpriteSetDescriptor(this.io, paths.descriptor, committed)) {
      this._events.emit('notice', { kind: 'sprite-set-save-failed' })
      return false
    }
    engineSet.data = committed
    return true
  }

  /**
   * Serialise the in-memory `GameProjectData` back to disk. Best-
   * effort — the in-memory state still updates so the UI doesn't snap
   * back to old values. A failure is told once, until its cause changes.
   */
  private _persistProject(): void {
    const resource = this.resource
    if (!resource?.data) return
    const { written, heldBack } = writeProjectData(this.io, resource.path, resource.data)
    const [first] = heldBack
    const before = this._unsaved
    this._unsaved = !written
      ? { kind: 'project-save-failed' }
      : first
        ? { kind: 'entity-save-failed', entityId: first.id, name: first.name }
        : null
    const isNew = before?.kind !== this._unsaved?.kind || entityOf(before) !== entityOf(this._unsaved)
    if (this._unsaved && isNew) this._events.emit('notice', this._unsaved)
  }

  private _unsaved: ProjectSaveNotice | null = null

  /** What the last write of the project left out, or `null` when all is in the file. */
  get unsaved(): ProjectSaveNotice | null {
    return this._unsaved
  }

  /** Try again to write what is unsaved; nothing when all is. */
  saveAgain(): void {
    if (this._unsaved) this._persistProject()
  }
}

function isPlacement(what: unknown): what is ObjectPlacement {
  return typeof what === 'object' && what !== null && 'layerId' in what && 'tileX' in what
}

/** A thing just put there says what its kind says. */
function withoutOwnWords(what: unknown): unknown {
  return isPlacement(what) ? { ...what, overrides: undefined } : {}
}

function entityOf(notice: ProjectSaveNotice | null): string | null {
  return notice?.kind === 'entity-save-failed' ? notice.entityId : null
}

/**
 * What an edit that writes `next` over `previous` starts from, for the peer.
 * Nothing for a new record, and nothing when a caller changed the stored one
 * in place: what it was before is gone then, so the whole record has to travel.
 */
function startOf<T>(previous: T | null, next: T): T | undefined {
  return previous === null || previous === next ? undefined : previous
}
