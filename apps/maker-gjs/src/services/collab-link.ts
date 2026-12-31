import {
  chunkMapCreate,
  chunkSkinPicture,
  chunkSpriteSetAdd,
  type Command,
  type CommandDirection,
  connectPeer,
  decodeOperation,
  type EndedBy,
  EditsUnderway,
  endedByOf,
  type Engine,
  FILE_PART_KIND,
  FILE_WANTED_KIND,
  type FileWantedOp,
  heardEdit,
  isCoveredByWatermark,
  isRecordOp,
  isValueOp,
  JoinError,
  type LostEdit,
  type Overruled,
  overruledOnMap,
  MAP_CHECK_KIND,
  MAP_COPY_KIND,
  MAP_DIFFERS_KIND,
  MAP_REMOVE_KIND,
  MAP_WANTED_KIND,
  type MapCopy,
  type MapCopyOp,
  type MapCreatePayload,
  MapCreateReassembler,
  mapCopyError,
  OpChunkReassembler,
  type Operation,
  type PeerRole,
  PeerSession,
  PROJECT_CHECK_KIND,
  type ProjectOp,
  type ProjectSnapshot,
  removedUnderOnMap,
  SESSION_END_KIND,
  SessionController,
  type SessionProtocolOp,
  type SignallingTransport,
  type SkinPicturePayload,
  SNAPSHOT_REQUEST_KIND,
  SnapshotExchange,
  SPRITESET_REMOVE_KIND,
  type SpriteSetAddPayload,
  SpriteSetAddReassembler,
  tileHistoryOf,
} from '@pixelrpg/engine'

import { routeInboundOp } from './collab-inbound-route.ts'
import { scopedLogger } from './collab-log.ts'
import { MapCheck } from './collab-map-check.ts'
import { MapMender } from './collab-map-mend.ts'
import { type ClosedMaps, MapOpRouter, TooManyEditsError } from './collab-map-ops.ts'
import { OutboundOpStamper } from './collab-op-stamper.ts'
import { UnconfirmedOps } from './collab-own-ops.ts'
import { CrossedSheets } from './crossed-sheets.ts'
import type { LastGiver, ProjectOpContext, SharedRecord } from './project-store-broadcast.ts'
import { SinkBuffer, type Waiting } from './collab-sink-buffer.ts'

const log = scopedLogger('collab-link')

/**
 * So much may wait for one guest without getting less. Edits are small: this is
 * the painting of hours, or a few pictures.
 */
const MAX_BACKLOG_BYTES = 8 * 1024 * 1024
/** How many whole maps, picture sets or pictures may wait for the project to open. Each can be large. */
const MAX_WAITING_FILES = 200
/** How long the line stays open for the goodbye. The other side hangs up at once when it has it. */
const GOODBYE_MS = 500
/** How long edits that came before the end may take to go in, and how long nothing may come of a file that is still fetched. */
export const LAST_EDITS_MS = 3_000
/** A question for a file answered while leaving can take this long to bring the next one, over a slow line. The other side hangs up when it has all. */
const LAST_FILE_MS = 10_000

/** What a line needs of the session it belongs to. */
export interface CollabLinkOwner {
  readonly peerId: string
  readonly isGuest: boolean
  readonly closedMaps: ClosedMaps | null
  readonly projectRecord: SharedRecord | null
  readonly lastGiver: LastGiver | null
  /** No map is being opened and no stroke drawn. */
  isIdle(): boolean
  digestOf(mapId: string): string | null
  /** Host: resolves when nobody here is in the middle of a stroke. */
  calm(): Promise<void>
  /** Host: the map as it is at this moment, `null` when there is none. */
  copyOf(mapId: string): MapCopy | null
  capture(link: CollabLink): Promise<ProjectSnapshot | null>
  /** An edit of ours is about to be sent; answers what it says beside the edit. */
  marksOf(op: Operation): Partial<Operation>
  /** Who is on the other side, {@link CollabLink.remoteId}, is known now. */
  known(link: CollabLink): void
  /** An edit of a map from this person is in here now. */
  applied(link: CollabLink, op: Operation): void
  awarenessCame(link: CollabLink, data: unknown): void
  mapWrittenOver(mapId: string, command: Command): void
  mapEdited(mapId: string, payload: unknown): void
  mapEditLost(lost: LostEdit): void
  /** The other person changed the same as we did in the same moment, and theirs counts. */
  mapOverruled(all: readonly Overruled[]): void
  /** The games are no longer the same. At most once for each line. */
  drifted(link: CollabLink): void
  /** Guest: the host has everything that was made here. */
  inStep(): void
  ended(link: CollabLink, by: EndedBy): void
  /** Run what `author` did, so that what is said about it names them. */
  during(author: string | null, run: () => void): void
}

