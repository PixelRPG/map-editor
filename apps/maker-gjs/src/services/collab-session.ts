import {
  ASSISTANT_PEER_ID,
  AwarenessManager,
  type AwarenessMessage,
  type AwarenessPeerInfo,
  captureProjectSnapshot,
  type Command,
  type CommandDirection,
  decodeOperation,
  EditZoneCommand,
  type Engine,
  EngineEvent,
  type GameProjectResource,
  isAwarenessMessage,
  type LostEdit,
  type MapCreatePayload,
  mapDigest,
  MAX_FILE_BYTES,
  type Operation,
  type PeerRole,
  type PeerSession,
  PlaceObjectCommand,
  type ProjectFiles,
  type ProjectOp,
  type ProjectSnapshot,
  RemoteCursorRenderer,
  RenameLayerCommand,
  type SignallingTransport,
  type SkinPicturePayload,
  type SpriteSetAddPayload,
  tileHistoryOf,
  writtenOverOnMap,
} from '@pixelrpg/engine'

import { CollabLink, type CollabLinkOwner, type LinkSink } from './collab-link.ts'
import { type ClosedMaps, MAX_WAITING_EDITS } from './collab-map-ops.ts'
import { PEER_CONNECT_TIMEOUT_MS } from './collab-peer-connect.ts'
import { colourForPeer } from './collab-peer-colour.ts'
import type { FileSink, ProjectOpContext, SharedRecord } from './project-store-broadcast.ts'
import { RecentWords, textsOf } from './recent-words.ts'
import { pathInFolder, readFileInFolder } from './file-io.ts'
import { gameIdOf } from './game-id.ts'
import { asPng } from './png-file.ts'
import { TypedEmitter } from './typed-emitter.ts'

/** Edits of a map that can hold something a person wrote. */
const WITH_WORDS: ReadonlySet<string> = new Set([
  RenameLayerCommand.KIND,
  PlaceObjectCommand.KIND,
  EditZoneCommand.KIND,
])

export { PEER_CONNECT_TIMEOUT_MS } from './collab-peer-connect.ts'

/** A host shares its game between two strokes, with every sheet loaded; neither takes this long. */
const CALM_WAIT_MS = 5_000

export interface CollabSessionEvents {
  /** The last other person is gone: they said so (`peer`), or the connection broke (`lost`). */
  ended: { by: 'peer' | 'lost' }
  /** Host only: one of several is gone, the others go on. */
  'guest-left': { by: 'peer' | 'lost'; peerName: string | null }
  /** The games are no longer the same. At most once for each person. */
  drifted: undefined
  /** A connection got lost for a moment, or is back. */
  'link-changed': undefined
}

export interface CollabSessionOptions {
  /** The host's open project: what a guest gets a copy of. */
  project?: () => GameProjectResource | null
  role: PeerRole
  /** The line of a guest to the host. A host has none yet, see {@link CollabSession.letIn}. */
  signalling?: SignallingTransport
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
 * One shared session: the lines to the other people, and what all of them
 * share. A guest has one {@link CollabLink}, to the host; a host has one for
 * each guest and passes on what comes by one to the others, in the moment it
 * puts it into its own game. So the host's order is everybody's.
 *
 * It outlives the engines. Opening a map starts an engine and leaving it ends
 * that engine; {@link setEngine} says which one is there right now. Edits of
 * the others go into the engine or, when their map is not on screen, into the
 * map's data.
 *
 * It ends in two ways: {@link end} from this side, `ended` from the others.
 *
 * The maker's entry point imports `@gjsify/webrtc/register`, which provides
 * `globalThis.RTCPeerConnection`; it is GJS-only, so it stays out of here for
 * the Node test build.
 */
export class CollabSession implements CollabLinkOwner {
  readonly awareness: AwarenessManager
  /** The host's game is played here: only the host saves it. */
  readonly isGuest: boolean
  readonly peerId: string
  /** See `ProjectSyncSession`; the `ProjectStore` registers all of these. */
  projectRecord: SharedRecord | null = null
  isWritingOver: (() => boolean) | null = null
  onMapWrittenOver: ((mapId: string, command: Command) => void) | null = null
  onMapEditLost: ((lost: LostEdit) => void) | null = null

