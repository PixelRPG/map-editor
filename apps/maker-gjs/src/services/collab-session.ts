import {
  ASSISTANT_PEER_ID,
  AwarenessManager,
  type AwarenessMessage,
  type AwarenessPeerInfo,
  captureProjectSnapshot,
  copyMap,
  type Command,
  type CommandDirection,
  decodeOperation,
  EditZoneCommand,
  type Engine,
  EngineEvent,
  type GameProjectResource,
  isAwarenessMessage,
  type LostEdit,
  type Overruled,
  type MapCopy,
  type MapCreatePayload,
  mapDigest,
  type EndedBy,
  type Operation,
  PEER_CONNECT_TIMEOUT_MS,
  type PeerRole,
  type PeerSession,
  type PictureTurn,
  PlaceObjectCommand,
  type ProjectOp,
  type ProjectSnapshot,
  RemoteCursorRenderer,
  RenameLayerCommand,
  type SignallingTransport,
  type SkinPicturePayload,
  type SpriteSetAddPayload,
  receivedTaken,
  takeOver,
  tileHistoryOf,
  unpackHistory,
  writtenOverOnMap,
} from '@pixelrpg/engine'

import { CollabLink, type CollabLinkOwner, LAST_EDITS_MS, type LinkSink } from './collab-link.ts'
import { type ClosedMaps, MAX_WAITING_EDITS } from './collab-map-ops.ts'
import { colourForPeer } from './collab-peer-colour.ts'
import type { DrawnPictures, FileSink, LastGiver, ProjectOpContext, SharedRecord } from './project-store-broadcast.ts'
import { RecentWords, textsOf } from './recent-words.ts'
import { gameIdOf } from './game-id.ts'
import { filesOf, folderOf } from './project-files.ts'
import { TypedEmitter } from './typed-emitter.ts'
import { WhoChanged } from './who-changed.ts'

/** Edits of a map that can hold something a person wrote. */
const WITH_WORDS: ReadonlySet<string> = new Set([
  RenameLayerCommand.KIND,
  PlaceObjectCommand.KIND,
  EditZoneCommand.KIND,
])

/** A host shares its game between two strokes, with every sheet loaded; neither takes this long. */
const CALM_WAIT_MS = 5_000
/** Presence travels on a channel that may lose it. Who is here, and who is not any more, is said again so often. */
const SAY_AGAIN_MS = 5_000
/** How long a goodbye may take after the last sign of life. */
const GOODBYE_UNDERWAY_MS = 1_000
/** So often it is said that somebody is gone. */
const LEAVE_TIMES = 3

export interface CollabSessionEvents {
  /** The last other person is gone: they said so (`peer`), or the connection broke (`lost`). */
  ended: { by: EndedBy }
  /** Host only: one of several is gone, the others go on. */
  'guest-left': { by: EndedBy; peerName: string | null }
  /** The games are no longer the same. At most once for each person. */
  drifted: { peerName: string | null }
  /** Guest only: the host just said that both have the same game, with everything that was made here in it. */
  'in-step': undefined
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
  onMapOverruled: ((all: readonly Overruled[]) => void) | null = null
  lastGiver: LastGiver | null = null

