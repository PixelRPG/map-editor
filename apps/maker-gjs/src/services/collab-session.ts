import type {
  AwarenessPeerInfo,
  Command,
  CommandDirection,
  Engine,
  GameProjectResource,
  MapCreatePayload,
  Operation,
  ProjectOp,
  ProjectSnapshot,
  SignallingTransport,
  SkinPicturePayload,
  SpriteSetAddPayload,
} from '@pixelrpg/engine'
import {
  ASSISTANT_PEER_ID,
  AwarenessManager,
  captureProjectSnapshot,
  FILE_PART_KIND,
  FILE_WANTED_KIND,
  chunkMapCreate,
  chunkSkinPicture,
  chunkSpriteSetAdd,
  decodeOperation,
  EditsUnderway,
  EditZoneCommand,
  editNameOf,
  EngineEvent,
  isCoveredByWatermark,
  isRecordOp,
  isValueOp,
  MAP_CHECK_KIND,
  MAP_DIFFERS_KIND,
  MapCreateReassembler,
  MAP_REMOVE_KIND,
  MAX_FILE_BYTES,
  SPRITESET_REMOVE_KIND,
  mapDigest,
  OpChunkReassembler,
  type PeerRole,
  type LostEdit,
  PlaceObjectCommand,
  PROJECT_CHECK_KIND,
  PeerSession,
  type ProjectFiles,
  RemoteCursorRenderer,
  removedUnderOnMap,
  RenameLayerCommand,
  ResizeMapCommand,
  SESSION_END_KIND,
  SNAPSHOT_REQUEST_KIND,
  SessionController,
  type SessionProtocolOp,
  SnapshotExchange,
  SpriteSetAddReassembler,
  tileHistoryOf,
  writtenOverOnMap,
} from '@pixelrpg/engine'

import { scopedLogger, withTimeout } from './collab-log.ts'
import { routeInboundOp } from './collab-inbound-route.ts'
import { MapCheck } from './collab-map-check.ts'
import { type ClosedMaps, MapOpRouter, MAX_WAITING_EDITS } from './collab-map-ops.ts'
import { OutboundOpStamper } from './collab-op-stamper.ts'
import { UnconfirmedOps } from './collab-own-ops.ts'
import { PEER_CONNECT_TIMEOUT_MS, waitForPeerConnected } from './collab-peer-connect.ts'
import { colourForPeer } from './collab-peer-colour.ts'
import type { SharedRecord } from './project-store-broadcast.ts'
import { RecentWords, textsOf } from './recent-words.ts'
import { SinkBuffer } from './collab-sink-buffer.ts'
import { pathInFolder, readFileInFolder } from './file-io.ts'
import { gameIdOf } from './game-id.ts'
import { asPng } from './png-file.ts'
import { TypedEmitter } from './typed-emitter.ts'

const log = scopedLogger('collab-session')

/** Edits of a map that can hold something a person wrote. */
const WITH_WORDS: ReadonlySet<string> = new Set([
  RenameLayerCommand.KIND,
  PlaceObjectCommand.KIND,
  EditZoneCommand.KIND,
])

/** How many whole maps, picture sets or pictures may wait for the project to open. Each can be large. */
const MAX_WAITING_FILES = 200

export { PEER_CONNECT_TIMEOUT_MS } from './collab-peer-connect.ts'

/** How long the line stays open for the goodbye. The other side hangs up at once when it has it. */
const GOODBYE_MS = 500
/** How long edits that came before the end may still take to go in. */
const LAST_EDITS_MS = 3_000
/** A host shares its map as it is between two strokes; nobody draws one this long. */
const STROKE_WAIT_MS = 5_000

export interface CollabSessionEvents {
  /** The other side is gone: it said so (`peer`), or the connection broke (`lost`). */
  ended: { by: 'peer' | 'lost' }
  /** The two games are no longer the same. At most once per session. */
  drifted: undefined
}