  private readonly events = new TypedEmitter<CollabSessionEvents>()
  private readonly links: CollabLink[] = []
  /** Those whose game is ours: a guest that has no copy yet gets what is done now with it. */
  private readonly inGame = new Set<CollabLink>()
  /** Whose handshake is not over: {@link letIn} says how it went. */
  private readonly entering = new Set<CollabLink>()
  private made = 0
  private readonly names = new Map<string, string>()
  private lastPeerName: string | null = null
  /** Host only: the last each guest said of themselves, by kind, for the next one who comes. */
  private readonly said = new Map<string, Map<AwarenessMessage['type'], AwarenessMessage>>()
  private cursorRenderer: RemoteCursorRenderer | null = null
  private maps: ClosedMaps | null = null
  private engine: Engine | null = null
  private engineComing = false
  private over = false
  private readonly written = new RecentWords()
  private readonly project: (() => GameProjectResource | null) | null
  /** Undoes what {@link setEngine} connected. */
  private readonly engineSubs: Array<() => void> = []
  private projectOpSink: LinkSink<ProjectOp> | null = null
  private spriteSetAddSink: FileSink<SpriteSetAddPayload> | null = null
  private mapCreateSink: FileSink<MapCreatePayload> | null = null
  private skinPictureSink: FileSink<SkinPicturePayload> | null = null

  constructor(private readonly opts: CollabSessionOptions) {
    this.peerId = opts.peerId
    this.isGuest = opts.role === 'joiner'
    this.project = opts.project ?? null
    // The colour comes from the id, so everybody has one of their own that stays.
    const localInfo = opts.localInfo ?? { displayName: opts.peerId, color: colourForPeer(opts.peerId) }
    this.awareness = new AwarenessManager({
      localPeerId: opts.peerId,
      localInfo,
      send: (message) => {
        for (const link of this.links) link.peer.sendAwareness(message)
      },
    })
    this.awareness.on('peer-changed', ({ peerId, info }) => {
      if (peerId === ASSISTANT_PEER_ID || info.displayName === peerId) return
      this.names.set(peerId, info.displayName)
      this.lastPeerName = info.displayName
    })
    if (opts.signalling) this.addLink(opts.signalling)
  }

  private addLink(signalling: SignallingTransport): CollabLink {
    const { opts } = this
    const link = new CollabLink(this, {
      id: String(++this.made),
      signalling,
      connectTimeoutMs: opts.peerConnectTimeoutMs ?? PEER_CONNECT_TIMEOUT_MS,
      rtcFactory: opts.rtcFactory,
      maxWaiting: opts.maxWaitingEdits ?? MAX_WAITING_EDITS,
    })
    this.links.push(link)
    link.peer.events.on('link-changed', () => this.events.emit('link-changed', undefined))
    link.peer.events.on('state-changed', ({ state }) => {
      if (state === 'connected') this.awareness.announce()
    })
    this.bindSinks(link)
    link.setMaps(this.maps)
    if (this.isGuest) this.inGame.add(link)
    link.routeTo(this.engine, this.engineComing)
    return link
  }

  on<K extends keyof CollabSessionEvents>(event: K, listener: (payload: CollabSessionEvents[K]) => void): () => void {
    return this.events.on(event, listener)
  }

  // ── The people ──

  /** The connection to the host, or to the first of the guests. */
  get peer(): PeerSession {
    return this.links[0].peer
  }

  /** How many others are here, or on their way in. */
  get size(): number {
    return this.links.length
  }

  /** Connect the line that was there from the beginning. */
  async start(): Promise<void> {
    await this.links[0].start()
  }

  /** Host only: a guest comes in. Rejects when the line does not come about; the others notice nothing. */
  async letIn(signalling: SignallingTransport): Promise<void> {
    const link = this.addLink(signalling)
    this.entering.add(link)
    try {
      await link.start()
    } catch (err) {
      link.close('host-start-failed')
      this.drop(link)
      throw err
    } finally {
      this.entering.delete(link)
    }
  }

  private drop(link: CollabLink): void {
    const at = this.links.indexOf(link)
    if (at >= 0) this.links.splice(at, 1)
    this.inGame.delete(link)
    this.projectRecord?.gone(link.id)
  }

  /** The name of who is or was in this session by that id. */
  nameOf(peerId: string | null | undefined): string | null {
    return (peerId && this.names.get(peerId)) || null
  }

  /** Who is on the other side, also after they left; `null` before they said so. */
  get peerName(): string | null {
    return this.nameOf(this.links[0]?.remoteId) ?? this.lastPeerName
  }

  /** Whether a connection got lost for a moment. */
  isReconnecting(): boolean {
    return this.links.some(({ peer }) => peer.isReconnecting())
  }

  /** Whether somebody is connected. */
  isConnected(): boolean {
    return this.links.some((link) => link.isConnected())
  }