  private readonly events = new TypedEmitter<CollabSessionEvents>()
  private readonly links: CollabLink[] = []
  /** Those whose game is ours: a guest that has no copy yet gets what is done now with it. */
  private readonly inGame = new Set<CollabLink>()
  /** Whose handshake is not over: {@link letIn} says how it went. */
  private readonly entering = new Map<CollabLink, Promise<void>>()
  private made = 0
  private readonly names = new Map<string, string>()
  /** Who left last, or `null`. */
  private leftName: string | null = null
  /** Whose edit is being dealt with right now, by peer id. */
  private author: string | null = null
  /**
   * Host only: the last each guest said, by kind and whom it is about, for the
   * next one who comes. Our own assistant is under `null`. Everybody's
   * assistant has the same id, so on screen they are one; but it is only gone
   * when nobody has one any more.
   */
  private readonly said = new Map<CollabLink | null, Map<string, AwarenessMessage>>()
  /** Host only: who is gone, and how often that is still to be said. */
  private readonly gone = new Map<string, number>()
  private sayingAgain: ReturnType<typeof setInterval> | null = null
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
        if (message.peerId === ASSISTANT_PEER_ID && !this.isGuest) this.remember(null, message)
        for (const link of this.links) link.peer.sendAwareness(message)
      },
    })
    this.awareness.on('peer-changed', ({ peerId, info }) => {
      if (peerId === ASSISTANT_PEER_ID || info.displayName === peerId) return
      this.names.set(peerId, info.displayName)
    })
    if (opts.signalling) this.addLink(opts.signalling)
  }

  private addLink(signalling: SignallingTransport): CollabLink {
    const { opts } = this
    const seats = new Set(this.links.map(({ seat }) => seat))
    let seat = 0
    while (seats.has(seat)) seat++
    const link = new CollabLink(this, {
      id: String(++this.made),
      seat: this.isGuest ? null : seat,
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

  /**
   * Host only: a guest comes in. Rejects when the line does not come about, or their app does not match ours;
   * the others notice nothing. `onIn` runs before the game is copied for them: the copy needs what a session has.
   */
  async letIn(signalling: SignallingTransport, onIn: () => void = () => {}): Promise<void> {
    const link = this.addLink(signalling)
    let decided = () => {}
    this.entering.set(link, new Promise((resolve) => (decided = resolve)))
    try {
      await link.start()
      await link.asksForGame()
      this.entering.delete(link)
      onIn()
    } catch (err) {
      link.close('host-start-failed')
      this.drop(link)
      throw err
    } finally {
      this.entering.delete(link)
      decided()
    }
  }

  private drop(link: CollabLink): void {
    const at = this.links.indexOf(link)
    if (at >= 0) this.links.splice(at, 1)
    this.settleEditsOf(link)
    this.inGame.delete(link)
    this.projectRecord?.gone(link.id)
  }

  /** The name of who is or was in this session by that id. */
  nameOf(peerId: string | null | undefined): string | null {
    return (peerId && this.names.get(peerId)) || null
  }

  /**
   * Who a sentence about the other side is about: whose edit is being dealt
   * with, else the one other person there is. `null` when it could be several.
   */
  get peerName(): string | null {
    if (this.author) return this.nameOf(this.author)
    const others = this.awareness.getPeers().filter(({ peerId }) => peerId !== ASSISTANT_PEER_ID)
    return others.length > 1 ? null : (this.nameOf(others[0]?.peerId) ?? this.endName)
  }

  /** Whose edit is being dealt with this moment; `null` for one made here, or when nobody knows. */
  get authorName(): string | null {
    return this.nameOf(this.author)
  }

  private readonly changes = new WhoChanged()

  /** An edit of a friend is in the map. */
  mapEdited(mapId: string, payload: unknown): void {
    this.changes.note(mapId, payload, this.authorName)
  }

  /** Which friend was the last to change what an edit with this payload is about, as far as it is known. */
  whoChanged(mapId: string, payload: unknown): string | null {
    return this.changes.find(mapId, payload)
  }

  /** Who a session was with that is over: the host, or for the host the last guest. */
  get endName(): string | null {
    const [link] = this.links
    return this.links.length > 1 ? null : (this.nameOf(link?.remoteId) ?? this.leftName)
  }

  /** Whose game it is; `null` as long as a guest has heard nothing. */
  get hostId(): string | null {
    return this.isGuest ? (this.links[0]?.remoteId ?? null) : this.peerId
  }

  /** Who is out of reach right now, `null` for nobody or somebody without a name. */
  get silentName(): string | null {
    return this.nameOf(this.links.find(({ peer }) => peer.isReconnecting())?.remoteId)
  }

  during(author: string | null, run: () => void): void {
    const before = this.author
    this.author = author
    try {
      run()
    } finally {
      this.author = before
    }
  }

  /** Whether one of the lines is a dead one, or somebody is just leaving. */
  async hasSilentLine(): Promise<boolean> {
    // The first one is enough: somebody waits at the door.
    const silent = this.links.map(async (link) => {
      if (await this.isStaying(link)) throw new Error('stays')
    })
    return Promise.any(silent).then(
      () => true,
      () => false,
    )
  }

  /**
   * Whether the person on a line is there, and not on the way out: a sign of
   * life may have been sent right before the goodbye.
   */
  private async isStaying({ peer, whenLeaving }: CollabLink): Promise<boolean> {
    const stays = async () => {
      if (!(await peer.isAnswering())) return false
      await new Promise((resolve) => setTimeout(resolve, GOODBYE_UNDERWAY_MS))
      return true
    }
    return Promise.race([stays(), whenLeaving.then(() => false)])
  }

  /** Which numbers new pictures get here, see `PictureTurn`. */
  get pictureTurn(): PictureTurn {
    return this.isGuest ? (this.links[0]?.seat ?? 'guest') : 'host'
  }

  /** Whether a connection got lost for a moment. */
  isReconnecting(): boolean {
    return this.links.some(({ peer }) => peer.isReconnecting())
  }

  /** Nobody comes in here any more. */
  get isOver(): boolean {
    return this.over
  }

  /** Whether somebody is connected. */
  isConnected(): boolean {
    return this.links.some((link) => link.isConnected())
  }

  /** See {@link CollabLink.mayLackEdits}: asked by a guest, about the host. */
  mayLackEdits(by: 'me' | EndedBy): boolean {
    return this.links[0]?.mayLackEdits(by) ?? false
  }

  // ── What the project store registers ──

  /** The single applier of what the others do to the project; without one it waits. */
  get onProjectOpReceived(): LinkSink<ProjectOp> | null {
    return this.projectOpSink
  }
  set onProjectOpReceived(sink: LinkSink<ProjectOp> | null) {
    this.projectOpSink = sink
    this.eachLink((link) => link.projectOps.set(this.telling(sink, link)))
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
    // Before the first edit reaches one of them.
    if (maps) this.takeOverPast(maps)
    this.eachLink((link) => link.setMaps(maps))
  }

  /** What came with the copy beside its maps, by map, until the maps are open. */
  private readonly pasts = new Map<string, Pick<ProjectSnapshot['maps'][number], 'taken' | 'history'>>()

  private pictures: DrawnPictures | null = null
  /** What came with the copy about its pictures, until the sheets are open. */
  private drawnThere: unknown = null

  /** Who drew what on the pictures of the open project. */
  get drawn(): DrawnPictures | null {
    return this.pictures
  }
  set drawn(pictures: DrawnPictures | null) {
    this.pictures = pictures
    if (!pictures || !this.drawnThere) return
    pictures.takeOver(this.drawnThere)
    this.drawnThere = null
  }

  private rememberPast({ project, maps, drawn }: ProjectSnapshot): void {
    this.drawnThere = drawn ?? null
    for (const { path, taken, history } of maps) {
      const id = project.maps.find((map) => map.path === path)?.id
      if ((taken || history) && id !== undefined) this.pasts.set(id, { taken, history })
    }
  }

  private takeOverPast(maps: ClosedMaps): void {
    for (const [mapId, { taken, history }] of this.pasts) {
      const hand = () => {
        const map = maps.find(mapId)
        if (!map || map instanceof Promise) return
        takeOver(map.mapData, receivedTaken(taken, map.mapData))
        if (history) tileHistoryOf(map.mapData).takeOver(unpackHistory(history))
      }
      const map = maps.find(mapId)
      // One that cannot be read says so where it is opened.
      if (map instanceof Promise) void map.then(hand, () => {})
      else hand()
    }
    this.pasts.clear()
  }

  /** See `ProjectSyncSession.recordStart`; known once the copy is here. */
  get recordStart(): number {
    return this.links[0]?.recordStart ?? 0
  }

  private bindSinks(link: CollabLink): void {
    // The order of `bindProjectSinks`.
    link.skinPictures.set(this.passing(this.skinPictureSink, link, (other, p) => other.sendSkinPicture(p)))
    link.spriteSetAdds.set(this.passing(this.spriteSetAddSink, link, (other, p) => other.sendSpriteSetAdd(p)))
    link.projectOps.set(this.telling(this.projectOpSink, link))
    link.mapCreates.set(this.passing(this.mapCreateSink, link, (other, p) => other.sendMapCreate(p)))
  }

  /** `sink`, and on to the others what it took. */
  private passing<T extends { by?: string }>(
    sink: FileSink<T> | null,
    from: CollabLink,
    send: (other: CollabLink, payload: T) => void,
  ): ((payload: T) => void) | null {
    if (!sink) return null
    return (payload) => {
      let taken: unknown = false
      const later: (() => void)[] = []
      const author = from.authorOf(payload)
      this.during(author, () => {
        taken = sink(payload, from.id, (run) => later.push(run))
      })
      const passed = { ...payload, ...(taken instanceof Object && taken), by: from.remoteId ?? undefined }
      if (taken !== false) this.eachOther(from, (other) => send(other, passed))
      this.during(author, () => {
        for (const run of later) run()
      })
    }
  }

  private telling(sink: LinkSink<ProjectOp> | null, from: CollabLink): ((op: ProjectOp) => void) | null {
    return sink && ((op) => this.during(from.authorOf(op), () => sink(op, from.id)))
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
    this.rememberPast(snapshot)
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
    // First who it is: that can take seconds, in which another friend adds a map or a sheet.
    await link.proof
    await this.entering.get(link)
    const loading = this.project?.()
    // One that cannot be read is left out of the copy; it must not keep the others from coming.
    if (loading) await Promise.allSettled(loading.data.maps.map(({ id }) => loading.loadMap(id)))
    await this.calm()
    const resource = this.over || !this.links.includes(link) ? null : this.project?.()
    if (!resource) return null
    // Nothing may wait from here to the capture, which begins with a copy of the
    // maps and their histories: they and the count of our edits speak of the
    // same moment.
    for (const { id } of resource.data.maps) this.engine?.releaseMap(id)
    this.enter(link)
    const gameId = gameIdOf(folderOf(resource))
    const projectNextSeq = this.projectRecord?.shared(link.id) ?? 0
    const opWatermark = { peerId: this.peerId, nextSeq: link.sentEdits, projectNextSeq }
    const game = await captureProjectSnapshot(resource, filesOf(resource))
    // After the files: a stroke from between the two is then in here, and nobody misses it.
    const drawn = this.pictures?.copy()
    return {
      ...game,
      ...(drawn ? { drawn } : {}),
      opWatermark,
      gameId,
      keepsWork: true,
      mends: true,
      seat: link.seat ?? 0,
    }
  }

  /** Half a stroke must not travel: it could still be taken back. Nor a sheet that was brought in just now, without its picture. */
  async calm(): Promise<void> {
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
    for (const [from, said] of this.said) {
      if (from !== link) for (const message of said.values()) link.peer.sendAwareness(message)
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

  copyOf(mapId: string): MapCopy | null {
    const map = this.maps?.find(mapId)
    if (!map || map instanceof Promise) return null
    this.engine?.releaseMap(mapId)
    return copyMap(map.mapData)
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

  mapOverruled(all: readonly Overruled[]): void {
    this.onMapOverruled?.(all)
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
    // Nobody hears of somebody who may not come in after all.
    const undecided = link.proof ?? this.entering.get(link)
    if (undecided) {
      void undecided.then(() => {
        if (this.links.includes(link)) this.awarenessCame(link, data)
      })
      return
    }
    const isOwnWord = data.peerId === ASSISTANT_PEER_ID || data.peerId === link.remoteId
    if (!isOwnWord || data.peerId === this.peerId) return
    if (data.type === 'leave') {
      this.unsay(link, data.peerId)
      return
    }
    this.gone.delete(data.peerId)
    this.remember(link, data)
    this.awareness.handleInbound(data)
    this.eachOther(link, (other) => other.peer.sendAwareness(data))
  }

  private remember(link: CollabLink | null, message: AwarenessMessage): void {
    const said = this.said.get(link) ?? new Map<string, AwarenessMessage>()
    this.said.set(link, said)
    if (message.type === 'leave') {
      for (const [key, { peerId }] of [...said]) if (peerId === message.peerId) said.delete(key)
    } else said.set(`${message.type} ${message.peerId}`, message)
    this.sayingAgain ??= setInterval(() => this.sayAgain(), SAY_AGAIN_MS)
  }

  /** What somebody other than `listener` says of `peerId`: every app has an assistant, and all go by one id. */
  private saidTo(listener: CollabLink | null, peerId: string): AwarenessMessage | undefined {
    const others = [...this.said].filter(([from]) => from !== listener)
    return others.map(([, said]) => said.get(`presence ${peerId}`)).find((message) => message !== undefined)
  }

  /** `link` does not speak for `peerId` any more. Everybody hears it to whom nobody else does. */
  private unsay(link: CollabLink, peerId: string): void {
    this.remember(link, { type: 'leave', peerId })
    this.awareness.handleInbound(this.saidTo(null, peerId) ?? { type: 'leave', peerId })
    this.eachOther(link, (other) => {
      if (!this.saidTo(other, peerId)) other.peer.sendAwareness({ type: 'leave', peerId })
    })
    this.gone.set(peerId, LEAVE_TIMES)
  }

  private sayAgain(): void {
    this.eachInGame((link) => {
      for (const [from, said] of this.said) {
        if (from === link) continue
        for (const message of said.values()) if (message.type === 'presence') link.peer.sendAwareness(message)
      }
      for (const peerId of this.gone.keys()) {
        if (!this.saidTo(link, peerId)) link.peer.sendAwareness({ type: 'leave', peerId })
      }
    })
    for (const [peerId, times] of [...this.gone]) {
      if (times > 1) this.gone.set(peerId, times - 1)
      else this.gone.delete(peerId)
    }
  }

  /** Who is on a line is known now. Nobody comes in as the host, or as an assistant. */
  known(link: CollabLink): void {
    if (this.isGuest) return
    if (link.remoteId === this.peerId || link.remoteId === ASSISTANT_PEER_ID) this.turnOut(link)
    else if (this.namesake(link)) link.proof = this.prove(link)
  }

  /** Another line under the same name. */
  private namesake(link: CollabLink): CollabLink | undefined {
    return this.links.find((other) => other !== link && !other.proof && other.remoteId === link.remoteId)
  }

  /**
   * Somebody who comes back was not missed yet, and the old line is a dead one;
   * but ids are no secret among the guests, so the old one goes only when
   * nothing comes from there any more.
   */
  private async prove(link: CollabLink): Promise<void> {
    for (let old = this.namesake(link); old; old = this.namesake(link)) {
      const isThere = await this.isStaying(old)
      // What they did last still goes in, but nobody waits at the door for a big file.
      if (old.isLeaving) await Promise.race([old.whenClosed, new Promise((r) => setTimeout(r, LAST_EDITS_MS))])
      if (!this.links.includes(link)) break
      if (!this.links.includes(old)) continue
      this.turnOut(isThere ? link : old)
      if (isThere) break
    }
    link.proof = null
  }

  private turnOut(link: CollabLink): void {
    link.close('ended')
    if (this.said.get(link)?.has(`presence ${ASSISTANT_PEER_ID}`)) this.unsay(link, ASSISTANT_PEER_ID)
    this.said.delete(link)
    this.drop(link)
  }

  drifted(link: CollabLink): void {
    this.events.emit('drifted', { peerName: this.nameOf(link.remoteId) })
  }

  inStep(): void {
    this.events.emit('in-step', undefined)
  }

  ended(link: CollabLink, by: EndedBy): void {
    if (this.entering.has(link)) return
    const peerName = this.nameOf(link.remoteId)
    this.leftName = peerName
    const others = this.links.filter((other) => other !== link)
    if (others.length === 0) {
      this.close('ended')
      this.events.emit('ended', { by })
      return
    }
    for (const id of new Set([...(this.said.get(link)?.values() ?? [])].map(({ peerId }) => peerId))) {
      this.unsay(link, id)
    }
    this.said.delete(link)
    this.drop(link)
    if (others.every((other) => this.entering.has(other))) {
      // Nobody is in the game right now. Who is on the way in begins it anew.
      this.disconnectEngine()
      this.engineComing = false
      this.eachLink((other) => other.routeTo(null, false))
      this.events.emit('ended', { by })
    } else this.events.emit('guest-left', { by, peerName })
  }

  /** Who is gone undoes nothing any more. */
  private settleEditsOf(link: CollabLink): void {
    for (const { id } of this.project?.()?.data.maps ?? []) {
      const map = this.maps?.find(id)
      if (map && !(map instanceof Promise)) tileHistoryOf(map.mapData).settle(link.edits)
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
    const by = this.links.find(({ id }) => id === from)?.remoteId ?? undefined
    this.eachInGame((link) => {
      if (link.id !== from) link.sendProjectOp((ctx) => build({ ...ctx, by }))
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
    this.eachLink((link) => this.settleEditsOf(link))
    this.awareness.leave()
    if (this.sayingAgain) clearInterval(this.sayingAgain)
    this.over = true
  }

  /** Tear down. Idempotent. The caller knows why, so no `ended` follows. */
  close(reason = 'closed'): void {
    this.stop()
    this.eachLink((link) => link.close(reason))
  }
}