export interface CollabSessionOptions {
  /** The host's open project: what a guest gets a copy of. */
  project?: () => GameProjectResource | null
  role: PeerRole
  signalling: SignallingTransport
  /** Stable id for this peer — stamped onto every emitted Operation. */
  peerId: string
  /**
   * Display info broadcast on session start so the peer's UI can
   * render our cursor + name. Default colours are picked from the
   * Adwaita accent palette so peers without explicit config still
   * land on a recognisable hue.
   */
  localInfo?: AwarenessPeerInfo
  /**
   * Stable id for the session — used as the `roomId` tag on
   * snapshot requests. Defaults to `''` when omitted (single
   * pair session per process; tagging is diagnostic).
   */
  roomId?: string
  /**
   * Override the WebRTC negotiation deadline. Production default is
   * {@link PEER_CONNECT_TIMEOUT_MS}; tests pass small values so a
   * `FakeRTCPeerConnection` that never opens its channels fails
   * fast.
   */
  peerConnectTimeoutMs?: number
  /**
   * Inject a custom {@link RTCPeerConnection} factory — forwarded
   * verbatim to {@link PeerSession}. Production omits this so the
   * shared `globalThis.RTCPeerConnection` (wired by `main.ts`'s
   * `@gjsify/webrtc/register` import) handles the negotiation. Tests
   * pass `rtcFactoryFor(new FakeRTCPeerConnection())` so the WebRTC
   * layer can be exercised without GStreamer.
   */
  rtcFactory?: ConstructorParameters<typeof PeerSession>[0]['rtcFactory']
  /** How many edits, and how many changes of the project, may wait. Tests pass a small number. */
  maxWaitingEdits?: number
}

/** The pictures of the open project, none of them from outside its folder. */
function folderOf({ path }: GameProjectResource): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('/'))) || '.'
}

function filesOf(resource: GameProjectResource): ProjectFiles {
  const folder = folderOf(resource)
  return {
    holds: (path) => pathInFolder(folder, path) !== null,
    async read(path) {
      const bytes = readFileInFolder(folder, path, MAX_FILE_BYTES.picture)
      if (!bytes) throw new Error('no file in the project folder, or too large')
      return asPng(bytes)
    },
  }
}

/**
 * One shared session: the connection to the other person and everything that
 * travels on it.
 *
 * It outlives the engines. Opening a map starts an engine and leaving it ends
 * that engine; {@link setEngine} says which one is there right now. Edits of
 * the other person go through a {@link MapOpRouter}, which puts them into the
 * engine or, when their map is not on screen, into the map's data.
 *
 * It ends in two ways: {@link end} from this side, `ended` from the other. From
 * that moment nothing the other side sends is taken any more.
 *
 * The maker's entry point imports `@gjsify/webrtc/register`, which provides
 * `globalThis.RTCPeerConnection`; it is GJS-only, so it stays out of here for
 * the Node test build.
 */
export class CollabSession {
  public readonly peer: PeerSession
  public readonly awareness: AwarenessManager
  public readonly snapshotExchange: SnapshotExchange
  /** Resolves when the line is closed, the goodbye included. */
  public readonly whenClosed: Promise<void>
  private resolveClosed: () => void = () => {}
  private readonly events = new TypedEmitter<CollabSessionEvents>()
  /** Sends the edits made in the engine; there only while there is one. */
  private controller: SessionController | null = null
  private cursorRenderer: RemoteCursorRenderer | null = null

  /**
   * Sink for inbound project-level ops (`__project/*` — entity-library /
   * player / meta / map-editor-data / sprite-set-remove mutations). The
   * maker's `ProjectStore` registers itself here (the single applier) to
   * mutate its `GameProjectData` + notify every lens. These ride the
   * always-present op channel and work WITHOUT an engine (cast/library
   * editing has no live scene), so they're handled here rather than in
   * the engine-tied SessionController.
   */
  get onProjectOpReceived(): ((op: ProjectOp) => void) | null {
    return this.projectOps.get()
  }
  set onProjectOpReceived(fn: ((op: ProjectOp) => void) | null) {
    this.projectOps.set(fn)
  }
  /**
   * Sink for a completed sprite-set-import transfer. The maker's
   * `ProjectStore` registers itself here to write the image + descriptor
   * into the project and register the set. Fed by the chunk reassembler
   * once all chunks of one transfer arrive.
   */
  get onSpriteSetAddReceived(): ((payload: SpriteSetAddPayload) => void) | null {
    return this.spriteSetAdds.get()
  }
  set onSpriteSetAddReceived(fn: ((payload: SpriteSetAddPayload) => void) | null) {
    this.spriteSetAdds.set(fn)
  }
  /**
   * Sink for a completed map-create transfer (a new map or a duplicate:
   * the project-level reference plus the whole map, which the peer has
   * no other way to get — maps are separate files and there is no
   * file-transfer channel). The maker's `ProjectStore` registers itself
   * here to write the map file and register the reference. Fed by a
   * dedicated reassembler once all chunks of one transfer arrive.
   */
  get onMapCreateReceived(): ((payload: MapCreatePayload) => void) | null {
    return this.mapCreates.get()
  }
  set onMapCreateReceived(fn: ((payload: MapCreatePayload) => void) | null) {
    this.mapCreates.set(fn)
  }
  /** Sink for the picture a peer draws the windows from, as {@link onSpriteSetAddReceived}. */
  get onSkinPictureReceived(): ((payload: SkinPicturePayload) => void) | null {
    return this.skinPictures.get()
  }
  set onSkinPictureReceived(fn: ((payload: SkinPicturePayload) => void) | null) {
    this.skinPictures.set(fn)
  }

