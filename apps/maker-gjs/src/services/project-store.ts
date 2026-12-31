import GLib from '@girs/glib-2.0'
import {
  resolvePlacementDefinition,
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
  createMapEditorDataOp,
  applyMapMoodSet,
  applyMapMusicSet,
  applyMapSpriteSetsSet,
  applyMapRemove,
  applyMapRename,
  applyMoreHeroesSet,
  applyPlayerSet,
  applyProjectMetaUpdate,
  applyRecordOp,
  applySpriteSetReference,
  applySpriteSetRemove,
  applyStartupSet,
  applyTitleSet,
  storedTitle,
  type TitleConfig,
  type ComponentSpecRegistry,
  SOUNDS_SET_KIND,
  type SoundEntry,
  type SoundKind,
  type SoundUsage,
  type TaskData,
  type RoutineDefinition,
  type ItemDefinition,
  findItemUsages,
  newIdMark,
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
  projectHasSimpleViewHiddenContent,
  type EntityDefinition,
  type ImageReference,
  FILE_PART_KIND,
  FILE_WANTED_KIND,
  isProjectRelativePath,
  isSkinFile,
  isSkinFilePath,
  licenceFileOf,
  MAX_SKIN_FILE_BYTES,
  projectPathFrom,
  receivedFile,
  receivedSkinFile,
  resolveText,
  resolveUiSkin,
  type SkinPicturePayload,
  type TextLanguages,
  UI_SET_KIND,
  type UiSetPayload,
  type ProjectLanguages,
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
  SPRITESET_PIXELS_KIND,
  SPRITESET_REMOVE_KIND,
  SPRITESET_UPDATE_KIND,
  type ValueOp,
  type ValueRef,
  valueRefOf,
  type SpriteSetAddPayload,
  type SpriteSetPixelsOp,
  type SpriteSetData,
  type SpriteSetReference,
  type SpriteSetUpdateOp,
  SpriteSetResource,
  textLanguages,
  withGameSystemConfig,
  withGameSystemEnabled,
  ENTITY_UPSERT_KIND,
  ENTITY_REMOVE_KIND,
  heroOfPlayer,
  MORE_HEROES_SET_KIND,
  PLAYER_SET_KIND,
  isRecordOp,
  isSameValue,
  isValueOp,
  projectDigest,
  projectMetaOf,
  type Command,
  type Overruled,
  withPayloadValue,
  type LostEdit,
  type LocalizedText,
  removedUnder,
  writtenOver,
  writtenOverOnMap,
  type Properties,
  type GameSystemSettings,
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
import type { SampleScene, SpriteSetChoice, SpriteSetImportResult } from '@pixelrpg/gjs'
import { importedSound, soundChoices, soundFileExtension } from '@pixelrpg/gjs/sound-picker'
import { uiLanguage } from '@pixelrpg/gjs/ui-locale'
import { closedMapsOf } from './closed-maps.ts'
import { asPng } from './png-file.ts'
import type { ComponentRefOptions, NewItemLook, ShopChoice } from '@pixelrpg/gjs'
import { type Exchange, type GroundCell, layInstead, liesOnTop } from './ground-cell.ts'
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
import { NEW_WEAPON_STRENGTH, newItem } from './new-item.ts'
import { type PlacedThing, placesOf, puttingBack, takenThingIds, takingOff } from './placed-things.ts'
import type { RoutineEditResult, RoutineRemoveResult } from './routines-edit.ts'
import { type FlagEditResult, type FlagRemoveResult, newFlag } from './flags-edit.ts'
import type { ItemEditResult, ItemRemoveResult } from './items-edit.ts'
import { type MapSheet, sheetsOfMap } from './map-sheets.ts'
import { buildAtlasScenes, type LoadedProject, savedAtlasPlace } from './project-loader.ts'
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
  broadcastMoreHeroesSet,
  broadcastPlayerSet,
  broadcastProjectMeta,
  broadcastSpriteSetAdd,
  broadcastSpriteSetRemove,
  broadcastStartupSet,
  broadcastTitle,
  type ProjectOpSender,
  type ProjectSyncSession,
  type Afterwards,
} from './project-store-broadcast.ts'
import {
  buildRefOptions,
  systemsOption,
  peopleNames,
  placementChoices,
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
  insideGame,
  type MapPaths,
  mapPaths,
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
  orderSpriteSetReferences,
  uniqueIdFrom,
  withImagePath,
} from './project-store-sprite-sets.ts'
import { contentMark } from './content-mark.ts'
import { type DrawnSheet, PictureEdits } from './picture-edits.ts'
import { isSameSheet, isSheet, type ReadSheet, type RememberedSheet } from './sheet-data.ts'
import { SheetEdits } from './sheet-edits.ts'
import { overruledNotice, removedNotice, writtenOverNotice } from './lost-words.ts'
import { SessionLines } from './session-lines.ts'
import { SharedFiles } from './shared-files.ts'
import { isUsed, type PictureRef, type SheetUsers, sheetUsers } from './sheet-users.ts'
import { namesFollowLanguage, speakersFollow } from './text-places.ts'
import { TypedEmitter } from './typed-emitter.ts'
import type { UndoOffer } from './undo-toasts.ts'
import { type DeletedMap, DeletedParts, type PartOf, type PartToKeep } from './deleted-parts.ts'
import { DeletionSteps } from './deletion-steps.ts'
import { doorsToNowhere, type NotMended, onFreeSpot, withoutWhatIsGone } from './map-comes-back.ts'
import { SHIPPED_SHEET_IDS, spriteSetLabel } from './figures.ts'
import { type LeftToDo, meantSoKey } from './left-to-do.ts'
import { shopsInGame } from './shops-in-game.ts'
import { askedOptions } from './question-choices.ts'

export { uniqueIdFrom } from './project-store-sprite-sets.ts'
export type { ProjectStoreIo } from './project-store-persistence.ts'
export type { ProjectSyncSession } from './project-store-broadcast.ts'
export type { EntityLibraryChangeSource, ProjectStoreEvents, ProjectStoreNotice } from './project-store-events.ts'

/** Numbers kept free behind a sheet whose file is missing: nobody knows how many tiles it has when it is back. */
const UNREAD_SHEET_SPAN = 4096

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
 *   - sprite-set CRUD (import / delete / reorder here, edits of one sheet
 *     in {@link SheetEdits}) including the on-disk `<id>.png` + `<id>.json` pair,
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
 * module functions in the `project-store-*` siblings and `lost-words.ts`
 * (data transforms, wire construction, disk paths, what a person is told)
 * so they unit-test without a project, a session or a filesystem. What has
 * state of its own that nobody else needs is a part: {@link SheetEdits},
 * {@link SharedFiles} and {@link SessionLines}.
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
 *   properties) and the picture beside it: write-then-commit, see
 *   {@link SheetEdits}.
 */