  /** See {@link CollabLink.mayLackEdits}: asked by a guest, about the host. */
  mayLackEdits(by: 'me' | 'peer' | 'lost'): boolean {
    return this.links[0]?.mayLackEdits(by) ?? false
  }

  // ── What the project store registers ──

  /** The single applier of what the others do to the project; without one it waits. */
  get onProjectOpReceived(): LinkSink<ProjectOp> | null {
    return this.projectOpSink
  }
  set onProjectOpReceived(sink: LinkSink<ProjectOp> | null) {
    this.projectOpSink = sink
    this.eachLink(({ projectOps, id }) => projectOps.set(sink && ((op) => sink(op, id))))
  }

  /** Takes in a whole sheet with its picture. */
  get onSpriteSetAddReceived(): FileSink<SpriteSetAddPayload> | null {
    return this.spriteSetAddSink
  }
  set onSpriteSetAddReceived(sink: FileSink<SpriteSetAddPayload> | null) {
    this.spriteSetAddSink = sink
    this.eachLink((link) =>
      link.spriteSetAdds.set(this.passing(sink, link, (other, payload) => other.sendSpriteSetAdd(payload))),
    )
  }

  /** Takes in a whole new map: maps are files, and there is no other way to get one. */
  get onMapCreateReceived(): FileSink<MapCreatePayload> | null {
    return this.mapCreateSink
  }
  set onMapCreateReceived(sink: FileSink<MapCreatePayload> | null) {
    this.mapCreateSink = sink
    this.eachLink((link) =>
      link.mapCreates.set(this.passing(sink, link, (other, payload) => other.sendMapCreate(payload))),
    )
  }

  /** Takes in the picture the windows are drawn from. */
  get onSkinPictureReceived(): FileSink<SkinPicturePayload> | null {
    return this.skinPictureSink
  }
  set onSkinPictureReceived(sink: FileSink<SkinPicturePayload> | null) {
    this.skinPictureSink = sink
    this.eachLink((link) =>
      link.skinPictures.set(this.passing(sink, link, (other, payload) => other.sendSkinPicture(payload))),
    )
  }

  /** The open project's maps. */
  get closedMaps(): ClosedMaps | null {
    return this.maps
  }
  set closedMaps(maps: ClosedMaps | null) {
    this.maps = maps
    this.eachLink((link) => link.setMaps(maps))
  }

  /** See `ProjectSyncSession.recordStart`; known once the copy is here. */
  get recordStart(): number {
    return this.links[0]?.recordStart ?? 0
  }

  private bindSinks(link: CollabLink): void {
    const { projectOpSink } = this
    // The order of `bindProjectSinks`.
    link.skinPictures.set(this.passing(this.skinPictureSink, link, (other, p) => other.sendSkinPicture(p)))
    link.spriteSetAdds.set(this.passing(this.spriteSetAddSink, link, (other, p) => other.sendSpriteSetAdd(p)))
    link.projectOps.set(projectOpSink && ((op) => projectOpSink(op, link.id)))
    link.mapCreates.set(this.passing(this.mapCreateSink, link, (other, p) => other.sendMapCreate(p)))
  }

  /** `sink`, and on to the others what it took. */
  private passing<T>(
    sink: FileSink<T> | null,
    from: CollabLink,
    send: (other: CollabLink, payload: T) => void,
  ): ((payload: T) => void) | null {
    if (!sink) return null
    return (payload) => {
      if (sink(payload, from.id) !== false) this.eachOther(from, (other) => send(other, payload))
    }
  }

  /** A copy of the list: a line that breaks meanwhile leaves it. */
  private eachLink(run: (link: CollabLink) => void): void {
    for (const link of [...this.links]) run(link)
  }

  private eachInGame(run: (link: CollabLink) => void): void {
    for (const link of [...this.inGame]) run(link)
  }

  private eachOther(from: CollabLink, run: (link: CollabLink) => void): void {
    this.eachInGame((link) => {
      if (link !== from) run(link)
    })
  }

  // ── The copy a guest gets ──

  /** Guest: pull the game as the host has it right now; see {@link CollabLink.requestSnapshot}. */
  async requestSnapshot(timeoutMs?: number): Promise<ProjectSnapshot> {
    const [link] = this.links
    const snapshot = await link.requestSnapshot(this.opts.roomId ?? '', timeoutMs)
    this.tellKeepsWork()
    return snapshot
  }