  /** The open project's maps; the `ProjectStore` registers them like the sinks above. */
  get closedMaps(): ClosedMaps | null {
    return this.maps
  }
  set closedMaps(maps: ClosedMaps | null) {
    this.maps = maps
    this.router.setMaps(maps)
  }

  /** The open project's record; the `ProjectStore` registers it like the maps. */
  projectRecord: SharedRecord | null = null
  /** See `ProjectSyncSession.recordStart`; known once the copy is here. */
  recordStart = 0

  /** See `ProjectSyncSession`; the `ProjectStore` registers both. */
  isWritingOver: (() => boolean) | null = null
  onMapWrittenOver: ((mapId: string, command: Command) => void) | null = null
  onMapEditLost: ((lost: LostEdit) => void) | null = null

  private maps: ClosedMaps | null = null
  private readonly projectOps: SinkBuffer<ProjectOp>
  private readonly spriteSetAdds = new SinkBuffer<SpriteSetAddPayload>(MAX_WAITING_FILES, () => this.drifted(true))
  private readonly mapCreates = new SinkBuffer<MapCreatePayload>(MAX_WAITING_FILES, () => this.drifted(true))
  private readonly skinPictures = new SinkBuffer<SkinPicturePayload>(MAX_WAITING_FILES, () => this.drifted(true))
  /** Nothing goes in or out any more, though the line may be open for the goodbye. */
  private over = false
  private goodbye: ReturnType<typeof setTimeout> | null = null
  private hasDrifted = false
  /** New maps, sheets and sounds: nobody confirms them, as is done for the edits of a map or the record. */
  private sentUnconfirmed = false
  /** The host has all our edits of the project record below this number. */
  private recordSeen = 0
  private lastPeerName: string | null = null
  private closed = false
  private engine: Engine | null = null
  private engineComing = false
  private ending = false
  private readonly peerId: string
  private readonly roomId: string
  private readonly peerConnectTimeoutMs: number
  private readonly stamper: OutboundOpStamper
  private readonly router: MapOpRouter
  private readonly unconfirmed = new UnconfirmedOps()
  private readonly written = new RecentWords()
  private readonly underway = new EditsUnderway<Operation>()
  private readonly check: MapCheck
  /** The same for the project record, which has edits and counts of its own. */
  private readonly projectCheck: MapCheck
  private readonly project: (() => GameProjectResource | null) | null
  /** Sequence number of our next map edit. Counts on from one engine to the next. */
  private nextSeq = 0
  /** All edits of the peer below this number are dealt with. */
  private peerSeq = 0
  private controlSeq = 0
  /** See `ProjectSnapshot.keepsWork`: the app on the other side. */
  private keepsWork = false
  /** Undoes what {@link setEngine} connected. */
  private readonly engineSubs: Array<() => void> = []
  private readonly spriteSetReassembler = new SpriteSetAddReassembler()
  private readonly mapCreateReassembler = new MapCreateReassembler()
  private readonly skinPictureReassembler = new OpChunkReassembler<SkinPicturePayload>()
  private readonly subscriptions: Array<() => void> = []

  /** The host's game is played here: only the host saves it. */
  readonly isGuest: boolean