export class ProjectStore {
  private _project: LoadedProject | null = null
  private readonly _events = new TypedEmitter<ProjectStoreEvents>()

  /** Every edit of a sheet that is there. Which sheets there are is decided here. */
  readonly sheets: SheetEdits
  /** Drawing on the pictures of a sheet that is there. */
  readonly pictures: PictureEdits
  private readonly _files: SharedFiles
  private readonly _lines: SessionLines

  /** Everything the store and its parts write or delete goes through here. */
  private readonly io: ProjectStoreIo

  constructor(
    io: ProjectStoreIo = DEFAULT_PROJECT_STORE_IO,
    readonly deleted = new DeletedParts(),
  ) {
    this.io = insideGame(io, () => this.resource?.path)
    this._lines = new SessionLines({
      data: () => this.data,
      isWritingOver: () => this.isWritingOver(),
      marked: (op) => this._files.marked(op),
    })
    this._files = new SharedFiles({
      io: () => this.io,
      resource: () => this.resource,
      session: () => this._session,
      done: ({ arrived, leftOut }) => {
        // It was built while they were missing.
        if (arrived.length > 0) this._forgetPreview()
        const picture = this.title()?.image?.path
        if (picture && arrived.includes(picture)) this._events.emit('maps-changed', { startupChanged: true })
        if (leftOut.length > 0)
          this._events.emit('notice', { kind: 'files-left-out', names: leftOut.map(this._fileName) })
      },
    })
    this.sheets = new SheetEdits(
      {
        io: () => this.io,
        resource: () => this.resource,
        paths: (id) => this._spriteSetPaths(id),
        out: () => this._out,
        pictureTurn: () => this._session?.pictureTurn ?? null,
        replaced: (id, pictures) => this.pictures.forget(id, pictures),
      },
      this._events,
    )
    this.pictures = new PictureEdits(
      {
        io: () => this.io,
        sheet: (id) => this._drawnSheet(id),
        out: () => this._out,
        changing: (spriteSetId) => {
          if (this._isListed(spriteSetId)) this.sheets.keepBorrowed(spriteSetId)
        },
        written: (spriteSetId) => {
          if (this._isListed(spriteSetId)) void this.sheets.rereadPicture(spriteSetId)
        },
      },
      this._events,
    )
  }

  /** Active collab session, `null` in solo editing. Set by the host window, see {@link setCollabSession}. */
  private get _session(): ProjectSyncSession | null {
    return this._lines.session
  }

  /** The way out for every `__project/*` edit, `null` without a session: then mutations only persist locally. */
  private get _out(): ProjectOpSender | null {
    return this._lines.out
  }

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
    this._lines.open()
    this._files.open()
    this._unsaved = null
    this._deletedSheets.clear()
    this.pictures.clear()
    this._deletedThings.clear()
    this.deletionSteps.clear()
    this._saveMigratedSheets()
    this.deleted.open(project?.resource.path ?? null)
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

  /** The movements an old game kept with its cast are in its sheets now: write those before the project loses them. */
  private _saveMigratedSheets(): void {
    const resource = this.resource
    for (const id of resource?.sheetsMigrated ?? []) {
      const paths = this._spriteSetPaths(id)
      const data = resource?.spriteSets.get(id)?.data
      if (!paths || !data) continue
      if (writeSpriteSetDescriptor(this.io, paths.descriptor, data)) resource?.sheetsMigrated.delete(id)
      else this._events.emit('notice', { kind: 'sprite-set-save-failed' })
    }
  }