  /**
   * The host's project as it is right now. The watermark says which edits are
   * in it: it is read in the same moment as the painted tiles are brought into
   * the data. An edit made while the pictures are read may be in the copy and
   * still be sent after it; every edit can be applied twice.
   */
  async capture(link: CollabLink): Promise<ProjectSnapshot | null> {
    const loading = this.project?.()
    // One that cannot be read is left out of the copy; it must not keep the others from coming.
    if (loading) await Promise.allSettled(loading.data.maps.map(({ id }) => loading.loadMap(id)))
    await this.calm()
    const resource = this.over || !this.links.includes(link) ? null : this.project?.()
    if (!resource) return null
    // Nothing may wait from here to the capture, which begins with a copy of the
    // maps: they, the count of our edits and the mark in each map's history
    // speak of the same moment.
    for (const { id } of resource.data.maps) {
      this.engine?.releaseMap(id)
      const map = resource.maps.get(id)
      if (map) tileHistoryOf(map.mapData).share(link.id)
    }
    this.enter(link)
    const gameId = gameIdOf(folderOf(resource))
    const projectNextSeq = this.projectRecord?.shared(link.id) ?? 0
    const opWatermark = { peerId: this.peerId, nextSeq: link.sentEdits, projectNextSeq }
    return { ...(await captureProjectSnapshot(resource, filesOf(resource))), opWatermark, gameId, keepsWork: true }
  }