  constructor(opts: CollabSessionOptions) {
    this.whenClosed = new Promise((resolve) => {
      this.resolveClosed = resolve
    })
    this.peerId = opts.peerId
    this.isGuest = opts.role === 'joiner'
    this.roomId = opts.roomId ?? ''
    this.peerConnectTimeoutMs = opts.peerConnectTimeoutMs ?? PEER_CONNECT_TIMEOUT_MS
    this.stamper = new OutboundOpStamper(opts.peerId)
    this.project = opts.project ?? null
    const maxWaiting = opts.maxWaitingEdits ?? MAX_WAITING_EDITS
    this.projectOps = new SinkBuffer<ProjectOp>(maxWaiting, () => this.drifted(true))
    this.router = new MapOpRouter({
      maxWaiting,
      crossedBy: (op) => (this.isGuest ? this.unconfirmed.crossedBy(op) : []),
      done: (op) => this.peerEditDone(op),
      failed: () => this.drifted(true),
    })
    this.check = new MapCheck({
      isIdle: () => this.isIdle(),
      digest: (mapId) => this.digestOf(mapId),
      counts: () => ({ own: this.ownSeq, peer: this.peerSeq }),
      ask: (check) => this.sendControl(MAP_CHECK_KIND, check),
      differs: () => this.drifted(true),
    })
    this.projectCheck = new MapCheck({
      isIdle: () => this.projectRecord?.isLoading === false,
      digest: () => this.projectRecord?.digest() ?? null,
      counts: () => this.projectRecord?.counts ?? { own: 0, peer: 0 },
      ask: ({ mapId: _, ...check }) => this.sendControl(PROJECT_CHECK_KIND, check),
      differs: () => this.drifted(true),
    })
    this.peer = new PeerSession({
      role: opts.role,
      signalling: opts.signalling,
      rtcFactory: opts.rtcFactory,
    })

    // Default display info — caller can override via `localInfo`. The
    // colour is derived from the peerId so each collaborator gets a
    // distinct, stable accent (cursor + selection rings on peers' views).
    const localInfo: AwarenessPeerInfo = opts.localInfo ?? {
      displayName: opts.peerId,
      color: colourForPeer(opts.peerId),
    }
    this.awareness = new AwarenessManager({
      localPeerId: opts.peerId,
      localInfo,
      send: (message) => this.peer.sendAwareness(message),
    })
    // Inbound awareness frames arrive via the unreliable channel.
    const awarenessSub = this.peer.events.on('awareness-received', ({ data }) => {
      this.awareness.handleInbound(data)
    })
    this.subscriptions.push(() => awarenessSub.close())
    this.subscriptions.push(
      this.awareness.on('peer-changed', ({ peerId, info }) => {
        if (peerId !== ASSISTANT_PEER_ID && info.displayName !== peerId) this.lastPeerName = info.displayName
      }),
    )

    // Subscribe to peer error events so any failure inside
    // PeerSession (malformed JSON on wire, channel-send while not
    // open, sdp/ice processing throw, RTC connectionState 'failed')
    // lands in the operator-visible log AS A TYPED MESSAGE instead
    // of going through the upstream @gjsify/dom-events EventTarget
    // catch and rendering as `{}`. Adding the subscription also
    // satisfies the standard "error events should have a listener"
    // invariant — PeerSession's emitter is silent when no listener
    // is registered (no implicit fallback to console).
    const peerErrorSub = this.peer.events.on('error', ({ error }) => {
      log.warn('peer emitted error', error)
    })
    this.subscriptions.push(() => peerErrorSub.close())

    this.snapshotExchange = new SnapshotExchange({
      peerId: opts.peerId,
      send: (op) => {
        if (!this.over) this.peer.sendOp(op)
      },
      captureSnapshot: () => this.captureWatermarkedSnapshot(),
    })
    const opSub = this.peer.events.on('op-received', ({ op }) => {
      this.handleInboundOp(op)
    })
    this.subscriptions.push(() => opSub.close())

    const closedSub = this.peer.events.on('closed', ({ reason }) => {
      // The other side has read our goodbye.
      if (this.over) this.close('ended')
      // The signalling line can bring the goodbye when the other one broke first.
      void this.endedByOther(reason === 'ended' ? 'peer' : 'lost')
    })
    this.subscriptions.push(() => closedSub.close())
  }

  on<K extends keyof CollabSessionEvents>(event: K, listener: (payload: CollabSessionEvents[K]) => void): () => void {
    return this.events.on(event, listener)
  }

  /** Who is on the other side, also after they left; `null` before they said so. */
  get peerName(): string | null {
    return this.lastPeerName
  }

  /**
   * Whether the other side may lack something we did, now that `by` ends the
   * session: an edit can be on its way when somebody goes or a line breaks.
   */
  mayLackEdits(by: 'me' | 'peer' | 'lost'): boolean {
    if (this.hasDrifted) return true
    // They read our edits before our goodbye.
    if (by === 'me' && !this.peer.isReconnecting()) return false
    const isRecordSeen = (this.projectRecord?.counts.own ?? 0) <= this.recordSeen
    return this.unconfirmed.any || this.sentUnconfirmed || !isRecordSeen
  }