export interface CollabLinkOptions {
  /** Names this line within the session, and the copy of the game its guest has. */
  readonly id: string
  readonly seat: number | null
  readonly signalling: SignallingTransport
  readonly connectTimeoutMs: number
  readonly rtcFactory?: ConstructorParameters<typeof PeerSession>[0]['rtcFactory']
  /** How many edits, and how many changes of the project, may wait. */
  readonly maxWaiting: number
}

/** Asking for a file, or giving one, changes no game. */
function isFile({ kind }: ProjectOp): boolean {
  return kind === FILE_WANTED_KIND || kind === FILE_PART_KIND
}

/** One of the inbound handlers of the project; `from` is the {@link CollabLink.id} it came by. */
export type LinkSink<T> = (value: T, from: string) => void

/**
 * The line to one other person, with everything that is counted between two:
 * numbers of edits, what the other side has seen, what waits, what is compared.
 *
 * A guest has one, to the host. A host has one for each guest, and passes on
 * each what came by another. So every line is a pair, and a guest needs to know
 * nothing about the others: it sees the edits of one side, in the host's order.
 */
export class CollabLink {
  readonly id: string
  readonly peer: PeerSession
  readonly snapshotExchange: SnapshotExchange
  /** Resolves when the line is closed, the goodbye included. */
  readonly whenClosed: Promise<void>
  /** Resolves once the other side has said goodbye or is gone; its last edits may still go in after that. */
  readonly whenLeaving: Promise<void>
  /** Everything of the host below this number is in the copy of the game a guest opened. */
  recordStart = 0
  readonly projectOps: SinkBuffer<ProjectOp>
  readonly spriteSetAdds: SinkBuffer<SpriteSetAddPayload>
  readonly mapCreates: SinkBuffer<MapCreatePayload>
  readonly skinPictures: SinkBuffer<SkinPicturePayload>
  /** The app on the other side, see `ProjectSnapshot.keepsWork`. */
  keepsWork = false
  /** The place at the host's table, see `ProjectSnapshot.seat`; `null` when an older host did not say. */
  seat: number | null
  /** Host only: somebody else is here under this name. Resolves once it is known whether they are the same person. */
  proof: Promise<unknown> | null = null
  /** The person on the other side; `null` before the first word from them. */
  remoteId: string | null = null
  /** The names of the tile edits that came from there. */
  readonly edits = new Set<string>()

  private resolveClosed: () => void = () => {}
  private resolveLeaving: () => void = () => {}
  /** The guest asked for the game: whether its app has our version. */
  private readonly asked: Promise<boolean>
  private resolveAsked: (isSameVersion: boolean) => void = () => {}
  private readonly router: MapOpRouter
  private readonly unconfirmed = new UnconfirmedOps((mapId, edits) => {
    const map = this.mapOf(mapId)
    if (map) tileHistoryOf(map.mapData).awaitOrder(edits)
  })
  private readonly underway = new EditsUnderway<Operation>()
  private readonly check: MapCheck
  private readonly mender: MapMender
  /** Guest: the host can send a map again, see `ProjectSnapshot.mends`. */
  private hostMends = false
  /** Host: the maps the guest waits for. */
  private readonly wanted = new Set<string>()
  /** The same for the project record, which has edits and counts of its own. */
  private readonly projectCheck: MapCheck
  private readonly stamper: OutboundOpStamper
  private readonly sheets = new CrossedSheets()
  /** Sends the edits made in the engine; there only while there is one. */
  private controller: SessionController | null = null
  /** Numbers our map edits. Counts on from one engine to the next. */
  private readonly count = { next: 0 }
  /** All edits of the peer below this number are dealt with. */
  private peerSeq = 0
  private controlSeq = 0
  /** The host has all our edits of the project record below this number. */
  private recordSeen = 0
  /** Whole maps, sheets and pictures, and removals of them: what went out, what the host said it has, what came in. */
  private readonly wholes = { sent: 0, seen: 0, came: 0 }
  /** While we are leaving: gives the other side the files it still asks for. */
  private giveLast: ((op: FileWantedOp) => void) | null = null
  private hasDrifted = false
  /** Nothing goes in or out any more, though the line may be open for the goodbye. */
  private over = false
  private ending = false
  private closed = false
  private goodbye: ReturnType<typeof setTimeout> | null = null
  /** When the last piece of a file came. */
  private filePartAt = 0
  private readonly connectTimeoutMs: number
  private readonly spriteSetReassembler = new SpriteSetAddReassembler()
  private readonly mapCreateReassembler = new MapCreateReassembler()
  private readonly skinPictureReassembler = new OpChunkReassembler<SkinPicturePayload>()
  private readonly subscriptions: Array<() => void> = []

