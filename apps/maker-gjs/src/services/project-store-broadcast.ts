import {
  type Command,
  type LostEdit,
  type Overruled,
  type CommandDirection,
  type CreditEntry,
  createCreditsSetOp,
  createEntityRemoveOp,
  createFlagRemoveOp,
  createFlagUpsertOp,
  createItemRemoveOp,
  createItemUpsertOp,
  createRoutineRemoveOp,
  createRoutineUpsertOp,
  createEntityUpsertOp,
  createGameSystemsSetOp,
  createLanguagesSetOp,
  createMapRemoveOp,
  createMapMoodSetOp,
  createMapMusicSetOp,
  createMapSpriteSetsSetOp,
  createMapRenameOp,
  type MapName,
  createMoreHeroesSetOp,
  createPlayerSetOp,
  createProjectMetaUpdateOp,
  createSoundsSetOp,
  createSpriteSetRemoveOp,
  createSpriteSetUpdateOp,
  createStartupSetOp,
  createTitleSetOp,
  createUiSetOp,
  type EntityDefinition,
  type FileWantedOp,
  type FlagData,
  type ItemDefinition,
  createTaskOrderOp,
  createTaskRemoveOp,
  createTaskUpsertOp,
  type RoutineDefinition,
  type TaskData,
  type GameProjectData,
  type MapCreatePayload,
  type ProjectLanguages,
  type MapData,
  type MapMood,
  type MapMusic,
  type MapReference,
  type AwarenessManager,
  type SpriteSetReference,
  type ProjectOp,
  type RecordCounts,
  type ProjectMeta,
  type SkinPicturePayload,
  type SoundEntry,
  type NewSheetPicture,
  type SpriteSetAddPayload,
  type SpriteSetData,
  type TitleConfig,
  type UiSetPayload,
  type PictureTurn,
  createSpriteSetMovesOp,
  isOwnMovement,
  type PictureMovement,
  withoutPixels,
} from '@pixelrpg/engine'

import type { ClosedMaps } from './collab-map-ops.ts'

/**
 * The wire half of `ProjectStore`: every outbound `__project/*` message
 * it can produce, plus the registration of the inbound sinks. One file
 * to audit against `sync/project-operations.ts` when the wire shape
 * moves — and one place that proves each project-level mutation has a
 * broadcast, the pairing the transport-ready-primitives rule exists to
 * enforce.
 *
 * Every `broadcast*` takes a nullable session and no-ops without one:
 * solo editing is the common case, and the store's mutations should not
 * each repeat that check.
 */

/**
 * The slice of `CollabSession` the store drives: outbound project-op /
 * sprite-set broadcast plus the inbound sinks the store registers
 * itself on. Structural so tests can pass an in-memory fake without
 * constructing a real WebRTC session.
 */
export interface ProjectOpContext {
  readonly peerId: string
  readonly seq: number
  /** The line it goes out on. A host has one for each guest, and each has numbers of its own. */
  readonly to?: string
  /** Whose edit is passed on, as the host knows it. */
  readonly by?: string
}

/**
 * Takes in a whole sheet, map or picture. `false`: it was refused, and is not
 * for the others either. An object: they get these fields in place of what came.
 */
export type FileSink<T> = (payload: T, from?: string, afterwards?: Afterwards) => unknown

/** Does something once the others have the file too: what tells of it would come too early for them before that. */
export type Afterwards = (run: () => void) => void

export type LastGiver = (send: (build: (ctx: ProjectOpContext) => ProjectOp) => void) => (op: FileWantedOp) => void

/** What `PictureEdits` gives to somebody who joins, and takes over from there. */
export interface DrawnPictures {
  copy(): unknown
  takeOver(copy: unknown): void
}