  /**
   * The host's project as it is right now. The watermark says which edits are
   * in it: it is read in the same moment as the painted tiles are brought into
   * the data. An edit made while the pictures are read may be in the copy and
   * still be sent after it; every edit can be applied twice.
   */
  private async captureWatermarkedSnapshot(): Promise<ProjectSnapshot | null> {
    const loading = this.project?.()
    // One that cannot be read is left out of the copy; it must not keep the others from coming.
    if (loading) await Promise.allSettled(loading.data.maps.map(({ id }) => loading.loadMap(id)))
    await this.strokeEnd()
    const resource = this.over ? null : this.project?.()
    if (!resource) return null
    // Nothing may wait from here to the capture, which begins with a copy of the
    // maps: they, the count of our edits and the mark in each map's history
    // speak of the same moment.
    for (const { id } of resource.data.maps) {
      this.engine?.releaseMap(id)
      const map = resource.maps.get(id)
      if (map) tileHistoryOf(map.mapData).share()
    }
    const gameId = gameIdOf(folderOf(resource))
    const projectNextSeq = this.projectRecord?.shared() ?? 0
    const opWatermark = { peerId: this.peerId, nextSeq: this.ownSeq, projectNextSeq }
    return { ...(await captureProjectSnapshot(resource, filesOf(resource))), opWatermark, gameId, keepsWork: true }
  }

  /** Half a stroke must not travel: it could still be taken back. */
  private async strokeEnd(): Promise<void> {
    const until = Date.now() + STROKE_WAIT_MS
    while (this.engine?.isStroking() && Date.now() < until) await new Promise((r) => setTimeout(r, 50))
  }

  /** Fan one inbound op out to its destination (see {@link routeInboundOp}). */
  private handleInboundOp(op: unknown): void {
    if (this.over) return
    const route = routeInboundOp(op, this.peerId)
    switch (route.kind) {
      case 'session-protocol':
        this.handleControl(route.op)
        return
      case 'sprite-set-add': {
        const payload = this.spriteSetReassembler.accept(route.op)
        this.uncountedEdit(false)
        if (payload) this.spriteSetAdds.deliver(payload)
        return
      }
      case 'map-create': {
        const payload = this.mapCreateReassembler.accept(route.op)
        this.uncountedEdit(false)
        if (payload) this.mapCreates.deliver(payload)
        return
      }
      case 'skin-picture': {
        const payload = this.skinPictureReassembler.accept(route.op)
        if (payload) this.skinPictures.deliver(payload)
        return
      }
      case 'project':
        this.projectOps.deliver(route.op)
        this.projectEdited(route.op, false)
        return
      case 'command':
        this.router.push(op as Operation)
        return
      case 'own-echo':
        return
    }
  }

  private handleControl(op: SessionProtocolOp): void {
    if (op.kind === SNAPSHOT_REQUEST_KIND) this.friendKeepsWork(op.payload.keepsWork === true)
    switch (op.kind) {
      case SESSION_END_KIND:
        void this.endedByOther('peer')
        return
      case MAP_CHECK_KIND:
        this.unconfirmed.confirm(op.payload.seen)
        this.check.receive(op.payload)
        return
      case PROJECT_CHECK_KIND:
        this.projectRecord?.confirm(op.payload.seen)
        this.recordSeen = op.payload.seen
        this.projectCheck.receive({ mapId: '', ...op.payload })
        return
      case MAP_DIFFERS_KIND:
        this.drifted(false)
        return
      default:
        this.snapshotExchange.handle(op)
    }
  }

  private friendKeepsWork(keeps: boolean): void {
    this.keepsWork = keeps
    this.engine?.setFriendKeepsWork(keeps)
  }

  private sendControl(kind: string, payload: object): void {
    if (this.over) return
    this.peer.sendOp({ kind, payload, peerId: this.peerId, seq: this.controlSeq++ })
  }

  /** The sequence number our next map edit gets, i.e. how many we have made. */
  private get ownSeq(): number {
    return this.controller?.peekNextSeq() ?? this.nextSeq
  }

