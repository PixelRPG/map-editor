import GLib from '@girs/glib-2.0'
import {
  type AudioSettings,
  applyCreditsSet,
  applySoundsSet,
  applyTaskOrder,
  applyEntityRemove,
  applyEntityUpsert,
  applyGameSystemsSet,
  applyLanguagesSet,
  applyUiSet,
  isOfNewerMaker,
  isPlainFilename,
  applyMoreHeroesSet,
  applyPlayerSet,
  applyProjectMetaUpdate,
  applyRecordOp,
  applySpriteSetRemove,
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
  type JoinedCommand,
  newIdMark,
  type FlagData,
  type FlagKind,
  type FlagScope,
  findSoundUsages,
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
  isSkinFile,
  isSkinFilePath,
  MAX_SKIN_FILE_BYTES,
  projectPathFrom,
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
  MAP_REMOVE_KIND,
  type MapBounds,
  type MapData,
  type MissingPicture,
  type ProjectOp,
  SPRITESET_PIXELS_KIND,
  SPRITESET_REMOVE_KIND,
  SPRITESET_UPDATE_KIND,
  type ValueOp,
  type ValueRef,
  isStepStroke,
  allMovesOf,
  sheetOfValue,
  type SheetMoves,
  valueRefOf,
  type SpriteSetPixelsOp,
  type SpriteSetData,
  type SpriteSetReference,
  type SpriteSetUpdateOp,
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
  type MapName,
  type Named,
  sameJsonValue,
  withGameNames,
  withNameText,
  withTypedName,
} from '@pixelrpg/engine'
import { importedSound, soundChoices, soundFileExtension } from '@pixelrpg/gjs/sound-picker'
import { uiLanguage } from '@pixelrpg/gjs/ui-locale'
import { closedMapsOf } from './closed-maps.ts'
import { GameMaps } from './game-maps.ts'
import { ComingSheets } from './coming-sheets.ts'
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
  commandOnMap,
  stepOnMaps,
  type StepWaits,
  takeStepBack,
} from './own-map-edit.ts'
import { type ChangedRecord, OneStep } from './one-step.ts'
import { askersFor } from './people-asked-for.ts'
import { neededBy } from './things-steps-need.ts'
import { NEW_WEAPON_STRENGTH, newItem } from './new-item.ts'
import { type PlacedThing, placesOf, puttingBack, takenThingIds, takingOff } from './placed-things.ts'
import type { RoutineEditResult, RoutineRemoveResult } from './routines-edit.ts'
import { type FlagEditResult, type FlagRemoveResult, newFlag } from './flags-edit.ts'
import type { ItemEditResult, ItemRemoveResult } from './items-edit.ts'
import { type LoadedProject } from './project-loader.ts'
import { mergePackCredit } from './starter-packs.ts'
import {
  bindProjectSinks,
  broadcastCredits,
  broadcastSkinPicture,
  broadcastSounds,
  broadcastEntityRemove,
  broadcastEntityUpsert,
  broadcastTaskOrder,
  broadcastGameSystems,
  broadcastLanguages,
  broadcastUi,
  broadcastMoreHeroesSet,
  broadcastPlayerSet,
  broadcastProjectMeta,
  broadcastSpriteSetAdd,
  broadcastSpriteSetRemove,
  broadcastTitle,
  type ProjectOpSender,
  type ProjectSyncSession,
  startOf,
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
import type { EntityLibraryChangeSource, ProjectSaveNotice, ProjectStoreEvents } from './project-store-events.ts'
import {
  FLAGS,
  ITEMS,
  type ListPorts,
  putInList,
  ROUTINES,
  TASKS,
  takeOutIfUnused,
  takeOutOfList,
} from './project-store-lists.ts'
import {
  DEFAULT_PROJECT_STORE_IO,
  deleteSpriteSetFiles,
  insideGame,
  newSkinPicturePath,
  projectFile,
  type ProjectStoreIo,
  readSpriteSetDescriptor,
  type SpriteSetPaths,
  spriteSetPaths,
  writeProjectData,
  writeSkinPicture,
  writeSpriteSetDescriptor,
} from './project-store-persistence.ts'
import { gidSpanOf, orderSpriteSetReferences } from './project-store-sprite-sets.ts'
import { contentMark } from './content-mark.ts'
import { type DrawnSheet, PictureEdits } from './picture-edits.ts'
import { SheetEdits } from './sheet-edits.ts'
import { collectLost, overruledNotice, removedNotice, writtenOverNotice } from './lost-words.ts'
import { SessionLines } from './session-lines.ts'
import { SharedFiles } from './shared-files.ts'
import { isUsed, type PictureRef, type SheetUsers, sheetUsers } from './sheet-users.ts'
import { SheetsOnMaps } from './sheets-on-maps.ts'
import { namesFollowLanguage, speakersFollow } from './text-places.ts'
import { TypedEmitter } from './typed-emitter.ts'
import type { UndoOffer } from './undo-toasts.ts'
import { DeletedParts } from './deleted-parts.ts'
import { DeletedSheets, type ReadSheet } from './deleted-sheets.ts'
import { DeletionSteps } from './deletion-steps.ts'
import { spriteSetLabel } from './figures.ts'
import { type LeftToDo, meantSoKey } from './left-to-do.ts'
import { shopsInGame } from './shops-in-game.ts'
import { askedOptions } from './question-choices.ts'

export { uniqueIdFrom } from './project-store-sprite-sets.ts'
export type { ProjectStoreIo } from './project-store-persistence.ts'
export type { ProjectSyncSession } from './project-store-broadcast.ts'
export type { EntityLibraryChangeSource, ProjectStoreEvents, ProjectStoreNotice } from './project-store-events.ts'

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
 *   - sprite-set CRUD (delete / reorder here, how one comes in {@link ComingSheets},
 *     edits of one in {@link SheetEdits}, which map has which in {@link SheetsOnMaps})
 *     including the on-disk `<id>.png` + `<id>.json` pair,
 *   - map CRUD including the on-disk `maps/<id>.json`, in {@link GameMaps},
 *   - the collab broadcast for all of the above
 *     (`project-store-broadcast.ts`), and
 *   - the application of inbound peer ops (the single-applier role) —
 *     {@link applyRemoteProjectOp} / {@link ComingSheets.receive} /
 *     {@link GameMaps.applyRemoteMapCreate} / {@link applyRemoteSkinPicture}.
 *
 * The class itself is the coordinator: it holds the state, the write
 * ORDER and the event emission. The decisions each step makes are pure
 * module functions in the `project-store-*` siblings and `lost-words.ts`
 * (data transforms, wire construction, disk paths, what a person is told)
 * so they unit-test without a project, a session or a filesystem. What has
 * state of its own that nobody else needs, or is a concern of its own, is a
 * part: {@link SheetEdits}, {@link GameMaps}, {@link SharedFiles} and {@link SessionLines}.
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
 *   write-then-commit, see {@link GameMaps}. The file is written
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
  /** Which sheets lie ready on which map. */
  readonly mapSheets: SheetsOnMaps
  /** Every way a sheet comes into the game: by hand, in a starter pack, from a friend, or back. */
  readonly comingSheets: ComingSheets
  /** The sheets that were deleted, as they would come back. {@link ComingSheets.bringBack} does it. */
  readonly deletedSheets: DeletedSheets
  /** Which maps there are, where the game starts, and the name, music and mood of each. */
  readonly maps: GameMaps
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
        settled: (...sheet) => this.pictures.steps.settled(...sheet),
      },
      this._events,
    )
    this.mapSheets = new SheetsOnMaps(
      {
        resource: () => this.resource,
        maps: () => this.mapDatas(),
        liveEngine: () => this.liveEngine(),
        isThere: (id) => this._isListed(id),
        gidSpan: (id) => gidSpanOf(this.resource?.spriteSets, id),
        save: (map) => this.maps.persistMap(map),
        out: () => this._out,
      },
      this._events,
    )
    this.deletedSheets = new DeletedSheets({
      parts: this.deleted,
      isThere: (id) => this._isListed(id),
      read: (id) => this._readSheet(id),
      beside: (sheet) => this.comingSheets.beside(sheet),
      takeTheirPictures: (...args) => this.sheets.takeTheirPictures(...args),
      settled: (...sheet) => this.pictures.steps.settled(...sheet),
    })
    this.maps = new GameMaps(
      {
        io: () => this.io,
        resource: () => this.resource,
        stepPorts: () => this._stepPorts(),
        maps: () => this.mapDatas(),
        liveEngine: () => this.liveEngine(),
        session: () => this._session,
        out: () => this._out,
        idMark: () => this.idMark(),
        languages: () => this.languages(),
        saveProject: () => this._persistProject(),
        deleted: this.deleted,
        deletedSheets: this.deletedSheets,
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
        putStep: (id, data) => (this._isListed(id) ? this.sheets : this.deletedSheets).putStep(id, data),
      },
      this._events,
    )
    this.comingSheets = new ComingSheets(
      {
        io: () => this.io,
        resource: () => this.resource,
        maps: () => this.mapDatas(),
        session: () => this._session,
        idMark: () => this.idMark(),
        isThere: (id) => this._isListed(id),
        paths: (id) => this._spriteSetPaths(id),
        read: (id) => this._readSheet(id),
        saveProject: () => this._persistProject(),
        addCredit: (credit) => {
          const credits = mergePackCredit(this.credits(), credit)
          if (credits !== this.credits()) this.setCredits(credits)
        },
        files: this._files,
        pictures: this.pictures,
        mapSheets: this.mapSheets,
        deletedSheets: this.deletedSheets,
        deleted: this.deleted,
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

  /** What {@link refOptions} answers may have changed: ask it again. Said once for a step, however much changed in it. */
  onChoicesChanged(listener: () => void): void {
    this._events.onAnyOf(CHOICE_EVENTS, listener)
  }

  /** The window tells it for the open map, which is edited in its engine. */
  thingsChanged(): void {
    this._events.emit('things-changed', undefined)
  }

  /** Who else builds right now, `null` alone. */
  readonly people = () => this._session?.awareness ?? null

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
    this.deletedSheets.clear()
    this.pictures.clear()
    this.goneThings.clear()
    this.deletionSteps.clear()
    this._oneStep.clear()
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
    this._sayOfNewer((project?.resource.data?.entityLibrary ?? []).filter(isOfNewerMaker))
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
   * applier of inbound project ops; `null` is editing alone.
   */
  setCollabSession(session: ProjectSyncSession | null): void {
    if (session !== this._session) this._lines.attach(session)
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
            spriteSetAdd: (payload, from, afterwards) => this.comingSheets.receive(payload, from, afterwards),
            mapCreate: (payload) => this.maps.applyRemoteMapCreate(payload),
            skinPicture: (payload) => this.applyRemoteSkinPicture(payload),
            closedMaps: this._closedMaps(this._project.resource),
            projectRecord: this._lines.sharedRecord(this._project.resource.data, {
              valueNow: (ref) => this._valueNow(ref),
              isLoading: () => this.comingSheets.isLoading,
              isFetching: (line) => this._files.isFetching(line),
              gone: (line) => this._files.gone(line),
            }),
            drawn: this.pictures,
            isWritingOver: () => this.isWritingOver(),
            mapWrittenOver: (mapId, command) => this._mapWrittenOver(mapId, command),
            mapEditLost: (lost) => this._sayRemoved(lost),
            mapOverruled: (all) => {
              const notice = overruledNotice(all)
              if (notice) this._events.emit('notice', notice)
            },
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
        ? {
            maps: this._closedMaps(resource),
            engine: this.liveEngine(),
            session: this._session,
            step: this._oneStep.current,
          }
        : null
  }

  private readonly _oneStep = new OneStep({
    data: () => this.data,
    histories: () => this._project?.editHistories,
    sayingOnce: (run) => this._events.together(run),
    save: () => this._persistProject(),
    put: (record) => this._putRecord(record),
  })

  /** Make several changes that are one for whoever makes them, see {@link OneStep}. */
  asOneStep<T>(run: () => T): T {
    return this._oneStep.make(run)
  }

  /** What changed in the lists of the project with `step` of a map. */
  recordsOf(step: Command): readonly ChangedRecord[] {
    return this._oneStep.recordsOf(step)
  }

  /** `go` takes `step` of the open map back or does it again. Do the same with what changed in the project with it. */
  takeRecords<T>(which: 'undo' | 'redo', step: Command, go: () => T): T {
    return this._oneStep.take(which, step, go)
  }

  /** Only what differs between the two, so what somebody changed since stays. */
  private _putRecord({ list, before, after }: ChangedRecord): void {
    const { data } = this
    if (list === 'items') this.upsertItem(after, before)
    else if (list === 'routines') this.upsertRoutine(after, before)
    else if (list === 'tasks') this.upsertTask(after, before)
    else if (data && this._storeEntity(data, after, before) !== false) {
      this._persistProject()
      this._events.emit('entity-library-changed', { source: 'game' })
    }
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
    return commandOnMap(this._mapEditPorts(), place.mapId, takingOff(place))
  }

  /** Put them back where they were. The commands that did it. */
  putOnMaps(places: readonly PlacedThing[]): Command[] {
    return places.flatMap((place) => commandOnMap(this._mapEditPorts(), place.mapId, puttingBack(place)) ?? [])
  }

  /** The ids of things that are gone, and that an Undo can still bring back to their place on a map. */
  readonly goneThings = new Set<string>()

  /** The ids a new thing must not get, see {@link takenThingIds}. */
  takenThingIds(): Set<string> {
    // Those on a deleted map too: it comes back with whatever has their ids then.
    const maps = [...this.mapDatas(), ...this.deleted.list('map').map(({ mapData }) => mapData)]
    const taken = this.data ? takenThingIds(this.data, maps) : []
    // Whatever still names a deleted one finds it again when it comes back.
    const canComeBack = this.deleted.list('entity').map(({ entity }) => entity.id)
    return new Set([...taken, ...canComeBack, ...this.goneThings])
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

  /** Take a step back while it is the newest one of its map. */
  undoStep(mapId: string, command: Command): boolean {
    return undoStep(this._stepPorts(), mapId, command)
  }

  /** One step of somebody with `origin` on several maps, see {@link stepOnMaps}. */
  stepOnMaps(edits: readonly JoinedCommand[], origin: string, prepare: () => void): Command | StepWaits {
    return stepOnMaps(this._stepPorts(), edits, origin, prepare)
  }

  /** Take it back, whatever was done after it, see {@link takeStepBack}. */
  takeStepBack(step: Command): boolean {
    return takeStepBack(this._stepPorts(), step)
  }

  /** Whether `step` is done on some map and can be taken back. */
  isStepDone(step: Command): boolean {
    return this._project?.editHistories.isDone(step) ?? false
  }

  /** The map `mapId` as it is right now, with what was painted a moment ago. */
  mapNow(mapId: string): MapData | null {
    return this._mapWithPaint(mapId)
  }

  /** Whether `command` still is what an undo on this map would take back. */
  isNewestStep(mapId: string, command: Command): boolean {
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
    return this._oneStep.together(() => this._putLanguages(languages))
  }

  private _putLanguages(languages: ProjectLanguages): boolean {
    const data = this.data
    if (!data) return false
    const { default: first, others } = this.languages()
    if (!applyLanguagesSet(data, languages)) return false
    this._persistProject()
    broadcastLanguages(this._out, this.languages(), data.plainTextLanguage, { default: first, others })
    // An arrow on the map would call everybody by the other language again, and leave this one the first.
    if (this.languages().default !== first)
      this._oneStep.make(() => namesFollowLanguage(this, first), { undoable: false })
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
  } & ReturnType<ProjectStore['soundOptions']> {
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
      ...this.soundOptions(),
    }
  }

  /** The part of {@link refOptions} for who asks for a sound alone: the rest goes through every map. */
  soundOptions(): {
    sounds: { value: string; label: string; kind: SoundKind }[]
    previewSound: (soundId: string) => void
    stopSound: () => void
  } & SoundWays {
    return {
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
    return this.asOneStep(() => this._putEntities(edited, source, from))
  }

  private _putEntities(
    edited: readonly EntityDefinition[],
    source: EntityLibraryChangeSource,
    from: readonly EntityDefinition[],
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
    for (const previous of stored) if (previous) speakersFollow(this, previous, source)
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
      this.goneThings.add(id)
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

  private readonly _listPorts: ListPorts = {
    data: () => this.data,
    maps: () => this.mapDatas(),
    out: () => this._out,
    save: () => this._persistProject(),
    say: (changed) => this._events.emit(changed, undefined),
  }

  /** The project's flags in file order; empty for a project without any. */
  flags(): readonly FlagData[] {
    return this.data?.flags ?? []
  }

  /** Create or replace a flag by id. `previous` is the undo step, see {@link putInList}. */
  upsertFlag(flag: FlagData, from?: FlagData): FlagEditResult | null {
    const put = putInList(this._listPorts, FLAGS, flag, from)
    return put && { flag: put.stored, previous: put.previous }
  }

  /** Remove a flag, unless a door, chest or state still names it. */
  removeFlag(flagId: string): FlagRemoveResult {
    return takeOutIfUnused(this._listPorts, FLAGS, flagId)
  }

  /** The project's items in file order; empty for a project without any. */
  items(): readonly ItemDefinition[] {
    return this.data?.items ?? []
  }

  /** Create or replace an item by id. `previous` is the undo step, see {@link putInList}. */
  upsertItem(item: ItemDefinition, from?: ItemDefinition): ItemEditResult | null {
    const put = putInList(this._listPorts, ITEMS, item, from)
    return put && { item: put.stored, previous: put.previous }
  }

  /** Remove an item, unless a chest, drop or condition still names it. */
  removeItem(itemId: string): ItemRemoveResult {
    return takeOutIfUnused(this._listPorts, ITEMS, itemId)
  }

  /** The project's routines in file order; empty for a project without any. */
  routines(): readonly RoutineDefinition[] {
    return this.data?.routines ?? []
  }

  /** Create or replace a routine by id. `previous` is the undo step, see {@link putInList}. */
  upsertRoutine(routine: RoutineDefinition, from?: RoutineDefinition): RoutineEditResult | null {
    const put = putInList(this._listPorts, ROUTINES, routine, from)
    return put && { routine: put.stored, previous: put.previous }
  }

  /** Remove a routine, unless something still calls it. */
  removeRoutine(routineId: string): RoutineRemoveResult {
    return takeOutIfUnused(this._listPorts, ROUTINES, routineId)
  }

  /** What there is to do, in the author's order; empty for a project without any. */
  tasks(): readonly TaskData[] {
    return this.data?.tasks ?? []
  }

  /** Create or replace a task by id. `previous` is the undo step, see {@link putInList}. */
  upsertTask(task: TaskData, from?: TaskData): { task: TaskData; previous: TaskData | null } | null {
    const put = putInList(this._listPorts, TASKS, task, from)
    return put && { task: put.stored, previous: put.previous }
  }

  /** Remove a task. Returns it, `null` if there was none. */
  removeTask(taskId: string): TaskData | null {
    return takeOutOfList(this._listPorts, TASKS, taskId)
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
  // Maps and the title
  // ────────────────────────────────────────────────────────────

  /** Every loaded map's data, in project order. */
  mapDatas(): MapData[] {
    const maps = this.resource?.maps
    return maps ? [...maps.values()].flatMap((m) => (m.mapData ? [m.mapData] : [])) : []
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
      this.maps.applyRemoteMapEditorData(op.payload)
      this._lines.passOn(op, from)
    } else if (op.kind === FILE_WANTED_KIND) {
      this._files.give(op, from)
    } else if (op.kind === FILE_PART_KIND) {
      this._files.take(op, from)
    } else if (op.kind === MAP_REMOVE_KIND) {
      const renamed = this._lines.order(from).renamedUnder(op)
      const isRemoved = this.maps.applyMapRemoval(op.payload.mapId, {
        wasLedTo: this.maps.mapsLeadingTo(op.payload.mapId).length > 0,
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
    const lost = collectLost((notice) => this._events.emit('notice', notice))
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
   * An edit of a value beside the record: a map's name, music or mood, the
   * start map, a sheet. {@link RecordOrder} says what the value has to be, so
   * both sides end with the same one whichever edit arrived first.
   */
  private _applyRemoteValue(op: ValueOp, from?: string): void {
    const ref = valueRefOf(op)
    const sheetId = sheetOfValue(ref)
    const loading = sheetId === null ? undefined : this.comingSheets.loading(sheetId)
    if (loading) {
      void loading.then(() => this._applyRemoteValue(op, from))
      return
    }
    const deleted = sheetId === null ? undefined : this.deletedSheets.of(sheetId)
    if (!deleted && op.kind === SPRITESET_UPDATE_KIND && bringsPictures(op)) this.sheets.keepBorrowed(ref.id)
    const now = this._valueNow(ref, deleted?.data)
    const lost = collectLost((notice) => this._events.emit('notice', notice))
    const order = this._lines.order(from)
    const edited = order.receiveValue(now, this._files.theirValue(op), lost.tell)
    this._lines.passOn(op, from)
    const next =
      ref.what === 'map-sheets'
        ? this.deletedSheets.withoutGone(
            ref.id,
            edited as SpriteSetReference[],
            now as SpriteSetReference[] | undefined,
          )
        : edited
    if (order.strokesUnder(op, now, next).length > 0) this._events.emit('notice', { kind: 'step-gone' })
    if (isSameValue(now, next)) return
    if (deleted) {
      this.deletedSheets.edit(deleted, op, next)
      return
    }
    const oldPicture = op.kind === SPRITESET_UPDATE_KIND ? this.sheets.takeTheirPictures(op.payload, now, next) : null
    if (!this._putValue(ref, next)) {
      if (ref.what === 'start-map') this.maps.tellStart()
      if (oldPicture) this.sheets.putPictureBack(ref.id, oldPicture)
      return
    }
    if (oldPicture) void this.sheets.reloadPictures(ref.id)
    if (ref.what === 'title') this._wantTitlePicture(from)
    if (!order.isOurLoss(op) || !lost.say()) this._writtenOver(op)
  }

  /** What a friend drew. A sheet that is being read just now has to be there first. */
  private _applyRemotePixels(op: SpriteSetPixelsOp, from?: string): void {
    const loading = this.comingSheets.loading(op.payload.spriteSetId)
    if (loading) {
      void loading.then(() => this._applyRemotePixels(op, from))
      return
    }
    if (isStepStroke(op)) this._lines.order(from).receiveStroke(op)
    this.pictures.receive(op)
    this._lines.passOn(op, from)
  }

  /** The sheet somebody draws on, also when it was deleted here: it has that when it comes back. */
  private _drawnSheet(id: string): DrawnSheet | null {
    if (!this._isListed(id)) return this.deletedSheets.drawn(id)
    const data = this.resource?.spriteSets.get(id)?.data
    const file = this.sheets.pictureFile(id)
    return data && file ? { data, file } : null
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

  private _valueNow(ref: ValueRef, sheet = this.resource?.spriteSets.get(sheetOfValue(ref) ?? '')?.data): unknown {
    const { what, id } = ref
    switch (what) {
      case 'map-name':
        return this.maps.mapName(id)
      case 'map-music':
        return this.maps.mapMusic(id)
      case 'map-mood':
        return this.maps.mapMood(id)
      case 'map-sheets':
        return this.resource?.maps.get(id)?.mapData?.spriteSets
      case 'start-map':
        return this.maps.startMapId()
      case 'title':
        return this.title()
      case 'sheet':
        return sheet
      case 'moves':
        return allMovesOf(sheet)
    }
  }

  /** Answers whether it was stored: what a peer sends may be nothing the file takes. */
  private _putValue({ what, id }: ValueRef, value: unknown): boolean {
    switch (what) {
      case 'map-name':
        return this.maps.putMapName(id, value as MapName)
      case 'map-music':
        return this.maps.putMapMusic(id, value as MapMusic | null)
      case 'map-mood':
        return this.maps.putMapMood(id, value as MapMood | null)
      case 'map-sheets':
        return this.mapSheets.set(id, value as SpriteSetReference[])
      case 'start-map':
        return this.maps.putStartMap(value as string)
      case 'title':
        return this._putTitle(value as TitleConfig | null)
      case 'sheet':
        return this.sheets.putTheirSheet(id, value as SpriteSetData)
      case 'moves':
        return this.sheets.putTheirMoves(id, value as SheetMoves)
    }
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
   * A peer deleted a sheet nothing drew with on their side. Whoever draws with
   * it by now keeps it and sends it back, so both have it, whichever came
   * first. Idempotent. Answers whether it is gone.
   */
  private _applyRemoteSpriteSetRemove(id: string): boolean {
    if (!this._isListed(id)) return false
    if (!isUsed(this.sheetUsers(id))) {
      this._events.emit('notice', { kind: 'sheet-deleted', name: this._sheetName(id), spriteSetId: id })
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
    this.mapSheets.tellAgain(id)
  }

  private _sheetName(id: string): string {
    return spriteSetLabel(id, this.resource?.spriteSets.get(id)?.data)
  }

  /** The sheet and its picture. One that is still being read is taken from its file. */
  private _readSheet(id: string): ReadSheet {
    const paths = this._spriteSetPaths(id)
    const data = this.resource?.spriteSets.get(id)?.data ?? (paths && readSpriteSetDescriptor(paths.descriptor))
    return { data: data ?? undefined, image: paths && this.io.readBinary(paths.image) }
  }

  // ────────────────────────────────────────────────────────────
  // Sprite-set CRUD
  // ────────────────────────────────────────────────────────────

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
   * for a month, see {@link ComingSheets.bringBack}; `isUndo`: it was never more than a
   * step that is undone now.
   */
  deleteSpriteSet(id: string, { isUndo = false } = {}): UndoOffer | null {
    if (!this._isListed(id) || isUsed(this.sheetUsers(id))) return null
    const resource = this.resource
    if (!isUndo) {
      const onMaps = this.mapDatas().filter(({ spriteSets }) => spriteSets?.some((ref) => ref.id === id))
      this.deletedSheets.keep(
        id,
        this._readSheet(id),
        onMaps.map((map) => map.id),
      )
    }
    this._dropSpriteSet(id, 'us')
    broadcastSpriteSetRemove(this._out, id)
    // As it is then: what the friend did to it in that moment may have come since.
    const deleted = () => (this.resource === resource ? this.deletedSheets.of(id) : undefined)
    return {
      // Without its picture there is no way back.
      left: () => !!deleted()?.data && !!deleted()?.image,
      undo: () => {
        const { data, image } = deleted() ?? {}
        if (!data || !image) return
        void this.comingSheets.comeBack({ ...data, id }, image)
        if (this._isListed(id)) this.deleted.drop('sheet', id)
      },
    }
  }

  private _isListed(id: string): boolean {
    return this.data?.spriteSets?.some((ref) => ref.id === id) ?? false
  }

  /** Take out a sheet nothing draws with: its files, and its name in the project and on every map. */
  private _dropSpriteSet(id: string, by: 'us' | 'friend'): void {
    const resource = this.resource
    if (!resource) return
    const onMaps = new Set<string>()
    this.deletedSheets.goes(id, { by, onMaps, ...this._readSheet(id) })
    this._removeSpriteSetFiles(id)
    applySpriteSetRemove(resource.data, id)
    resource.spriteSets.delete(id)
    this._persistProject()
    for (const mapId of this.mapSheets.dropFromAll(id)) onMaps.add(mapId)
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

  /**
   * Serialise the in-memory `GameProjectData` back to disk. Best-
   * effort — the in-memory state still updates so the UI doesn't snap
   * back to old values. A failure is told once, until its cause changes.
   */
  private _persistProject(): void {
    if (this._oneStep.savesLater()) return
    const resource = this.resource
    if (!resource?.data) return
    const { written, heldBack, ofNewer } = writeProjectData(this.io, resource.path, resource.data)
    const [first] = heldBack
    const before = this._unsaved
    this._unsaved = !written
      ? { kind: 'project-save-failed' }
      : first
        ? { kind: 'entity-save-failed', entityId: first.id, name: first.name }
        : null
    const isNew = before?.kind !== this._unsaved?.kind || entityOf(before) !== entityOf(this._unsaved)
    if (this._unsaved && isNew) this._events.emit('notice', this._unsaved)
    this._sayOfNewer(ofNewer)
  }

  /** The files of the games it was said of, once each as long as the app runs. */
  private readonly _saidOfNewer = new Set<string>()

  private _sayOfNewer(entities: readonly EntityDefinition[]): void {
    const path = this.resource?.path
    if (path === undefined || entities.length === 0 || this._saidOfNewer.has(path)) return
    this._saidOfNewer.add(path)
    this._events.emit('notice', { kind: 'of-newer-maker', names: entities.map(({ name }) => name) })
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
 * Whether an edit of a sheet makes another picture of it and does not say which
 * tiles are one picture: an app of yesterday does not take care of that.
 */
function bringsPictures({ payload: { data, before, pictures } }: SpriteSetUpdateOp): boolean {
  return !data.pieces && ((pictures?.length ?? 0) > 0 || data.sprites?.length !== before?.sprites?.length)
}