export interface ProjectSyncSession {
  /** The game came from the other side, so files it names may still be missing here. */
  readonly isGuest?: boolean
  /** Who else is there and what they are doing right now. */
  readonly awareness?: AwarenessManager
  /** Which numbers new pictures get here. */
  readonly pictureTurn: PictureTurn
  /** To everybody, or on the one line `to`. `build` is asked once for each line. */
  sendProjectOp(build: (ctx: ProjectOpContext) => ProjectOp, to?: string): void
  /** Host only: pass on an edit that came by the line `from` to all the others. */
  passOn?(from: string, build: (ctx: ProjectOpContext) => ProjectOp): void
  sendSpriteSetAdd(payload: SpriteSetAddPayload): void
  sendMapCreate(payload: MapCreatePayload): void
  sendSkinPicture(payload: SkinPicturePayload): void
  /** An edit of ours on a map that no engine shows. */
  sendMapEdit(mapId: string, command: Command, direction?: CommandDirection, origin?: string): void
  onProjectOpReceived: ((op: ProjectOp, from?: string) => void) | null
  onSpriteSetAddReceived: FileSink<SpriteSetAddPayload> | null
  onMapCreateReceived: FileSink<MapCreatePayload> | null
  onSkinPictureReceived: FileSink<SkinPicturePayload> | null
  /** Where edits of a map go that no engine shows. */
  closedMaps?: ClosedMaps | null
  /** Who drew what on the pictures of the sheets: a guest gets it with the copy of the game. */
  drawn?: DrawnPictures | null
  /** Everything of the host below this number is in the copy of the game a guest opened. */
  readonly recordStart?: number
  /** The project record, to compare it with the other side's. */
  projectRecord?: SharedRecord | null
  /** Whether an edit made now goes knowingly over words of the other person. */
  isWritingOver?: (() => boolean) | null
  /** Whether these words were lately written on a map here. */
  wroteOnMap?(words: string): boolean
  /** The other person knowingly wrote over something on a map, see `Operation.over`. */
  onMapWrittenOver?: ((mapId: string, command: Command) => void) | null
  /** The other person removed something on a map that was changed here in the same moment. */
  onMapEditLost?: ((lost: LostEdit) => void) | null
  /** Both changed the same on a thing in the same moment, and the other person's choice counts. */
  onMapOverruled?: ((all: readonly Overruled[]) => void) | null
  /** Makes what answers a friend who asks for a file while we are leaving. */
  lastGiver?: LastGiver | null
}

/** The part of a session that carries small edits. */
export type ProjectOpSender = Pick<ProjectSyncSession, 'sendProjectOp'>

/** What a session has to know of the project record to notice that two are not the same. Everything is by line. */
export interface SharedRecord {
  digest(line?: string): string
  counts(line?: string): Readonly<RecordCounts>
  /** A sheet of the peer is loading, and edits of it may wait for that: they are in no count yet. */
  readonly isLoading: boolean
  /** Something this person brought in is not here yet: a sheet is being read, or a file fetched. */
  isFetching(line?: string): boolean
  /** The guest gets a copy now. Answers the number of our next edit. */
  shared(line?: string): number
  /** The host has all our edits below `seen`. */
  confirm(seen: number, line?: string): void
  /** This guest is gone. */
  gone(line: string): void
}

/** The inbound handlers the single applier registers on a session. */
export interface ProjectOpSinks {
  projectOp: (op: ProjectOp, from?: string) => void
  spriteSetAdd: FileSink<SpriteSetAddPayload>
  mapCreate: FileSink<MapCreatePayload>
  skinPicture: FileSink<SkinPicturePayload>
  closedMaps?: ClosedMaps
  projectRecord?: SharedRecord
  drawn?: DrawnPictures
  isWritingOver?: () => boolean
  mapWrittenOver?: (mapId: string, command: Command) => void
  mapEditLost?: (lost: LostEdit) => void
  mapOverruled?: (all: readonly Overruled[]) => void
  lastGiver?: LastGiver
}

/**
 * Point a session's inbound handlers at `sinks`, or clear them with
 * `null` — which returns the session to buffering inbound ops until an
 * applier is ready for them.
 */
export function bindProjectSinks(session: ProjectSyncSession, sinks: ProjectOpSinks | null): void {
  // First: what waited can be an undo of a stroke in there.
  session.drawn = sinks?.drawn ?? null
  session.onSkinPictureReceived = sinks?.skinPicture ?? null
  session.onSpriteSetAddReceived = sinks?.spriteSetAdd ?? null
  session.onProjectOpReceived = sinks?.projectOp ?? null
  session.onMapCreateReceived = sinks?.mapCreate ?? null
  session.onMapWrittenOver = sinks?.mapWrittenOver ?? null
  session.onMapEditLost = sinks?.mapEditLost ?? null
  session.onMapOverruled = sinks?.mapOverruled ?? null
  // What waited comes out in the order it arrived in. This one is last: an edit may be for a map that one of the others brings.
  session.closedMaps = sinks?.closedMaps ?? null
  session.projectRecord = sinks?.projectRecord ?? null
  session.isWritingOver = sinks?.isWritingOver ?? null
  session.lastGiver = sinks?.lastGiver ?? null
}