  private peerEditDone(op: Operation): void {
    this.peerSeq = Math.max(this.peerSeq, op.seq + 1)
    for (const [mapId, edits] of Object.entries(op.settled ?? {})) {
      const map = this.maps?.find(mapId)
      if (map && !(map instanceof Promise)) tileHistoryOf(map.mapData).settle(edits)
    }
    if (op.mapId) this.edited(op.mapId)
    const command = op.over && op.mapId ? decodeOperation(op)?.command : undefined
    if (op.mapId && command) this.onMapWrittenOver?.(op.mapId, command)
    const lost = removedUnderOnMap(op, this.underway.unseenBy(op))
    if (lost) this.onMapEditLost?.(lost)
  }

  /** The host is the one that asks, so a difference is found once and not twice. */
  private edited(mapId: string): void {
    if (!this.isGuest) this.check.touch(mapId)
  }

  private projectEdited(op: ProjectOp, own: boolean): void {
    if (op.kind === SPRITESET_REMOVE_KIND || op.kind === MAP_REMOVE_KIND) this.uncountedEdit(own)
    else if (!this.isGuest && (isRecordOp(op) || isValueOp(op))) this.projectCheck.touch('')
  }

  /** A whole sheet or map came or went. The counts of the check know only edits. */
  private uncountedEdit(own: boolean): void {
    this.projectCheck.outdate(own)
    if (!this.isGuest) this.projectCheck.touch('')
  }

  private isIdle(): boolean {
    return this.router.isEmpty && !this.engineComing && !this.engine?.whenSettled() && !this.engine?.isStroking()
  }

  private digestOf(mapId: string): string | null {
    const map = this.maps?.find(mapId)
    if (!map || map instanceof Promise) return null
    this.engine?.releaseMap(mapId)
    return mapDigest(map.mapData)
  }

  private drifted(tellPeer: boolean): void {
    if (this.over || this.hasDrifted) return
    this.hasDrifted = true
    if (tellPeer) this.sendControl(MAP_DIFFERS_KIND, { mapId: '' })
    this.events.emit('drifted', undefined)
  }

  /**
   * Which engine shows a map right now. `null` when none does; `coming` when
   * one is being started, so that edits wait for it. Call it before an engine
   * is torn down, and again whenever this changes; the same engine twice is
   * no change.
   */
  setEngine(engine: Engine | null, coming = false): void {
    if (this.over) return
    if (engine !== this.engine) {
      this.disconnectEngine()
      this.engine = engine
      if (engine) this.connectEngine(engine)
    }
    this.engineComing = coming
    this.router.setEngine(engine, coming)
  }

  private connectEngine(engine: Engine): void {
    engine.setGuest(this.isGuest)
    engine.setFriendKeepsWork(this.keepsWork)
    this.controller = new SessionController({
      engine,
      session: this.peer,
      peerId: this.peerId,
      firstSeq: this.nextSeq,
      listens: false,
      stamp: (op, lift) => this.stampEdit(op, lift),
    })
    this.cursorRenderer = new RemoteCursorRenderer(engine, this.awareness)
    // The manager throttles, so the unreliable channel does not flood.
    this.engineSubs.push(
      engine.onPointerMoved(({ sceneId, worldX, worldY }) => {
        this.awareness.sendCursor({ sceneId, x: worldX, y: worldY })
      }),
      engine.onSelectionChanged((placementIds) => this.awareness.sendSelection({ placementIds })),
      () => engine.setGuest(false),
      () => engine.setFriendKeepsWork(false),
    )
    const mapSub = engine.events.on(EngineEvent.MAP_LOADED, () => this.hidePointer())
    this.engineSubs.push(() => mapSub.close())
  }

  private disconnectEngine(): void {
    if (!this.engine) return
    this.nextSeq = this.ownSeq
    for (const dispose of this.engineSubs.splice(0)) dispose()
    this.cursorRenderer?.close()
    this.cursorRenderer = null
    this.controller?.close()
    this.controller = null
    this.engine = null
    this.hidePointer()
  }

  /** Our pointer is on no map yet or any more; without this the peer keeps seeing it where it last was. */
  private hidePointer(): void {
    this.awareness.hideCursor()
    this.awareness.sendSelection({ placementIds: [] })
  }

  private stampEdit(op: Operation, lift?: Command): Operation {
    if (op.mapId) this.edited(op.mapId)
    if (WITH_WORDS.has(op.kind)) this.rememberWords(op)
    this.underway.sent(op)
    if (this.isGuest) this.unconfirmed.sent(op, lift)
    return { ...op, seen: this.peerSeq, ...this.overMark() }
  }