  /**
   * Attach/detach the live collab session. While attached, mutations
   * broadcast to peers and the store registers itself as the single
   * applier of inbound project ops; detaching (null) returns to
   * local-only editing.
   */
  setCollabSession(session: ProjectSyncSession | null): void {
    if (session !== this._session) {
      this._lines.attach(session)
    }
    this._refreshSessionSinks()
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
  /**
   * Register (or clear) the inbound project-op sinks on the active
   * session. Sinks are registered ONLY once a project is present so the
   * single-applier (`applyRemote*`) always has a `GameProjectData` to
   * mutate; until then inbound ops stay buffered in the session and drain
   * the moment the sink is assigned. Symmetric: with no project (or no
   * session) the sinks are cleared, returning the session to buffering.
   */
  private _refreshSessionSinks(): void {
    this._files.restart()
    if (!this._session) return
    bindProjectSinks(
      this._session,
      this._project
        ? {
            projectOp: (op, from) => this.applyRemoteProjectOp(op, from),
            spriteSetAdd: (payload, from, afterwards) => this.applyRemoteSpriteSetAdd(payload, from, afterwards),
            mapCreate: (payload) => this.applyRemoteMapCreate(payload),
            skinPicture: (payload) => this.applyRemoteSkinPicture(payload),
            closedMaps: this._closedMaps(this._project.resource),
            projectRecord: this._lines.sharedRecord(this._project.resource.data, {
              valueNow: (ref) => this._valueNow(ref),
              isLoading: () => this._sheetsLoading.size > 0,
              isFetching: (line) => this._files.isFetching(line),
              gone: (line) => this._files.gone(line),
            }),
            drawn: this.pictures,
            isWritingOver: () => this.isWritingOver(),
            mapWrittenOver: (mapId, command) => this._mapWrittenOver(mapId, command),
            mapEditLost: (lost) => this._sayRemoved(lost),
            mapOverruled: (all) => this._sayOverruled(all),
            lastGiver: (send) => this._files.lastGiver(send),
          }
        : null,
    )
    if (this._session.isGuest) this._files.want(this._files.named().keys())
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

  /** Do one step on a map, open or not. `make` gets the map as it is at that moment and answers `null` to leave it. */
  editMap(mapId: string, make: (map: MapData) => Command | null): boolean {
    return editMap(this._mapEditPorts(), mapId, make)
  }

  /** Whether the picture `ref` lies on top at `cell` of the map, with what was painted a moment ago. */
  liesOnGround(mapId: string, cell: GroundCell, ref: PictureRef): boolean {
    const map = this._mapWithPaint(mapId)
    return map !== null && liesOnTop(map, cell, ref)
  }

  /** Exchange pictures of the ground, as one step of the map. `false` when none of the old ones is there any more. */
  layOnGround(mapId: string, exchanges: readonly Exchange[]): boolean {
    this._mapWithPaint(mapId)
    return editMap(this._mapEditPorts(), mapId, (map) => layInstead(map, exchanges))
  }

  /** What was painted on the open map is only on the screen until somebody asks for it. */
  private _mapWithPaint(mapId: string): MapData | null {
    this.liveEngine()?.releaseMap(mapId)
    return this.resource?.maps.get(mapId)?.mapData ?? null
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

  /** Take the things `entityIds` off every map. It is one step on each of them, and the answer is those steps. */
  takeOffMaps(entityIds: readonly string[]): Command[] {
    const histories = this._project?.editHistories
    const steps = new Map<string, Command>()
    // An undo goes from the last one to the first, and like that they come back in their old order.
    for (const place of placesOf(entityIds, this.mapDatas()).toReversed()) {
      const command = this.takeOffMap(place)
      if (!command || !histories) continue
      const { mapId } = place
      // On the open map the engine has made it a step already.
      if (histories.newest(mapId) !== command) histories.record(mapId, command)
      const step = steps.get(mapId)
      if (step) histories.join(step, { mapId, command })
      else steps.set(mapId, command)
    }
    return [...steps.values()]
  }

  readonly deletionSteps = new DeletionSteps(() => this._project?.editHistories)

  /** A deleted thing or person is in the Library again. `undone`: the step of a map that was undone for it. */
  entityIsBack(entityId: string, undone?: Command): void {
    this.deleted.drop('entity', entityId)
    this.deletionSteps.drop(entityId, undone)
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
    // Those on a deleted map too: it comes back with whatever has their ids then.
    const maps = [...this.mapDatas(), ...this.deleted.list('map').map(({ mapData }) => mapData)]
    const taken = this.data ? takenThingIds(this.data, maps) : []
    // Whatever still names a deleted one finds it again when it comes back.
    const canComeBack = this.deleted.list('entity').map(({ entity }) => entity.id)
    return new Set([...taken, ...canComeBack, ...this._deletedThings])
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
    shops: () => ShopChoice[]
    createFlag: (name: string, kind?: FlagKind, scope?: FlagScope) => string | null
    createItem: (name: string, look?: NewItemLook) => string | null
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
      ...systemsOption(resource?.data),
      languages: this.languages(),
      ...askedOptions(this.data ?? undefined, [...this.mapDatas()]),
      peopleNames: () => peopleNames(this.data),
      shops: () => shopsInGame(this.data ?? undefined, [...this.mapDatas()]),
      createFlag: (name, kind, scope) => this.createFlag(name, kind, scope),
      createItem: (name, look) => this.createItem(name, look),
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
   * The picker's "New…": make an item called `name` that looks as somebody
   * saw it there, and return its id (`null` for an empty name). The kind and
   * the price are set in Game › Items.
   */
  createItem(name: string, { picture, isWeapon, slot }: NewItemLook = {}): string | null {
    const label = name.trim()
    if (!label) return null
    // For somebody who only looks like it, a thing in the hand is no weapon.
    const strength = isWeapon && !slot ? NEW_WEAPON_STRENGTH : undefined
    const made = this.upsertItem(
      newItem(this.items(), label, { languages: this.languages(), mark: this.idMark(), picture, strength, slot }),
    )
    return made?.item.id ?? null
  }

  /** "New scene…": make an empty routine called `name` and return its id, or `null` for an empty name. */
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

  /** Where the card of a new map goes on the World page; `null` when the page cannot tell. */
  placeForNewMap: ((map: SampleScene) => { x: number; y: number } | null) | null = null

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
    return this.upsertEntities([edited], source, from && [from])
  }

  /** {@link upsertEntity} for several at once: one operation for each, and one write of the project. */
  upsertEntities(
    edited: readonly EntityDefinition[],
    source: EntityLibraryChangeSource,
    from: readonly EntityDefinition[] = [],
  ): boolean {
    const { data } = this
    if (!data) return false
    const stored = edited.flatMap((one, i) => {
      const previous = this._storeEntity(data, one, from[i])
      return previous === false ? [] : [previous]
    })
    if (stored.length === 0) return false
    this._persistProject()
    this._events.emit('entity-library-changed', { source })
    for (const previous of stored) if (previous) speakersFollow(this, previous)
    return true
  }

  /** Into the library and to the others; the answer is what was there before, `false` where it did not fit. */
  private _storeEntity(
    data: GameProjectData,
    edited: EntityDefinition,
    from?: EntityDefinition,
  ): EntityDefinition | null | false {
    const previous = this.findEntity(edited.id)
    const entity = this._withTypedName(edited, previous)
    const stored = applyEntityUpsert(data, entity, from)
    if (!stored) return false
    broadcastEntityUpsert(this._out, stored, startOf(previous, entity))
    return previous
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
    return this.removeEntities([entityId], source)
  }

  /** {@link removeEntity} for several at once: one operation for each, and one write of the project. */
  removeEntities(entityIds: readonly string[], source: EntityLibraryChangeSource): boolean {
    const { data } = this
    const known = data ? entityIds.filter((id) => findEntityById(data.entityLibrary ?? [], id)) : []
    if (!data || known.length === 0) return false
    for (const id of known) {
      applyEntityRemove(data, id)
      this._deletedThings.add(id)
    }
    this._persistProject()
    for (const id of known) broadcastEntityRemove(this._out, id)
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

  /** Say who a further player is, by their number from 2 on; `null` = nobody of their own. */
  setMoreHero(player: number, entityId: string | null, source: EntityLibraryChangeSource): void {
    const data = this.data
    if (!data) return
    const before = heroOfPlayer(data, player)
    if (!applyMoreHeroesSet(data, { player, entityId })) return
    this._persistProject()
    broadcastMoreHeroesSet(this._out, player, entityId, before)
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

  /** Remember that something nobody uses is meant to be so, or forget it again. */
  setMeantSo(left: Pick<LeftToDo, 'kind' | 'id'>, isMeant: boolean): void {
    const key = meantSoKey(left)
    if (this.data) this._setProjectMeta(this.data.name, isMeant ? { [key]: true } : {}, isMeant ? [] : [key])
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
   * Whether the project holds content only Full view shows — a
   * component Simple view hides — in the library, in
   * an inline placement or in a placement override of any loaded map.
   * The Library's honesty banner is derived from this; it carries no
   * state of its own.
   */
  hasSimpleViewHiddenContent(): boolean {
    const maps = this.resource?.maps
    const mapDatas = maps ? [...maps.values()].flatMap((m) => (m.mapData ? [m.mapData] : [])) : []
    return projectHasSimpleViewHiddenContent(this.data, mapDatas, this.componentRegistry())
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
    const [filesBefore, before] = [this._files.named(), data.sounds ?? []]
    const stored = applySoundsSet(data, sounds)
    for (const path of this._files.named().keys()) if (!filesBefore.has(path)) this._files.own(path)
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
   * `null` when nothing was deleted. It can come back for a month, see
   * {@link bringMapBack}; `isUndo`: it was never more than a step that is undone now.
   * `wasLedTo`: whether something led to it, for a caller who took that away before.
   */
  removeMap(mapId: string, { isUndo = false, wasLedTo = this.mapsLeadingTo(mapId).length > 0 } = {}): UndoOffer | null {
    const data = this.data
    if (!data?.maps || data.maps.length <= 1) return null
    const index = data.maps.findIndex(({ id }) => id === mapId)
    const reference = data.maps[index]
    const followedBy = data.maps.slice(index + 1).map(({ id }) => id)
    const mapData = this.mapDatas().find(({ id }) => id === mapId)
    const wasStart = this.startMapId() === mapId
    if (!this._applyMapRemoval(mapId, { wasLedTo })) return null
    if (isUndo) this.deleted.drop('map', mapId)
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

  /**
   * The maps that were deleted here or by a friend, and are not back yet. Each
   * side keeps what it had, and whoever has a map in this list may bring it back:
   * it is an edit like any other, and the other one can delete it again.
   */
  mapsToBringBack(): DeletedMap[] {
    const there = new Set(this.data?.maps?.map(({ id }) => id))
    return this.data ? this.deleted.list('map').filter(({ reference }) => !there.has(reference.id)) : []
  }

  /** Bring a map of {@link mapsToBringBack} back, as far as it still fits; `null` when it is not there. */
  bringMapBack(mapId: string): NotMended | null {
    const data = this.data
    const kept = this.mapsToBringBack().find(({ reference }) => reference.id === mapId)
    if (!data || !kept) return null
    const { map, tiles, things } = withoutWhatIsGone(kept.mapData, data)
    const placed = onFreeSpot(map, this.mapDatas())
    if (!this._bringMapBack(kept.reference, placed, kept.followedBy)) return null
    return {
      tiles,
      things,
      doorsNowhere: doorsToNowhere(map, new Set(data.maps?.map(({ id }) => id)), (placement) =>
        resolvePlacementDefinition(placement, data.entityLibrary ?? []),
      ),
      isCutOff: kept.wasLedTo && this.mapsLeadingTo(mapId).length === 0,
    }
  }

  private _bringMapBack(reference: MapReference, removed: MapData, followedBy: readonly string[]): boolean {
    const data = this.data
    const { resource } = this
    if (!data || !resource || !isPlainFilename(reference.id)) return false
    // A sheet can have been deleted since.
    const spriteSets = removed.spriteSets && this._withoutDeleted(reference.id, removed.spriteSets, [])
    const mapData = { ...removed, ...(spriteSets && { spriteSets }) }
    const paths = mapPaths(resource.path, reference.id, reference.path)
    if (!writeMapData(this.io, paths.project, paths.file, mapData)) {
      this._events.emit('notice', { kind: 'map-save-failed' })
      return false
    }
    applyMapCreate(data, reference, followedBy)
    this._persistProject()
    broadcastMapCreate(this._session, reference, mapData, followedBy)
    this._takeNewMap(mapData)
    this.deleted.drop('map', reference.id)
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
    this._files.own(path)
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
      if (this._applyRemoteSpriteSetRemove(op.payload.spriteSetId)) this._lines.passOn(op, from)
    } else if (op.kind === SPRITESET_PIXELS_KIND) {
      this._applyRemotePixels(op, from)
    } else if (op.kind === MAP_EDITOR_DATA_KIND) {
      this._applyRemoteMapEditorData(op.payload)
      this._lines.passOn(op, from)
    } else if (op.kind === FILE_WANTED_KIND) {
      this._files.give(op, from)
    } else if (op.kind === FILE_PART_KIND) {
      this._files.take(op, from)
    } else if (op.kind === MAP_REMOVE_KIND) {
      const renamed = this._lines.order(from).renamedUnder(op)
      const isRemoved = this._applyMapRemoval(op.payload.mapId, {
        wasLedTo: this.mapsLeadingTo(op.payload.mapId).length > 0,
        byPeer: true,
        passOn: () => this._lines.passOn(op, from),
      })
      if (isRemoved && renamed) this._sayRemoved(renamed)
    }
  }

  /** An edit of the project record: things, items, routines, tasks, flags and the settings beside them. */
  private _applyRemoteRecord(data: GameProjectData, op: RecordOp, from?: string): void {
    const filesBefore = op.kind === SOUNDS_SET_KIND ? this._files.named() : null
    const soundsBefore = this.sounds()
    const taken = op.kind === SOUNDS_SET_KIND ? this._files.theirSoundsSet(op) : op
    const lost = this._lost()
    const order = this._lines.order(from)
    const isChanged = order.receive(data, taken, lost.tell)
    this._lines.passOn(op, from)
    if (!isChanged) return
    this._persistProject()
    this._emitRecordChange(data, op)
    if (!order.isOurLoss(op) || !lost.say()) this._writtenOver(op)
    for (const one of removedUnder(op, order.unseenBy(op))) this._sayRemoved(one)
    if (op.kind === SOUNDS_SET_KIND) this._keepPlayedSounds(soundsBefore)
    if (filesBefore)
      this._files.want(
        [...this._files.named().keys()].filter((path) => !filesBefore.has(path)),
        from,
      )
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
      say: (): boolean => this._sayOverruled(all),
    }
  }

  private _sayOverruled(all: readonly Overruled[]): boolean {
    const notice = overruledNotice(all)
    if (notice) this._events.emit('notice', notice)
    return notice !== null
  }

  private _emitRecordChange(data: GameProjectData, op: RecordOp): void {
    if (op.kind === UI_SET_KIND) {
      // What holds now: an edit of ours to the same section may count more than theirs.
      const { section } = op.payload
      this._events.emit('ui-changed', { section, value: data.ui?.[section] ?? null } as UiSetPayload)
    } else if (
      op.kind === ENTITY_UPSERT_KIND ||
      op.kind === ENTITY_REMOVE_KIND ||
      op.kind === PLAYER_SET_KIND ||
      op.kind === MORE_HEROES_SET_KIND
    ) {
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
   * A host that had to move it answers with the map as it lies now, for the
   * others to get (see `FileSink`): they do not know the map yet, so the edit
   * that tells its maker the new place says nothing to them.
   */
  applyRemoteMapCreate(payload: MapCreatePayload): boolean | Pick<MapCreatePayload, 'mapData'> {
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
    const others = this.mapDatas().filter((map) => map.id !== id)
    try {
      assertMapPaths(mapData)
      // The copy of a map can come behind the end of a sheet it still names.
      if (mapData.spriteSets) mapData.spriteSets = this._withoutDeleted(id, mapData.spriteSets, [])
    } catch (error) {
      console.warn('[ProjectStore] Rejected peer map:', error)
      return false
    }
    // Two who make a map in the same moment take the same free place; the host knows both maps.
    const placed = this._session?.isGuest === false ? onFreeSpot(mapData, others) : mapData
    if (!writeMapData(this.io, paths.project, paths.file, placed)) {
      console.warn('[ProjectStore] Failed to write peer map:', paths.file)
      return false
    }
    const followedBy = Array.isArray(payload.followedBy) ? payload.followedBy : []
    applyMapCreate(data, { ...payload.reference, id, path: paths.referencePath }, followedBy)
    this._persistProject()
    this._takeNewMap(placed)
    if (placed !== mapData) this._tellPlace(placed)
    const isBack = this.deleted.list('map').some(({ reference }) => reference.id === id)
    this.deleted.drop('map', id)
    this._events.emit('maps-changed', { added: id, byPeer: true, isBack })
    return placed === mapData || { mapData: placed }
  }

  private _tellPlace({ id: mapId, editorData }: MapData): void {
    const { atlasX, atlasY } = editorData ?? {}
    this._out?.sendProjectOp((ctx) => createMapEditorDataOp({ ...ctx, mapId, editorData: { atlasX, atlasY } }))
  }

  /**
   * An edit of a value beside the record: a map's name, music or mood, the
   * start map, a sheet. {@link RecordOrder} says what the value has to be, so
   * both sides end with the same one whichever edit arrived first.
   */
  private _applyRemoteValue(op: ValueOp, from?: string): void {
    const ref = valueRefOf(op)
    const loading = ref.what === 'sheet' ? this._sheetsLoading.get(ref.id) : undefined
    if (loading) {
      void loading.then(() => this._applyRemoteValue(op, from))
      return
    }
    const deleted = ref.what === 'sheet' && !this._isListed(ref.id) ? this._deletedSheets.get(ref.id) : undefined
    if (!deleted && op.kind === SPRITESET_UPDATE_KIND && bringsPictures(op)) this.sheets.keepBorrowed(ref.id)
    const now = deleted ? deleted.data : this._valueNow(ref)
    const lost = this._lost()
    const order = this._lines.order(from)
    const edited = order.receiveValue(now, this._files.theirValue(op), lost.tell)
    this._lines.passOn(op, from)
    const next = ref.what === 'map-sheets' ? this._withoutDeleted(ref.id, edited, now) : edited
    if (isSameValue(now, next)) return
    if (deleted) {
      this._editDeleted(deleted, op, next)
      return
    }
    const oldPicture = op.kind === SPRITESET_UPDATE_KIND ? this.sheets.takeTheirPictures(op.payload, now, next) : null
    if (!this._putValue(ref, next)) {
      if (ref.what === 'start-map') this._tellStart()
      if (oldPicture) this.sheets.putPictureBack(ref.id, oldPicture)
      return
    }
    if (oldPicture) void this.sheets.reloadPictures(ref.id)
    if (ref.what === 'title') this._wantTitlePicture(from)
    if (!order.isOurLoss(op) || !lost.say()) this._writtenOver(op)
  }

  /** What a friend drew. A sheet that is being read just now has to be there first. */
  private _applyRemotePixels(op: SpriteSetPixelsOp, from?: string): void {
    const loading = this._sheetsLoading.get(op.payload.spriteSetId)
    if (loading) {
      void loading.then(() => this._applyRemotePixels(op, from))
      return
    }
    this.pictures.receive(op)
    this._lines.passOn(op, from)
  }

  /** The sheet somebody draws on, also when it was deleted here: it has that when it comes back. */
  private _drawnSheet(id: string): DrawnSheet | null {
    if (this._isListed(id)) {
      const data = this.resource?.spriteSets.get(id)?.data
      const file = this.sheets.pictureFile(id)
      return data && file ? { data, file } : null
    }
    const sheet = this._deletedSheets.get(id)
    if (!sheet?.data) return null
    const { data } = sheet
    const write = (image: Uint8Array) => {
      const kept = this._keptAs(id, data)
      sheet.image = image
      if (kept) this.deleted.amend(kept, image)
      return true
    }
    return { data, file: { read: () => sheet.image, write } }
  }

  /** The sheet as it is in the list of what was deleted. Another one of the same id can be there, from an earlier delete. */
  private _keptAs(id: string, data: SpriteSetData | undefined) {
    const kept = this.deleted.find('sheet', id)
    return kept && isSameValue(kept.sheet, { ...data, id }) ? kept : null
  }

  /** What a friend changed on a sheet before they heard that it is deleted: it has that when it comes back. */
  private _editDeleted(sheet: RememberedSheet, op: ValueOp, next: unknown): void {
    if (op.kind !== SPRITESET_UPDATE_KIND || !isSheet(next)) return
    const write = (bytes: Uint8Array) => {
      sheet.image = bytes
      return true
    }
    const { id } = op.payload.data
    const kept = this._keptAs(id, sheet.data)
    this.sheets.takeTheirPictures(op.payload, sheet.data, next, { read: () => sheet.image, write })
    sheet.data = next
    if (kept && sheet.image) this.deleted.amend({ ...kept, sheet: { ...next, id } }, sheet.image)
  }

  /**
   * The sheets of a map without those the project does not have: put on it by
   * one of the two in the moment the other deleted the sheet. When it comes
   * back, that map gets it too.
   */
  private _withoutDeleted(mapId: string, edited: unknown, now: unknown): SpriteSetReference[] {
    const there = new Set((now as readonly SpriteSetReference[] | undefined)?.map(({ id }) => id))
    return (edited as readonly SpriteSetReference[]).filter(({ id }) => {
      if (there.has(id) || this._isListed(id)) return true
      this._deletedSheets.get(id)?.onMaps.add(mapId)
      return false
    })
  }

  private _takeNewMap(mapData: MapData): void {
    try {
      this.resource?.addMap(mapData)
    } catch (error) {
      console.warn('[ProjectStore] The new map was written but cannot be used:', mapData.id, error)
    }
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
      ? this._files.theirValue(over.back)
      : over.back.kind === SOUNDS_SET_KIND
        ? this._files.theirSoundsSet(over.back)
        : over.back
    this._sayWrittenOver(
      over.changes,
      (words) => this._lines.hasWritten(words),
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
    const notice = writtenOverNotice(changes, isOurs, takeMine)
    if (notice) this._events.emit('notice', notice)
  }

  /** Whether the friend's edit is what holds here now. A later one of ours may have been on its way. */
  private _counts(op: RecordOp | ValueOp): boolean {
    const data = this.data
    if (!data) return false
    if (isValueOp(op)) {
      const now = this._valueNow(valueRefOf(op))
      return isSameValue(now, editedValue(now, this._files.theirValue(op)))
    }
    const theirs = copyRecord(data) as GameProjectData
    applyRecordOp(theirs, op)
    return projectDigest(theirs) === projectDigest(data)
  }

  /** The friend removed what was changed here before they could see it. */
  private _sayRemoved(lost: LostEdit): void {
    this._events.emit('notice', removedNotice(lost, this.data))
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
        return this.sheets.putTheirSheet(id, value as SpriteSetData)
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
    if (picture) this._files.want([picture], from)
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
      this._keepOlderBeside(id)
      this._dropSpriteSet(id, 'friend')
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
    // One that may not go out, or is gone, is left out as on joining: they have the sheet, and are told.
    const picture = bytes ? GLib.base64_encode(asPng(bytes)) : ''
    if (data)
      broadcastSpriteSetAdd(this._session, { ...data, id }, picture, {
        isBack: true,
        drawn: this.pictures.copy(id),
        ...this._files.marksOfSheet({ ...data, id }),
      })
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
  applyRemoteSpriteSetAdd(
    sent: SpriteSetAddPayload,
    from?: string,
    afterwards: Afterwards = (run) => run(),
  ): Partial<SpriteSetAddPayload> | boolean {
    const resource = this.resource
    if (!resource?.data) return false
    const id = sent.data.id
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
    // Ours has every edit that is in theirs, and maybe one that is still on its way to them.
    const ours = sent.isBack ? this._sheetAsItWas(id) : null
    const payload = { ...sent, ...ours }
    // Both took it back, or it never went here.
    if (ours && this._isListed(id)) return ours
    if (!ours) this.pictures.forget(id)
    const picture = receivedFile(paths.imageFile, 'picture', payload.imageBase64)
    if (!picture) {
      console.warn('[ProjectStore] Left out the picture of a sprite set from a peer:', id)
      this._events.emit('notice', { kind: 'files-left-out', names: [payload.data.name || id] })
    } else if (!this.io.writeBinary(paths.image, picture)) {
      console.warn('[ProjectStore] Failed to write peer sprite-set image:', paths.image)
      this._events.emit('notice', { kind: 'sprite-set-save-failed' })
      return false
    }
    const theirs = withImagePath(this._files.theirSheet(payload.data, payload.marks), paths.imageFile)
    if (!writeSpriteSetDescriptor(this.io, paths.descriptor, theirs))
      this._events.emit('notice', { kind: 'sprite-set-save-failed' })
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
    const deleted = this._deletedSheets.get(id)
    this._deletedSheets.delete(id)
    // It is as it was, so nothing is left to bring back.
    if (ours) this.deleted.drop('sheet', id)
    // A friend who came while it was gone does not have it before it is passed on, and would leave it off the maps.
    if (payload.isBack && deleted) afterwards(() => this._putBackOnMaps(id, deleted.onMaps))
    void (async () => {
      await this._readBack(paths.descriptor, id, 'Peer', () => {
        if (!ours) this.pictures.takeOver(payload.drawn, id)
      })
      this._events.emit('sprite-sets-changed', { spriteSetId: id })
      const licence = licenceFileOf(`spritesets/${id}.json`, payload.data)
      if (licence) this._files.want([licence], from)
      if (deleted?.by === 'us') this._events.emit('notice', { kind: 'sheet-back', name: payload.data.name || id })
    })()
    return ours ?? true
  }

  /** A sheet that is here or was, as an add carries it; `null` when that is not known any more. */
  private _sheetAsItWas(id: string): Pick<SpriteSetAddPayload, 'data' | 'imageBase64' | 'drawn'> | null {
    const isHere = this._isListed(id)
    const sheet = isHere ? this._readSheet(id) : this._deletedSheets.get(id)
    // One that is here stays as it is, also when its picture is missing; one that is not is no use without.
    if (!sheet?.data || (!sheet.image && !isHere)) return null
    const imageBase64 = sheet.image ? GLib.base64_encode(asPng(sheet.image)) : ''
    return { data: { ...sheet.data, id }, imageBase64, drawn: this.pictures.copy(id) }
  }

  /** The sheet and its picture. One that is still being read is taken from its file. */
  private _readSheet(id: string): ReadSheet {
    const paths = this._spriteSetPaths(id)
    const data = this.resource?.spriteSets.get(id)?.data ?? (paths && this._readSpriteSetFile(paths.descriptor))
    return { data: data ?? undefined, image: paths && this.io.readBinary(paths.image) }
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
    const taken = isPack ? resource.spriteSets.keys() : [...this._namedSheets(resource), ...SHIPPED_SHEET_IDS]
    const id = uniqueIdFrom(data.id, new Set(taken), 'item', isPack ? undefined : this.idMark())
    const paths = spriteSetPaths(resource.path, id)
    const finalData = buildImportedSpriteSetData(data, id, paths.imageFile)
    const licence = licenceFileOf(`spritesets/${id}.json`, finalData)
    if (licence) this._files.own(licence)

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
    // A pack keeps its id, and this is a new one.
    this._deletedSheets.delete(id)
    this.pictures.forget(id)
    this._persistProject()
    // Sync to peers (chunked — carries the image bytes). Best-effort:
    // a read failure just means peers won't get this set live. Before it is
    // loaded here: from then on it can be edited, and an edit that overtakes
    // its sheet is lost for them.
    if (this._session) {
      const bytes = this.io.readBinary(paths.image)
      if (bytes)
        broadcastSpriteSetAdd(
          this._session,
          finalData,
          GLib.base64_encode(asPng(bytes)),
          this._files.marksOfSheet(finalData),
        )
    }
    await this._readBack(paths.descriptor, id, 'Imported')
    // Deleted meanwhile, or another game is open.
    if (resource !== this.resource || !this._isListed(id)) return null
    this._events.emit('sprite-sets-changed', { spriteSetId: id })
    if (!isShown)
      notify({
        kind: 'sprite-set-imported',
        name: spriteSetLabel(id, finalData),
        tilesetId: finalData.kind === 'tileset' ? id : null,
      })
    return { id, name: finalData.name }
  }

  /** The sheets there are, and the ones whose file is missing or that were deleted: those come back, and are not another picture then. */
  private _namedSheets(resource: GameProjectResource): string[] {
    const listed = [resource.data, ...this.mapDatas()].flatMap(
      ({ spriteSets }) => spriteSets?.map(({ id }) => id) ?? [],
    )
    // Tiles of a deleted map name them, too, and it can come back.
    const gone = this.deleted.list('sheet').map(({ sheet }) => sheet.id)
    return [...resource.spriteSets.keys(), ...listed, ...gone]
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
    options: { quiet?: boolean; isShown?: boolean } = {},
  ): Promise<{ spriteSetId: string } | null> {
    const resource = this.resource
    if (!resource?.data) return null
    let spriteSetId = pack.id
    if (!resource.data.spriteSets.some((s) => s.id === pack.id)) {
      const data = this._readSpriteSetFile(descriptorPath)
      if (!data) {
        if (!options.quiet) this._events.emit('notice', { kind: 'image-copy-failed' })
        return null
      }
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
   * the Sheets view never offers a delete affordance for them. It can come back
   * for a month, see {@link bringSheetBack}; `isUndo`: it was never more than a
   * step that is undone now.
   */
  deleteSpriteSet(id: string, { isUndo = false } = {}): UndoOffer | null {
    if (!this._isListed(id) || isUsed(this.sheetUsers(id))) return null
    const resource = this.resource
    const { data, image } = this._readSheet(id)
    this._keepOlderBeside(id)
    if (data && image && !isUndo) {
      const onMaps = this.mapDatas().filter(({ spriteSets }) => spriteSets?.some((ref) => ref.id === id))
      this.deleted.keep({ kind: 'sheet', sheet: { ...data, id }, onMaps: onMaps.map((map) => map.id) }, image)
    }
    this._dropSpriteSet(id, 'us')
    broadcastSpriteSetRemove(this._out, id)
    // As it is then: what the friend did to it in that moment may have come since.
    const deleted = () => (this.resource === resource && !this._isListed(id) ? this._deletedSheets.get(id) : undefined)
    return {
      // Without its picture there is no way back.
      left: () => !!deleted()?.data && !!deleted()?.image,
      undo: () => {
        const { data, image } = deleted() ?? {}
        if (!data || !image) return
        void this._bringSheetBack({ ...data, id }, image)
        if (this._isListed(id)) this.deleted.drop('sheet', id)
      },
    }
  }

  /** The sheets somebody deleted here. One that a friend sent back as it was is not among them. */
  sheetsToBringBack(): PartOf<'sheet'>[] {
    if (!this.data) return []
    return this.deleted.list('sheet').flatMap((part) => {
      const { id } = part.sheet
      if (this._isListed(id) && this._isKept(id, this._readSheet(id))) return []
      const { data } = this._remembered(id) ?? {}
      return [data ? { ...part, sheet: { ...data, id } } : part]
    })
  }

  /** The picture of a sheet of {@link sheetsToBringBack}. */
  pictureToBringBack(sheetId: string): Uint8Array | null {
    return this._remembered(sheetId)?.image ?? this.deleted.pictureOf('sheet', sheetId)
  }

  /** A sheet that is gone, as a friend remembers it too: that one has to come back, or the two would differ. */
  private _remembered(id: string): RememberedSheet | null {
    const sheet = this._isListed(id) ? null : this._deletedSheets.get(id)
    return sheet?.data && sheet.image ? sheet : null
  }

  /**
   * Bring a sheet of {@link sheetsToBringBack} back, on the maps that had it.
   * Beside another one with its id it gets one of its own. Answers the id once
   * its picture is loaded, `null` when it is not back.
   */
  async bringSheetBack(sheetId: string): Promise<string | null> {
    const kept = this.sheetsToBringBack().find(({ sheet }) => sheet.id === sheetId)
    const image = kept && this.pictureToBringBack(sheetId)
    if (!kept || !image) return null
    const sheet = this._isListed(sheetId) ? this._besideTheOther(kept.sheet) : kept.sheet
    const { id } = sheet
    // A friend may have put it on more maps since; after a start of the app nothing is known here.
    const remembered = this._deletedSheets.get(id) ?? { by: 'us', onMaps: new Set<string>(), data: sheet, image }
    for (const mapId of kept.onMaps) remembered.onMaps.add(mapId)
    this._deletedSheets.set(id, remembered)
    const isLoaded = this._bringSheetBack(sheet, image)
    // It is in the game before its picture is loaded, or it could not be written.
    if (!this._isListed(id)) return null
    // An older one of the same id stays in the list.
    if (isSameValue(this.deleted.find('sheet', sheetId)?.sheet, kept.sheet)) this.deleted.drop('sheet', sheetId)
    await isLoaded
    return id
  }

  /** Whether `sheet` is the one in the list of what was deleted. */
  private _isKept(id: string, sheet: ReadSheet): boolean {
    const image = this.deleted.pictureOf('sheet', id)
    return isSameSheet(id, sheet, { data: this.deleted.find('sheet', id)?.sheet, image })
  }

  /** The sheet `id` is about to go. Another one that had its id was deleted before: it needs one of its own to stay in the list. */
  private _keepOlderBeside(id: string): void {
    const older = this.deleted.find('sheet', id)
    if (older && !this._isKept(id, this._readSheet(id)))
      this.deleted.rename(older, { ...older, sheet: this._besideTheOther(older.sheet) })
  }

  /** `sheet` with an id and a name that no other has. */
  private _besideTheOther(sheet: SpriteSetData): SpriteSetData {
    const taken = this.resource ? this._namedSheets(this.resource) : []
    const id = uniqueIdFrom(sheet.id, new Set(taken), 'item', this.idMark())
    const names = [...(this.resource?.spriteSets.values() ?? [])].map(({ data }) => data.name)
    const name = names.includes(sheet.name) ? duplicateMapName(sheet.name, names, '%s') : sheet.name
    return { ...withImagePath(sheet, `${id}.png`), id, name }
  }

  private async _bringSheetBack(data: SpriteSetData, image: Uint8Array): Promise<void> {
    const { id } = data
    const resource = this.resource
    const paths = this._spriteSetPaths(id)
    if (!resource || !paths) return
    if (!this.io.writeBinary(paths.image, image) || !writeSpriteSetDescriptor(this.io, paths.descriptor, data)) {
      this._events.emit('notice', { kind: 'sprite-set-save-failed' })
      return
    }
    const onMaps = this._deletedSheets.get(id)?.onMaps ?? []
    this._deletedSheets.delete(id)
    resource.data.spriteSets.push({
      id,
      path: `./spritesets/${id}.json`,
      type: 'spriteset',
      firstGid: this._nextFirstGid(),
    })
    this._persistProject()
    broadcastSpriteSetAdd(this._session, data, GLib.base64_encode(asPng(image)), {
      isBack: true,
      drawn: this.pictures.copy(id),
      ...this._files.marksOfSheet(data),
    })
    this._putBackOnMaps(id, onMaps)
    await this._readBack(paths.descriptor, id, 'Imported')
    if (resource === this.resource && this._isListed(id)) this._events.emit('sprite-sets-changed', { spriteSetId: id })
  }

  private _putBackOnMaps(spriteSetId: string, mapIds: Iterable<string>): void {
    for (const mapId of mapIds) if (this.resource?.maps.has(mapId)) this._attachToMap(mapId, spriteSetId)
  }

  /**
   * The sheets that were deleted, as they have to be should they come back. Both
   * sides keep them, and edits that were on their way still go in: so both have
   * the same again, whoever takes it back. A friend who draws with one deleted
   * here sends it back, and that has to be said.
   */
  private readonly _deletedSheets = new Map<string, RememberedSheet>()

  private _isListed(id: string): boolean {
    return this.data?.spriteSets?.some((ref) => ref.id === id) ?? false
  }

  /** Take out a sheet nothing draws with: its files, and its name in the project and on every map. */
  private _dropSpriteSet(id: string, by: 'us' | 'friend'): void {
    const resource = this.resource
    if (!resource) return
    const onMaps = new Set<string>()
    this._deletedSheets.set(id, { by, onMaps, ...this._readSheet(id) })
    this._removeSpriteSetFiles(id)
    applySpriteSetRemove(resource.data, id)
    resource.spriteSets.delete(id)
    this._persistProject()
    for (const [mapId, map] of resource.maps) {
      const { mapData } = map
      if (!mapData?.spriteSets?.some((ref) => ref.id === id)) continue
      onMaps.add(mapId)
      // A map that still names it asks for its file the next time the game opens.
      mapData.spriteSets = mapData.spriteSets.filter((ref) => ref.id !== id)
      map.dropSpriteSet(id)
      this._persistMap(mapData)
    }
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
   * {@link duplicateMap}: allocate an id + a place on the atlas, let
   * `build` shape the map, then write-then-commit — file first, and
   * only once that succeeded the reference, the persist, the broadcast
   * and the event. Returns the new id, or `null` when the file could
   * not be written (nothing registered, nothing broadcast).
   */
  private _commitNewMap(name: string, build: (id: string, slot: { x: number; y: number }) => MapData): string | null {
    const id = uniqueMapId(name, this.takenMapIds(), this.idMark())
    const map = this._placed(build(id, freeAtlasSlot(buildAtlasScenes(this.mapDatas()))))
    const reference = withTypedName(mapReferenceFor(id, name, `./maps/${id}.json`), null, name, this.languages())
    return this.putMap(reference, map) ? id : null
  }

  /** The ids no new map may get: those of the maps there are, of their files, and of deleted ones that doors still name. */
  takenMapIds(): Set<string> {
    const maps = this.data?.maps ?? []
    const files = maps.map(({ path }) => GLib.path_get_basename(path).replace(/\.json$/, ''))
    const gone = this.deleted.list('map').map(({ reference }) => reference.id)
    return new Set([...maps.map(({ id }) => id), ...files, ...gone])
  }

  /** Adds a map that is ready, with an id that is none of {@link takenMapIds}. `false` when its file could not be written. */
  putMap(reference: MapReference, mapData: MapData): boolean {
    const data = this.data
    const paths = this._mapPaths(reference.id)
    if (!data || !paths) return false
    if (!writeMapData(this.io, paths.project, paths.file, mapData)) {
      this._events.emit('notice', { kind: 'map-save-failed' })
      return false
    }
    applyMapCreate(data, reference)
    this._persistProject()
    broadcastMapCreate(this._session, reference, mapData)
    this._takeNewMap(mapData)
    this.deleted.drop('map', reference.id)
    this._events.emit('maps-changed', { added: reference.id })
    return true
  }

  /** A new map where somebody looks, if the World page knows where that is. */
  private _placed(map: MapData): MapData {
    const corner = this.placeForNewMap?.(buildAtlasScenes([map])[0])
    if (!corner) return map
    const { x, y } = savedAtlasPlace(map, corner)
    return { ...map, editorData: { ...map.editorData, atlasX: x, atlasY: y } }
  }

  /**
   * Drop a map everywhere it is held — reference, live resource entry,
   * its file — then persist and notify. Shared by the local
   * {@link removeMap} and the inbound `__project/map.remove`, so both
   * paths leave exactly the same state behind. Returns whether anything
   * was removed; does NOT broadcast (the local caller does).
   */
  private _applyMapRemoval(
    mapId: string,
    { wasLedTo, byPeer = false, passOn = () => {} }: { wasLedTo: boolean; byPeer?: boolean; passOn?: () => void },
  ): boolean {
    const data = this.data
    // The reference that names the file goes with the map.
    const paths = this._mapPaths(mapId)
    const wasStart = this.startMapId() === mapId
    const kept = this._asDeleted(mapId, wasLedTo)
    if (!data || !applyMapRemove(data, mapId)) return false
    if (kept) this.deleted.keep(kept)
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

  private _asDeleted(mapId: string, wasLedTo: boolean): PartToKeep | null {
    const maps = this.data?.maps ?? []
    const index = maps.findIndex(({ id }) => id === mapId)
    // A friend can delete the map that is open here, with a stroke that is in no file yet.
    this.liveEngine()?.gameProjectResource?.getMapResource?.(mapId)?.syncShadowToMapData()
    const mapData = this.mapDatas().find(({ id }) => id === mapId)
    if (index < 0 || !mapData) return null
    const followedBy = maps.slice(index + 1).map(({ id }) => id)
    return { kind: 'map', reference: maps[index], mapData, followedBy, wasLedTo }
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

  /** Sheets that are being loaded; an edit a peer makes of one waits for it. */
  private readonly _sheetsLoading = new Map<string, Promise<void>>()

  /**
   * {@link _loadSpriteSetLive}, with edits of the sheet waiting until it is there and `first` is done.
   * A sheet that is deleted and taken back while it is being read is read twice. Only the last one counts:
   * what somebody did to the sheet of the first would be gone when the second takes its place.
   */
  private async _readBack(
    descriptorPath: string,
    id: string,
    origin: 'Peer' | 'Imported',
    first: () => void = () => {},
  ): Promise<void> {
    const isLast = () => this._sheetsLoading.get(id) === loading
    const loading: Promise<void> = this._loadSpriteSetLive(descriptorPath, id, origin, isLast).then(first)
    this._sheetsLoading.set(id, loading)
    await loading
    if (isLast()) this._sheetsLoading.delete(id)
    else await this._sheetsLoading.get(id)
  }

  /**
   * Load a freshly-written descriptor into the live resource map so the
   * set is usable without reopening the project. Best-effort: a load
   * failure leaves the files + the reference in place, only the live
   * preview is missing until the project is reopened.
   */
  private async _loadSpriteSetLive(
    descriptorPath: string,
    id: string,
    origin: 'Peer' | 'Imported',
    isLast: () => boolean,
  ): Promise<void> {
    const resource = this.resource
    if (!resource) return
    try {
      const engineSet = new SpriteSetResource(descriptorPath, { headless: false })
      await engineSet.load()
      // Deleted while it loaded, and maybe taken back.
      if (!isLast() || !resource.data.spriteSets.some((ref) => ref.id === id)) return
      resource.spriteSets.set(id, engineSet)
      // One can name the sheet since before it was here.
      for (const map of resource.maps.values()) map.takeSpriteSets()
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

/**
 * Whether an edit of a sheet makes another picture of it and does not say which
 * tiles are one picture: an app of yesterday does not take care of that.
 */
function bringsPictures({ payload: { data, before, pictures } }: SpriteSetUpdateOp): boolean {
  return !data.pieces && ((pictures?.length ?? 0) > 0 || data.sprites?.length !== before?.sprites?.length)
}