/** Broadcast a created or edited entity definition; `before` is what the edit replaced, so peers keep their own changes. */
export function broadcastEntityUpsert(
  session: ProjectOpSender | null,
  entity: EntityDefinition,
  before?: EntityDefinition,
): void {
  session?.sendProjectOp(({ peerId, seq }) => createEntityUpsertOp({ peerId, seq, entity, before }))
}

/** Broadcast an entity removal; peers drop it by id. */
export function broadcastEntityRemove(session: ProjectOpSender | null, entityId: string): void {
  session?.sendProjectOp(({ peerId, seq }) => createEntityRemoveOp({ peerId, seq, entityId }))
}

/** Broadcast the project's player actor (`null` clears it). */
export function broadcastPlayerSet(
  session: ProjectOpSender | null,
  playerActorId: string | null,
  before?: string | null,
): void {
  session?.sendProjectOp(({ peerId, seq }) => createPlayerSetOp({ peerId, seq, playerActorId, before }))
}

/** Broadcast who a further player is (`null`: nobody of their own). */
export function broadcastMoreHeroesSet(
  session: ProjectOpSender | null,
  player: number,
  entityId: string | null,
  before: string | null,
): void {
  session?.sendProjectOp(({ peerId, seq }) => createMoreHeroesSetOp({ peerId, seq, player, entityId, before }))
}

/** Broadcast the project's name + properties; `before` is what the edit replaced, so peers keep their own changes. */
export function broadcastProjectMeta(session: ProjectOpSender | null, meta: ProjectMeta, before?: ProjectMeta): void {
  session?.sendProjectOp(({ peerId, seq }) => createProjectMetaUpdateOp({ peerId, seq, ...meta, before }))
}

/**
 * Broadcast the project's enabled-game-systems record and the one
 * `before`, so peers keep their own switches — a peer
 * that predates this kind ignores it and keeps editing as if the system
 * were off, which is the dormant behaviour, so nothing diverges beyond
 * "that peer sees fewer rows".
 */
export function broadcastGameSystems(
  session: ProjectOpSender | null,
  gameSystems: NonNullable<GameProjectData['gameSystems']>,
  before?: NonNullable<GameProjectData['gameSystems']>,
): void {
  session?.sendProjectOp(({ peerId, seq }) => createGameSystemsSetOp({ peerId, seq, gameSystems, before }))
}

/** Broadcast the project's languages and the block `before`; peers validate it and keep their own changes. */
export function broadcastLanguages(
  session: ProjectOpSender | null,
  languages: ProjectLanguages,
  plainTextLanguage: string | undefined,
  before?: ProjectLanguages,
): void {
  session?.sendProjectOp(({ peerId, seq }) =>
    createLanguagesSetOp({ peerId, seq, languages, plainTextLanguage, before }),
  )
}

/** Broadcast one section of the project's `ui`, with its `before`; peers validate it and keep their own changes. */
export function broadcastUi(session: ProjectOpSender | null, edit: UiSetPayload): void {
  session?.sendProjectOp(({ peerId, seq }) => createUiSetOp({ peerId, seq, ...edit }))
}

/** Send peers the project's own window picture; the {@link broadcastUi} that names it has to follow. */
export function broadcastSkinPicture(session: ProjectSyncSession | null, path: string, imageBase64: string): void {
  session?.sendSkinPicture({ path, imageBase64 })
}

/** Broadcast the project's sound bank and the one `before`; peers sanitise it and keep their own changes. */
export function broadcastSounds(session: ProjectOpSender | null, sounds: SoundEntry[], before?: SoundEntry[]): void {
  session?.sendProjectOp(({ peerId, seq }) => createSoundsSetOp({ peerId, seq, sounds, before }))
}

/** Broadcast the project's credits list and the one `before`; peers keep their own changes. */
export function broadcastCredits(
  session: ProjectOpSender | null,
  credits: CreditEntry[],
  before?: CreditEntry[],
): void {
  session?.sendProjectOp(({ peerId, seq }) => createCreditsSetOp({ peerId, seq, credits, before }))
}

/**
 * Broadcast a new map — reference plus the whole map data, chunked by
 * the session. Also the duplicate path: a duplicate is a create under a
 * fresh id/path. The peer has no other way to obtain the map file.
 * `followedBy` for a map that comes back to its place in the list.
 */