  private rememberWords(op: Operation): void {
    const command = decodeOperation(op)?.command
    if (command) this.written.add(textsOf(writtenOverOnMap(command)?.changes, op.payload))
  }

  wroteOnMap(words: string): boolean {
    return this.written.has(words)
  }

  private overMark(): { over?: true } {
    return this.isWritingOver?.() ? { over: true } : {}
  }

  /**
   * Drive the WebRTC handshake to a fully-connected state.
   *
   * Resolves once the underlying {@link PeerSession} transitions to
   * `'connected'` — i.e. both data channels are open and ready for
   * traffic. Rejects with a `CollabTimeoutError` if the negotiation
   * doesn't reach `'connected'` within {@link PEER_CONNECT_TIMEOUT_MS}
   * (or the override passed via
   * {@link CollabSessionOptions.peerConnectTimeoutMs}).
   *
   * Once `'connected'`, an initial `presence` frame goes out so the
   * remote peer's roster + cursor UI populate immediately. Repeat
   * announces are cheap — the receiver dedupes by comparing against
   * its tracked state.
   */
  async start(): Promise<void> {
    const announceOnConnect = this.peer.events.on('state-changed', ({ state }) => {
      if (state === 'connected') this.awareness.announce()
    })
    this.subscriptions.push(() => announceOnConnect.close())

    try {
      await withTimeout('CollabSession peer.connect', this.peerConnectTimeoutMs, this.peer.connect())
      // peer.connect() resolves on ICE-gather-started, not connected.
      // Wait for the actual `'connected'` state under the same deadline
      // (minus what peer.connect() already consumed — we don't track
      // elapsed precisely; the remaining budget is approximately
      // `timeout - 0`, which is fine for the typical sub-second LAN).
      await withTimeout(
        'CollabSession reach connected state',
        this.peerConnectTimeoutMs,
        waitForPeerConnected(
          () => this.peer.getState(),
          (listener) => {
            const sub = this.peer.events.on('state-changed', ({ state }) => listener(state))
            return () => sub.close()
          },
        ),
      )
    } catch (err) {
      log.warn('start() failed during peer negotiation', err)
      throw err
    }
    // If `waitForPeerConnected` resolved synchronously (already connected
    // before we subscribed), the announce-on-connect listener never
    // fired. Fire once immediately so late wires don't lose the
    // first presence frame.
    if (this.peer.getState() === 'connected') this.awareness.announce()
  }

  /**
   * Joiner-side convenience: pull the host's current project state.
   * Resolves with the parsed {@link ProjectSnapshot}; the caller
   * (typically the maker's sandbox-write step) is responsible for
   * landing it on disk + opening it as the active project.
   *
   * Times out after `timeoutMs` (default 10 s) — long enough for
   * a fat snapshot over a slow LAN, short enough to surface a
   * stalled host before the user gives up.
   *
   * Edits that came before the copy and are in it already are dropped; the
   * later ones wait until the copy is open.
   */
  async requestSnapshot(timeoutMs?: number): Promise<ProjectSnapshot> {
    const snapshot = await this.snapshotExchange.request(this.roomId, timeoutMs)
    this.friendKeepsWork(snapshot.keepsWork === true)
    const { opWatermark } = snapshot
    if (opWatermark) {
      this.router.drop((op) => isCoveredByWatermark(op, opWatermark))
      this.peerSeq = opWatermark.nextSeq
      this.recordStart = opWatermark.projectNextSeq ?? 0
    }
    return snapshot
  }

  /**
   * Broadcast a project-level op (cast mutation) to the peer. The
   * caller builds the op content (it owns the character data); this
   * stamps the peer id + a per-peer sequence and sends it on the
   * reliable op channel. No-op once closed. Works without an engine.
   */
  sendProjectOp(build: (ctx: { peerId: string; seq: number }) => ProjectOp): void {
    if (this.over) return
    const op = build(this.stamper.next())
    // Asking for a file, or giving one, changes no game; edits of the record are confirmed.
    const isFile = op.kind === FILE_WANTED_KIND || op.kind === FILE_PART_KIND
    const isCounted = isRecordOp(op) || isValueOp(op)
    if (isFile || (isCounted && this.projectRecord)) this.peer.sendOp(op)
    else this.sendUnconfirmed(op)
    this.projectEdited(op, true)
  }

  private sendUnconfirmed(op: Parameters<PeerSession['sendOp']>[0]): void {
    this.sentUnconfirmed = true
    this.peer.sendOp(op)
  }