  constructor(
    private readonly owner: CollabLinkOwner,
    { id, seat, signalling, connectTimeoutMs, rtcFactory, maxWaiting }: CollabLinkOptions,
  ) {
    this.id = id
    this.seat = seat
    this.connectTimeoutMs = connectTimeoutMs
    this.whenClosed = new Promise((resolve) => {
      this.resolveClosed = resolve
    })
    this.whenLeaving = new Promise((resolve) => {
      this.resolveLeaving = resolve
    })
    this.asked = new Promise((resolve) => {
      this.resolveAsked = resolve
    })
    const isFull = () => this.drifted(true)
    const line: Waiting[] = []
    this.projectOps = new SinkBuffer(maxWaiting, isFull, line)
    this.spriteSetAdds = new SinkBuffer(MAX_WAITING_FILES, isFull, line)
    this.mapCreates = new SinkBuffer(MAX_WAITING_FILES, isFull, line)
    this.skinPictures = new SinkBuffer(MAX_WAITING_FILES, isFull, line)
    this.stamper = new OutboundOpStamper(owner.peerId)
    this.router = new MapOpRouter({
      maxWaiting,
      crossedBy: (op) => (owner.isGuest ? this.unconfirmed.crossedBy(op) : []),
      during: (op, run) => owner.during(this.authorOf(op), run),
      applied: (op) => owner.applied(this, op),
      done: (op) => owner.during(this.authorOf(op), () => this.peerEditDone(op)),
      failed: (mapId, error) => this.notApplied(mapId, error),
    })
    this.mender = new MapMender({
      ask: (mapId) => this.sendControl(MAP_WANTED_KIND, { mapId }),
      gaveUp: () => this.drifted(true),
    })
    this.check = new MapCheck({
      isIdle: () => this.router.isEmpty && !this.mender.isWaiting && owner.isIdle(),
      digest: (mapId) => owner.digestOf(mapId),
      counts: () => ({ own: this.count.next, peer: this.peerSeq }),
      ask: (check) => this.sendControl(MAP_CHECK_KIND, check),
      differs: (mapId) => this.mend(mapId),
      same: () => this.checked(),
    })
    this.projectCheck = new MapCheck({
      isIdle: () => owner.projectRecord?.isFetching(id) === false,
      digest: () => owner.projectRecord?.digest(id) ?? null,
      counts: () => owner.projectRecord?.counts(id) ?? { own: 0, peer: 0 },
      ask: ({ mapId: _, ...check }) => this.sendControl(PROJECT_CHECK_KIND, { ...check, wholes: this.wholes.came }),
      differs: () => this.drifted(true),
      same: () => this.checked(),
    })
    this.peer = new PeerSession({
      role: this.role,
      signalling,
      rtcFactory,
      maxBacklogBytes: owner.isGuest ? undefined : MAX_BACKLOG_BYTES,
    })
    this.snapshotExchange = new SnapshotExchange({
      peerId: owner.peerId,
      send: (op) => {
        if (!this.over) this.peer.sendOp(op)
      },
      captureSnapshot: () => owner.capture(this),
      onAsked: (isSameVersion) => this.resolveAsked(isSameVersion),
    })
    this.listen()
  }

  private get role(): PeerRole {
    return this.owner.isGuest ? 'joiner' : 'host'
  }