export function broadcastMapCreate(
  session: ProjectSyncSession | null,
  reference: MapReference,
  mapData: MapData,
  followedBy?: readonly string[],
): void {
  session?.sendMapCreate({ reference, mapData, ...(followedBy && { followedBy }) })
}

/** Broadcast a map rename, with the name `before`; peers rename reference + live map by id. */
export function broadcastMapRename(
  session: ProjectOpSender | null,
  mapId: string,
  to: MapName,
  before?: Partial<MapName>,
): void {
  session?.sendProjectOp(({ peerId, seq }) => createMapRenameOp({ peerId, seq, mapId, to, before }))
}

/** Broadcast a map deletion; peers drop the reference and the map file. */
export function broadcastMapRemove(session: ProjectOpSender | null, mapId: string): void {
  session?.sendProjectOp(({ peerId, seq }) => createMapRemoveOp({ peerId, seq, mapId }))
}

/** Broadcast a map's music (`null` = none) and what it was `before`. */
export function broadcastMapMusic(
  session: ProjectOpSender | null,
  mapId: string,
  music: MapMusic | null,
  before?: MapMusic | null,
): void {
  session?.sendProjectOp(({ peerId, seq }) => createMapMusicSetOp({ peerId, seq, mapId, music, before }))
}

/** Broadcast a map's mood (`null` = full light) and what it was `before`. */
export function broadcastMapMood(
  session: ProjectOpSender | null,
  mapId: string,
  mood: MapMood | null,
  before?: MapMood | null,
): void {
  session?.sendProjectOp(({ peerId, seq }) => createMapMoodSetOp({ peerId, seq, mapId, mood, before }))
}

/** Broadcast one map's whole sprite-set list and the one `before`; peers keep the sheets they added meanwhile. */
export function broadcastMapSpriteSets(
  session: ProjectOpSender | null,
  mapId: string,
  spriteSets: readonly SpriteSetReference[],
  before: readonly SpriteSetReference[],
): void {
  session?.sendProjectOp(({ peerId, seq }) => createMapSpriteSetsSetOp({ peerId, seq, mapId, spriteSets, before }))
}

/** Broadcast the map the game starts on (`startup.initialMapId`). */
export function broadcastStartupSet(session: ProjectOpSender | null, initialMapId: string, before?: string): void {
  session?.sendProjectOp(({ peerId, seq }) => createStartupSetOp({ peerId, seq, initialMapId, before }))
}

/** Broadcast the title page (`null` = the usual one) and what it was `before`. */
export function broadcastTitle(
  session: ProjectOpSender | null,
  title: TitleConfig | null,
  before: TitleConfig | null,
): void {
  session?.sendProjectOp(({ peerId, seq }) => createTitleSetOp({ peerId, seq, title, before }))
}

/** Broadcast a sprite-set deletion; peers drop the reference and its files. */
export function broadcastSpriteSetRemove(session: ProjectOpSender | null, spriteSetId: string): void {
  session?.sendProjectOp(({ peerId, seq }) => createSpriteSetRemoveOp({ peerId, seq, spriteSetId }))
}

/** Broadcast a whole sprite set — descriptor plus base64 image bytes (chunked by the session). */
export function broadcastSpriteSetAdd(
  session: ProjectSyncSession | null,
  data: SpriteSetData,
  imageBase64: string,
  { isBack = false, marks, drawn }: Pick<SpriteSetAddPayload, 'isBack' | 'marks' | 'drawn'> = {},
): void {
  session?.sendSpriteSetAdd({
    data,
    imageBase64,
    ...(isBack && { isBack }),
    ...(marks && { marks }),
    ...(drawn ? { drawn } : {}),
  })
}

/** Broadcast a sheet's descriptor and the one `before`, so peers keep their own changes; they have all pictures but the new ones. */
export function broadcastSpriteSetUpdate(
  session: ProjectOpSender | null,
  id: string,
  change: { data: SpriteSetData; before: SpriteSetData; pictures?: readonly NewSheetPicture[] },
): void {
  // The project's name for the sheet: a file from elsewhere can have another one in it.
  const [data, before] = [change.data, change.before].map((sheet) => ({ ...sheet, id }))
  session?.sendProjectOp(({ peerId, seq }) =>
    createSpriteSetUpdateOp({ peerId, seq, data, before, pictures: change.pictures }),
  )
}