  /**
   * Send an edit of ours on a map no engine shows; those of an engine are sent
   * by its controller. One count for both, or the peer would take one for the other.
   */
  sendMapEdit(mapId: string, command: Command, direction: CommandDirection = 'apply'): void {
    if (this.over) return
    if (this.controller) {
      this.controller.send(command, mapId, direction)
      return
    }
    const { kind, payload } = command
    const edit = command instanceof ResizeMapCommand ? { edit: editNameOf(command) } : {}
    this.peer.sendOp(
      this.stampEdit({ kind, payload, peerId: this.peerId, seq: this.nextSeq++, direction, mapId, ...edit }),
    )
  }

  /**
   * Broadcast a sprite-set import to peers, chunked so the image bytes
   * clear the SCTP single-send ceiling. Each chunk is a normal project
   * op (own peer id + seq); the receiver reassembles by transfer id.
   * No-op once closed.
   */
  sendSpriteSetAdd(payload: SpriteSetAddPayload): void {
    if (this.over) return
    const transferId = this.stamper.nextTransferId('s')
    for (const chunk of chunkSpriteSetAdd({ transferId, payload })) {
      this.sendUnconfirmed(this.stamper.stamp(chunk))
    }
    this.uncountedEdit(true)
  }

  /**
   * Broadcast a map creation (new map or duplicate) to peers — chunked
   * like a sprite-set add, because the whole {@link MapData} rides
   * along and a real map is far over the SCTP single-send ceiling.
   * No-op once closed.
   */
  sendMapCreate(payload: MapCreatePayload): void {
    if (this.over) return
    const transferId = this.stamper.nextTransferId('m')
    for (const chunk of chunkMapCreate({ transferId, payload })) {
      this.sendUnconfirmed(this.stamper.stamp(chunk))
    }
    this.uncountedEdit(true)
  }

  /** Send peers the picture the windows are drawn from, chunked like a sprite-set add. No-op once closed. */
  sendSkinPicture(payload: SkinPicturePayload): void {
    if (this.over) return
    const transferId = this.stamper.nextTransferId('w')
    for (const chunk of chunkSkinPicture({ transferId, payload })) {
      this.sendUnconfirmed(this.stamper.stamp(chunk))
    }
  }

  /** Whether the underlying peer connection is currently connected. */
  isConnected(): boolean {
    return this.peer.getState() === 'connected'
  }

  /**
   * End the session from this side, at once: nothing the other side sends
   * counts any more, not even what is already here and waiting. The goodbye
   * goes out as the last message; then the line is closed.
   */
  end(): void {
    if (this.over) return
    if (!this.isConnected()) {
      this.close('ended')
      return
    }
    this.sendControl(SESSION_END_KIND, {})
    this.stop()
    this.goodbye = setTimeout(() => this.close('ended'), GOODBYE_MS)
  }

  /** The other side ended it, or the connection broke. What it sent before that still counts. */
  private async endedByOther(by: 'peer' | 'lost'): Promise<void> {
    if (this.over || this.ending) return
    this.ending = true
    await Promise.race([this.router.drained(), new Promise((r) => setTimeout(r, LAST_EDITS_MS))])
    if (this.over) return
    this.close('ended')
    this.events.emit('ended', { by })
  }

  /** Take nothing in and send nothing more. */
  private stop(): void {
    if (this.over) return
    // Before the goodbye: a pointer that moves after it brings us back as a ghost.
    this.disconnectEngine()
    try {
      this.awareness.leave()
    } catch {
      /* channel may already be torn down */
    }
    this.over = true
    this.router.close()
    this.check.close()
    this.projectCheck.close()
    this.snapshotExchange.dispose()
    this.projectOps.clear()
    this.spriteSetAdds.clear()
    this.mapCreates.clear()
    this.skinPictures.clear()
    this.spriteSetReassembler.clear()
    this.mapCreateReassembler.clear()
    this.skinPictureReassembler.clear()
  }

  /** Tear down. Idempotent. The caller knows why, so no `ended` follows. */
  close(reason = 'closed'): void {
    if (this.closed) return
    this.closed = true
    this.stop()
    if (this.goodbye !== null) clearTimeout(this.goodbye)
    for (const dispose of this.subscriptions.splice(0)) {
      try {
        dispose()
      } catch {
        /* best-effort */
      }
    }
    this.peer.close(reason)
    this.resolveClosed()
  }
}