  /** Half a stroke must not travel: it could still be taken back. Nor a sheet that was brought in just now, without its picture. */
  private async calm(): Promise<void> {
    const until = Date.now() + CALM_WAIT_MS
    while ((this.engine?.isStroking() || this.hasSheetsLoading()) && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 50))
    }
  }

  private hasSheetsLoading(): boolean {
    const resource = this.project?.()
    if (!resource) return false
    const unreadable = new Set(resource.missingPictures().map(({ spriteSetId }) => spriteSetId))
    return resource.data.spriteSets.some(({ id }) => !resource.spriteSets.has(id) && !unreadable.has(id))
  }

  /** From here on this guest hears of everything. */
  private enter(link: CollabLink): void {
    if (this.inGame.has(link)) return
    this.inGame.add(link)
    if (this.engine) link.connectEngine(this.engine)
    this.tellKeepsWork()
    // The others said who and where they are before this one came.
    for (const [peerId, said] of this.said) {
      if (peerId !== link.remoteId) for (const message of said.values()) link.peer.sendAwareness(message)
    }
  }

  // ── What a line asks and tells ──

  isIdle(): boolean {
    return !this.engineComing && !this.engine?.whenSettled() && !this.engine?.isStroking()
  }

  digestOf(mapId: string): string | null {
    const map = this.maps?.find(mapId)
    if (!map || map instanceof Promise) return null
    this.engine?.releaseMap(mapId)
    return mapDigest(map.mapData)
  }

  marksOf(op: Operation): Partial<Operation> {
    if (WITH_WORDS.has(op.kind)) this.rememberWords(op)
    return this.isWritingOver?.() ? { over: true } : {}
  }

  private rememberWords(op: Operation): void {
    const command = decodeOperation(op)?.command
    if (command) this.written.add(textsOf(writtenOverOnMap(command)?.changes, op.payload))
  }

  wroteOnMap(words: string): boolean {
    return this.written.has(words)
  }

  applied(link: CollabLink, op: Operation): void {
    this.eachOther(link, (other) => other.passOn(op, link))
  }

  mapWrittenOver(mapId: string, command: Command): void {
    this.onMapWrittenOver?.(mapId, command)
  }

  mapEditLost(lost: LostEdit): void {
    this.onMapEditLost?.(lost)
  }

  /** What somebody says of themselves; the host passes it on, but nobody speaks for another person. */
  awarenessCame(link: CollabLink, data: unknown): void {
    if (this.isGuest) {
      this.awareness.handleInbound(data)
      return
    }
    if (!isAwarenessMessage(data)) return
    if (link.remoteId === null && data.peerId !== ASSISTANT_PEER_ID) {
      link.remoteId = data.peerId
      this.known(link)
    }
    const isOwnWord = data.peerId === ASSISTANT_PEER_ID || data.peerId === link.remoteId
    if (!isOwnWord || data.peerId === this.peerId) return
    const said = this.said.get(data.peerId) ?? new Map()
    this.said.set(data.peerId, said.set(data.type, data))
    if (data.type === 'leave') this.said.delete(data.peerId)
    this.awareness.handleInbound(data)
    this.eachOther(link, (other) => other.peer.sendAwareness(data))
  }

  /** Somebody who comes back was not missed yet: the old line is a dead one. */
  known(link: CollabLink): void {
    const old = this.links.find((other) => other !== link && other.remoteId === link.remoteId)
    if (!old) return
    old.close('ended')
    this.drop(old)
    this.settleEditsOf(old)
  }

  drifted(): void {
    this.events.emit('drifted', undefined)
  }

  ended(link: CollabLink, by: 'peer' | 'lost'): void {
    if (this.entering.has(link)) return
    const peerName = this.nameOf(link.remoteId) ?? this.lastPeerName
    if (this.links.length <= 1) {
      this.close('ended')
      this.events.emit('ended', { by })
      return
    }
    this.drop(link)
    this.settleEditsOf(link)
    const { remoteId: peerId } = link
    if (peerId) {
      this.said.delete(peerId)
      this.awareness.handleInbound({ type: 'leave', peerId })
      this.eachInGame((other) => other.peer.sendAwareness({ type: 'leave', peerId }))
    }
    this.events.emit('guest-left', { by, peerName })
  }

  /** Who is gone undoes nothing any more. */
  private settleEditsOf(link: CollabLink): void {
    for (const { id } of this.project?.()?.data.maps ?? []) {
      const map = this.maps?.find(id)
      if (map && !(map instanceof Promise)) tileHistoryOf(map.mapData).leave(link.id, link.apps)
    }
  }

  private tellKeepsWork(): void {
    this.engine?.setFriendKeepsWork(this.keepsWork)
  }

  /** Whether everybody's app keeps what a friend did to a new thing when that is undone. */
  private get keepsWork(): boolean {
    return this.links.length > 0 && this.links.every(({ keepsWork }) => keepsWork)
  }

  // ── The engine ──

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
    this.eachLink((link) => link.routeTo(engine, coming))
  }

  private connectEngine(engine: Engine): void {
    engine.setGuest(this.isGuest)
    engine.setFriendKeepsWork(this.keepsWork)
    this.eachInGame((link) => link.connectEngine(engine))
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
    for (const dispose of this.engineSubs.splice(0)) dispose()
    this.cursorRenderer?.close()
    this.cursorRenderer = null
    this.eachLink((link) => link.disconnectEngine())
    this.engine = null
    this.hidePointer()
  }

  /** Our pointer is on no map yet or any more; without this the others keep seeing it where it last was. */
  private hidePointer(): void {
    this.awareness.hideCursor()
    this.awareness.sendSelection({ placementIds: [] })
  }

  // ── Out ──

  /**
   * Send an edit of the project to everybody, or to the one line `to`. `build`
   * is asked once for each line: every line has numbers of its own.
   */
  sendProjectOp(build: (ctx: ProjectOpContext) => ProjectOp, to?: string): void {
    this.eachInGame((link) => {
      if (to === undefined || to === link.id) link.sendProjectOp(build)
    })
  }

  /** The same for an edit that came by the line `from`: to all the others. */
  passOn(from: string, build: (ctx: ProjectOpContext) => ProjectOp): void {
    this.eachInGame((link) => {
      if (link.id !== from) link.sendProjectOp(build)
    })
  }

  /** Send an edit of ours on a map no engine shows; those of an engine send themselves. */
  sendMapEdit(mapId: string, command: Command, direction: CommandDirection = 'apply'): void {
    this.eachInGame((link) => link.sendMapEdit(mapId, command, direction))
  }

  sendSpriteSetAdd(payload: SpriteSetAddPayload): void {
    this.eachInGame((link) => link.sendSpriteSetAdd(payload))
  }

  sendMapCreate(payload: MapCreatePayload): void {
    this.eachInGame((link) => link.sendMapCreate(payload))
  }

  sendSkinPicture(payload: SkinPicturePayload): void {
    this.eachInGame((link) => link.sendSkinPicture(payload))
  }

  // ── The end ──

  /** Resolves when all lines are closed, the goodbyes included. */
  get whenClosed(): Promise<void> {
    return this.allClosed ?? Promise.all(this.links.map((link) => link.whenClosed)).then(() => {})
  }
  private allClosed: Promise<void> | null = null

  /** End the session from this side, at once, with a goodbye to everybody. See {@link CollabLink.end}. */
  end(): void {
    if (this.over) return
    this.stop()
    this.eachLink((link) => link.end())
  }

  /** Take nothing in and send nothing more, but the goodbye. */
  private stop(): void {
    if (this.over) return
    this.allClosed = this.whenClosed
    // Before the goodbye: a pointer that moves after it brings us back as a ghost.
    this.disconnectEngine()
    this.awareness.leave()
    this.over = true
  }

  /** Tear down. Idempotent. The caller knows why, so no `ended` follows. */
  close(reason = 'closed'): void {
    this.stop()
    this.eachLink((link) => link.close(reason))
  }
}