/**
 * Broadcast how tiles of a sheet move now: all that changed at once is one
 * edit. What is drawn in a step the friends have is left out: they know it, and
 * strokes cross on their own.
 */
export function broadcastSpriteSetMoves(
  session: ProjectOpSender | null,
  spriteSetId: string,
  tiles: readonly { readonly id: number; readonly before?: PictureMovement; readonly after?: PictureMovement | null }[],
): void {
  const before = Object.fromEntries(tiles.map((tile) => [tile.id, withoutPixels(tile.before) ?? null]))
  const moves = Object.fromEntries(tiles.map((tile) => [tile.id, withNewPixels(tile.before, tile.after) ?? null]))
  session?.sendProjectOp(({ peerId, seq }) => createSpriteSetMovesOp({ peerId, seq, spriteSetId, moves, before }))
}

function withNewPixels(before: PictureMovement | undefined, after: PictureMovement | null | undefined) {
  if (!isOwnMovement(after)) return after
  const known = new Set(isOwnMovement(before) ? before.steps.map(({ id }) => id) : [])
  const steps = after.steps.map((step) => (known.has(step.id) ? { id: step.id, duration: step.duration } : step))
  return { ...after, steps }
}

/** Broadcast a created or edited flag; `before` is what the edit replaced, so peers keep their own changes. */
export function broadcastFlagUpsert(session: ProjectOpSender | null, flag: FlagData, before?: FlagData): void {
  session?.sendProjectOp(({ peerId, seq }) => createFlagUpsertOp({ peerId, seq, flag, before }))
}

/** Broadcast a flag removal (just the id). */
export function broadcastFlagRemove(session: ProjectOpSender | null, flagId: string): void {
  session?.sendProjectOp(({ peerId, seq }) => createFlagRemoveOp({ peerId, seq, flagId }))
}

/** Broadcast a created or edited item; `before` is what the edit replaced, so peers keep their own changes. */
export function broadcastItemUpsert(
  session: ProjectOpSender | null,
  item: ItemDefinition,
  before?: ItemDefinition,
): void {
  session?.sendProjectOp(({ peerId, seq }) => createItemUpsertOp({ peerId, seq, item, before }))
}

/** Broadcast an item removal (just the id). */
export function broadcastItemRemove(session: ProjectOpSender | null, itemId: string): void {
  session?.sendProjectOp(({ peerId, seq }) => createItemRemoveOp({ peerId, seq, itemId }))
}

/** Broadcast a created or edited routine; `before` is what the edit replaced, so peers keep their own changes. */
export function broadcastRoutineUpsert(
  session: ProjectOpSender | null,
  routine: RoutineDefinition,
  before?: RoutineDefinition,
): void {
  session?.sendProjectOp(({ peerId, seq }) => createRoutineUpsertOp({ peerId, seq, routine, before }))
}

/** Broadcast a created or edited task; `before` is what the edit replaced, so peers keep their own changes. */
export function broadcastTaskUpsert(session: ProjectOpSender | null, task: TaskData, before?: TaskData): void {
  session?.sendProjectOp(({ peerId, seq }) => createTaskUpsertOp({ peerId, seq, task, before }))
}

/** Broadcast a task removal (just the id). */
export function broadcastTaskRemove(session: ProjectOpSender | null, taskId: string): void {
  session?.sendProjectOp(({ peerId, seq }) => createTaskRemoveOp({ peerId, seq, taskId }))
}

/** Broadcast a routine removal (just the id). */
export function broadcastRoutineRemove(session: ProjectOpSender | null, routineId: string): void {
  session?.sendProjectOp(({ peerId, seq }) => createRoutineRemoveOp({ peerId, seq, routineId }))
}

/** Broadcast the tasks' new order; peers sort theirs the same way. */
export function broadcastTaskOrder(session: ProjectOpSender | null, taskIds: string[]): void {
  session?.sendProjectOp(({ peerId, seq }) => createTaskOrderOp({ peerId, seq, taskIds }))
}

/**
 * What an edit that writes `next` over `previous` starts from, for the peer.
 * Nothing for a new record, and nothing when a caller changed the stored one
 * in place: what it was before is gone then, so the whole record has to travel.
 */
export function startOf<T>(previous: T | null, next: T): T | undefined {
  return previous === null || previous === next ? undefined : previous
}