  private listen(): void {
    const { events } = this.peer
    const subs = [
      // Inbound awareness frames arrive via the unreliable channel.
      events.on('awareness-received', ({ data }) => this.owner.awarenessCame(this, data)),
      events.on('error', ({ error }) => log.warn('peer emitted error', error)),
      events.on('op-coming', () => this.mender.heard()),
      events.on('op-received', ({ op }) => {
        this.mender.heard()
        this.handleInboundOp(op)
      }),
      events.on('closed', ({ reason }) => {
        // The other side has read our goodbye.
        if (this.over) this.close('ended')
        void this.endedByOther(endedByOf(reason))
      }),
    ]
    for (const sub of subs) this.subscriptions.push(() => sub.close())
  }

  /**
   * Drive the WebRTC handshake until both channels are open. Rejects with a
   * `CollabTimeoutError` when that takes too long.
   */
  async start(): Promise<void> {
    try {
      await connectPeer(this.peer, this.connectTimeoutMs)
    } catch (err) {
      log.warn('start() failed during peer negotiation', err)
      throw err
    }
  }

  /**
   * Host: wait until the guest asks for the game, which it does as soon as the line is there. Only then is
   * it in. Rejects with the `JoinError` `other-version` when its app and ours do not match, after it heard so.
   */
  async asksForGame(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const tooLate = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), this.connectTimeoutMs)
    })
    const isSameVersion = await Promise.race([this.asked, tooLate, this.whenLeaving.then(() => null)])
    clearTimeout(timer)
    if (isSameVersion) return
    if (isSameVersion === null) throw new Error('nobody asked for the game')
    // They hang up once they have read it.
    await Promise.race([this.whenLeaving, new Promise((r) => setTimeout(r, GOODBYE_MS))])
    throw new JoinError('other-version')
  }

  /** A guest asks the host for the game as it is now. What is in it already is dropped, the rest waits until it is open. */
  async requestSnapshot(roomId: string, timeoutMs?: number): Promise<ProjectSnapshot> {
    const snapshot = await this.snapshotExchange.request(roomId, timeoutMs)
    this.keepsWork = snapshot.keepsWork === true
    this.hostMends = snapshot.mends === true
    this.seat = snapshot.seat ?? null
    const { opWatermark } = snapshot
    if (opWatermark) {
      this.router.drop((op) => isCoveredByWatermark(op, opWatermark))
      this.peerSeq = opWatermark.nextSeq
      this.recordStart = opWatermark.projectNextSeq ?? 0
    }
    return snapshot
  }

  /** How many map edits went out on this line. */
  get sentEdits(): number {
    return this.count.next
  }

  get isLeaving(): boolean {
    return this.ending || this.closed
  }

  isConnected(): boolean {
    return this.peer.getState() === 'connected'
  }

  // ── The engine and the maps of the session ──

  setMaps(maps: ClosedMaps | null): void {
    this.router.setMaps(maps)
  }

  connectEngine(engine: Engine): void {
    this.controller = new SessionController({
      engine,
      session: this.peer,
      peerId: this.owner.peerId,
      count: this.count,
      listens: false,
      stamp: (op, lift) => this.stampEdit(op, lift),
    })
  }

  disconnectEngine(): void {
    this.controller?.close()
    this.controller = null
  }

  routeTo(engine: Engine | null, coming: boolean): void {
    this.router.setEngine(engine, coming)
  }

  // ── Out ──

  private stampEdit(op: Operation, lift?: Command): Operation {
    this.edited(op.mapId)
    this.underway.sent(op)
    if (this.owner.isGuest) this.unconfirmed.sent(op, lift)
    return { ...op, seen: this.peerSeq, ...this.owner.marksOf(op) }
  }

  /** An edit of ours on a map no engine shows; the others are sent by the {@link SessionController}. */
  sendMapEdit(mapId: string, command: Command, direction: CommandDirection): void {
    if (this.over) return
    const heard = heardEdit(command, direction)
    this.peer.sendOp(this.stampEdit({ ...heard, peerId: this.owner.peerId, seq: this.count.next++, mapId }))
  }

  /** Pass on an edit that came by the line `from`, in this moment, so that everybody gets it in our order. */
  passOn(op: Operation, from: CollabLink): void {
    const edit = this.over ? null : decodeOperation(op)
    if (!edit) return
    const { origin, settled, over, mapId } = op
    const heard = heardEdit(edit.command, edit.direction)
    const knew = from.underway.firstUnseen(op, this.id)
    const sent: Operation = {
      ...heard,
      peerId: this.owner.peerId,
      seq: this.count.next++,
      seen: this.peerSeq,
      ...(from.remoteId ? { by: from.remoteId } : {}),
      ...(knew === undefined ? {} : { knew }),
      ...(mapId ? { mapId } : {}),
      ...(origin === undefined ? {} : { origin }),
      ...(settled ? { settled } : {}),
      ...(over ? { over } : {}),
    }
    this.edited(mapId)
    this.underway.sent(sent, { line: from.id, seq: op.seq })
    this.peer.sendOp(sent)
  }

  private mapOf(mapId: string) {
    const map = this.owner.closedMaps?.find(mapId)
    return map && !(map instanceof Promise) ? map : null
  }

  sendProjectOp(build: (ctx: ProjectOpContext) => ProjectOp): void {
    if (this.over) return
    const built = build({ ...this.stamper.next(), to: this.id })
    const op = built.kind === SPRITESET_REMOVE_KIND ? this.sheets.removing(built) : built
    const isCounted = isRecordOp(op) || isValueOp(op)
    if (isFile(op) || (isCounted && this.owner.projectRecord)) this.peer.sendOp(op)
    else {
      this.wholes.sent++
      this.peer.sendOp(op)
    }
    this.projectEdited(op, true)
  }

  /** In parts: the bytes of a picture are more than one message holds. */
  sendSpriteSetAdd(payload: SpriteSetAddPayload): void {
    this.sheets.sending(payload.data.id)
    this.sendParts(chunkSpriteSetAdd({ transferId: this.stamper.nextTransferId('s'), payload }))
    this.uncountedEdit(true)
  }

  /** In parts: the whole map rides along. */
  sendMapCreate(payload: MapCreatePayload): void {
    this.sendParts(chunkMapCreate({ transferId: this.stamper.nextTransferId('m'), payload }))
    this.uncountedEdit(true)
  }

  sendSkinPicture(payload: SkinPicturePayload): void {
    this.sendParts(chunkSkinPicture({ transferId: this.stamper.nextTransferId('w'), payload }))
    this.uncountedEdit(true)
  }

  private sendParts(parts: readonly object[]): void {
    if (this.over) return
    this.wholes.sent++
    for (const part of parts) this.peer.sendOp(this.stamper.stamp(part))
  }

  private sendControl(kind: string, payload: object): void {
    if (this.over) return
    this.peer.sendOp({ kind, payload, peerId: this.owner.peerId, seq: this.controlSeq++ })
  }

  // ── In ──

  private handleInboundOp(op: unknown): void {
    if (this.over) {
      if ((op as { kind?: unknown } | null)?.kind === FILE_WANTED_KIND && this.giveLast) {
        this.giveLast(op as FileWantedOp)
        this.closeIn(LAST_FILE_MS)
      }
      return
    }
    const { peerId } = (op ?? {}) as { peerId?: unknown }
    if (typeof peerId === 'string' && this.remoteId === null) {
      this.remoteId = peerId
      this.owner.known(this)
      // Turned out: this first word does not count either.
      if (this.over) return
    }
    const route = routeInboundOp(op, this.owner.peerId)
    // Nobody changes the game under a name that may be somebody else's.
    if (this.proof && route.kind !== 'session-protocol') return
    switch (route.kind) {
      case 'session-protocol':
        this.handleControl(route.op)
        return
      case 'sprite-set-add': {
        const payload = this.spriteSetReassembler.accept(route.op)
        this.uncountedEdit(false)
        if (!payload) return
        this.wholes.came++
        this.sheets.arrived()
        this.spriteSetAdds.deliver(payload)
        return
      }
      case 'map-create': {
        const payload = this.mapCreateReassembler.accept(route.op)
        this.uncountedEdit(false)
        if (!payload) return
        this.wholes.came++
        this.mapCreates.deliver(payload)
        return
      }
      case 'skin-picture': {
        const payload = this.skinPictureReassembler.accept(route.op)
        this.uncountedEdit(false)
        if (!payload) return
        this.wholes.came++
        this.skinPictures.deliver(payload)
        return
      }
      case 'project':
        if (route.op.kind === FILE_PART_KIND) this.filePartAt = Date.now()
        if (!isFile(route.op) && !isRecordOp(route.op) && !isValueOp(route.op)) this.wholes.came++
        if (route.op.kind === SPRITESET_REMOVE_KIND && this.sheets.isCrossed(route.op)) return
        this.projectOps.deliver(route.op)
        this.projectEdited(route.op, false)
        return
      case 'command': {
        const { edit } = op as Operation
        if (edit) this.edits.add(edit)
        this.router.push(op as Operation)
        return
      }
      case 'own-echo':
        return
    }
  }

  private handleControl(op: SessionProtocolOp): void {
    if (op.kind === SNAPSHOT_REQUEST_KIND) this.keepsWork = op.payload.keepsWork === true
    switch (op.kind) {
      case SESSION_END_KIND:
        void this.endedByOther('peer')
        return
      case MAP_CHECK_KIND:
        this.unconfirmed.confirm(op.payload.seen)
        this.check.receive(op.payload)
        return
      case PROJECT_CHECK_KIND:
        this.owner.projectRecord?.confirm(op.payload.seen, this.id)
        this.recordSeen = op.payload.seen
        this.wholes.seen = op.payload.wholes ?? 0
        this.projectCheck.receive({ mapId: '', ...op.payload })
        return
      case MAP_DIFFERS_KIND:
        this.drifted(false)
        return
      case MAP_WANTED_KIND:
        if (!this.owner.isGuest) void this.sendMap(op.payload.mapId)
        return
      case MAP_COPY_KIND:
        this.takeOver(op.payload)
        return
      default:
        this.snapshotExchange.handle(op)
    }
  }

  /** Whose edit it is. A guest hears that from the host; the host knows who is on this line. */
  authorOf({ by }: { by?: string }): string | null {
    return (this.owner.isGuest ? by : null) ?? this.remoteId
  }

  private peerEditDone(op: Operation): void {
    this.peerSeq = Math.max(this.peerSeq, op.seq + 1)
    for (const [mapId, edits] of Object.entries(op.settled ?? {})) {
      const map = this.mapOf(mapId)
      if (map) tileHistoryOf(map.mapData).settle(edits)
    }
    this.edited(op.mapId)
    if (op.mapId) this.owner.mapEdited(op.mapId, op.payload)
    const command = op.over && op.mapId ? decodeOperation(op)?.command : undefined
    if (op.mapId && command) this.owner.mapWrittenOver(op.mapId, command)
    const unseen = this.underway.unseenBy(op)
    const lost = removedUnderOnMap(op, unseen)
    if (lost) this.owner.mapEditLost(lost)
    // Of a guest's edits only those lost that the host had before this one; the others are on top of it.
    const before = this.owner.isGuest ? unseen.filter(({ seq }) => seq < (op.seen ?? 0)) : unseen
    const overruled = overruledOnMap(op, before)
    if (overruled.length > 0) this.owner.mapOverruled(overruled)
  }

  // ── Whether both have the same game ──

  /** The host is the one that asks, so a difference is found once and not twice. */
  private edited(mapId: string | undefined): void {
    if (mapId && !this.owner.isGuest) this.check.touch(mapId)
  }

  private projectEdited(op: ProjectOp, own: boolean): void {
    if (op.kind === SPRITESET_REMOVE_KIND || op.kind === MAP_REMOVE_KIND) this.uncountedEdit(own)
    else if (!this.owner.isGuest && (isRecordOp(op) || isValueOp(op))) this.projectCheck.touch('')
  }

  /** A whole sheet or map came or went. The counts of the check know only edits. */
  private uncountedEdit(own: boolean): void {
    this.projectCheck.outdate(own)
    if (!this.owner.isGuest) this.projectCheck.touch('')
  }

  /** Guest: our map came out different. Nobody is told as long as the host's can take its place. */
  private mend(mapId: string): void {
    if (this.hostMends) this.mender.mend(mapId)
    else this.drifted(true)
  }

  /** An edit of the other side is not in here. The host's map counts, so a guest gets it with all of them. */
  private notApplied(mapId: string | undefined, error: unknown): void {
    const isMendable = this.owner.isGuest && mapId !== undefined && !(error instanceof TooManyEditsError)
    if (isMendable) this.mend(mapId)
    else this.drifted(true)
  }

  /** Host: send that one map as it is now. What is edited after this moment follows as an edit. */
  private async sendMap(mapId: string): Promise<void> {
    if (this.wanted.has(mapId)) return
    this.wanted.add(mapId)
    await this.owner.calm()
    this.wanted.delete(mapId)
    const payload: MapCopyOp['payload'] = { mapId, copy: this.owner.copyOf(mapId), seen: this.peerSeq }
    this.sendControl(MAP_COPY_KIND, payload)
    this.check.touch(mapId)
  }

  private takeOver({ mapId, copy, seen }: MapCopyOp['payload']): void {
    if (!this.mender.arrived(mapId) || copy === null) return
    const wrong = mapCopyError(copy)
    if (wrong) {
      log.warn(`the host's copy of ${mapId} cannot be used: ${wrong}`)
      this.drifted(true)
    } else this.router.takeOver(mapId, copy, seen)
  }

  private drifted(tellPeer: boolean): void {
    if (this.over || this.hasDrifted) return
    this.hasDrifted = true
    if (tellPeer) this.sendControl(MAP_DIFFERS_KIND, { mapId: '' })
    this.owner.drifted(this)
  }

  private checked(): void {
    if (!this.over && !this.mayLackEdits('lost')) this.owner.inStep()
  }

  /**
   * Whether the other side may lack something we did, now that `by` ends the
   * session: an edit can be on its way when somebody goes or a line breaks.
   */
  mayLackEdits(by: 'me' | EndedBy): boolean {
    if (this.hasDrifted || this.mender.isWaiting) return true
    // They read our edits before our goodbye.
    if (by === 'me' && !this.peer.isReconnecting()) return false
    const isRecordSeen = (this.owner.projectRecord?.counts(this.id).own ?? 0) <= this.recordSeen
    return this.unconfirmed.any || this.wholes.sent > this.wholes.seen || !isRecordSeen
  }

  // ── The end ──

  /**
   * End it from this side, at once: nothing the other side sends counts any
   * more, not even what is already here and waiting. The goodbye goes out as
   * the last message; then the line is closed.
   */
  end(): void {
    if (this.over) return
    if (!this.isConnected()) {
      this.close('ended')
      return
    }
    // The other side hangs up once it has everything. It may only now be asking for a sound we brought in a moment ago.
    const mayBeAsked = this.owner.isGuest && this.mayLackEdits('lost')
    this.giveLast =
      this.owner.lastGiver?.((build) => this.peer.sendOp(build({ ...this.stamper.next(), to: this.id }))) ?? null
    this.sendControl(SESSION_END_KIND, {})
    this.stop()
    this.closeIn(GOODBYE_MS + (mayBeAsked ? LAST_EDITS_MS : 0))
  }

  private closeIn(ms: number): void {
    if (this.closed) return
    if (this.goodbye !== null) clearTimeout(this.goodbye)
    this.goodbye = setTimeout(() => this.close('ended'), ms)
  }

  /** The other side ended it, or the connection broke. What it sent before that still counts. */
  private async endedByOther(by: EndedBy): Promise<void> {
    if (this.over || this.ending) return
    this.ending = true
    this.resolveLeaving()
    const until = Date.now() + LAST_EDITS_MS
    await Promise.race([this.router.drained(), new Promise((r) => setTimeout(r, LAST_EDITS_MS))])
    // Who said goodbye still gives the files they named, for as long as something comes; from a broken line nothing does.
    const mayCome = () => Date.now() < Math.max(until, this.filePartAt + LAST_EDITS_MS)
    while (by === 'peer' && !this.over && this.owner.projectRecord?.isFetching(this.id) && mayCome()) {
      await new Promise((r) => setTimeout(r, 20))
    }
    if (this.over) return
    this.close('ended')
    this.owner.ended(this, by)
  }

  /** Take nothing in and send nothing more. */
  private stop(): void {
    if (this.over) return
    this.disconnectEngine()
    this.over = true
    this.router.close()
    this.check.close()
    this.mender.close()
    this.projectCheck.close()
    this.snapshotExchange.dispose()
    for (const waiting of [this.projectOps, this.spriteSetAdds, this.mapCreates, this.skinPictures]) waiting.clear()
    this.spriteSetReassembler.clear()
    this.mapCreateReassembler.clear()
    this.skinPictureReassembler.clear()
  }

  /** Tear down. Idempotent. The caller knows why, so nobody is told. */
  close(reason = 'closed'): void {
    if (this.closed) return
    this.closed = true
    this.stop()
    if (this.goodbye !== null) clearTimeout(this.goodbye)
    for (const dispose of this.subscriptions.splice(0)) dispose()
    this.peer.close(reason)
    this.resolveLeaving()
    this.resolveClosed()
  }
}
