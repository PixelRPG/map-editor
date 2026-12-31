import {
  type AwarenessPeerInfo,
  type EndedBy,
  type GameProjectResource,
  generateRoomId,
  JoinError,
  type JoinProblem,
  joinProblemOf,
  LINE_BUSY_CODE,
  type PeerRole,
  type SessionKind,
  type SignallingTransport,
} from '@pixelrpg/engine'

import { scopedLogger } from './collab-log.ts'
import { CollabSession } from './collab-session.ts'
import type { DiscoveredService, LanDiscoveryEvent } from './lan-discovery-parse.ts'
import { applyDiscoveryEvent, type DiscoveredByRoom, findRoom, isPlayed } from './session-discovery-index.ts'
import { pullSnapshotToSandbox } from './session-open-flow.ts'
import { SharedCopies } from './shared-copies.ts'
import {
  blocksHosting,
  blocksJoin,
  hasLiveCollab,
  type LiveSessionState,
  preSessionState,
  type SessionState,
} from './session-state.ts'
import { TypedEmitter } from './typed-emitter.ts'

const log = scopedLogger('session-service')

export type { SessionState } from './session-state.ts'

/**
 * Pluggable backend the {@link SessionService} drives.
 *
 * Production wires {@link LanPublisher} / {@link LanBrowser} /
 * `startLanHostServer` / `connectLanJoinerTransport` /
 * `connectRelaySignalling` from the sibling modules; tests pass
 * in-memory fakes so the orchestrator's state machine is exercised
 * without spinning up Avahi, WebSockets, or WebRTC.
 */
export interface SessionBackend {
  /** How long a game nearby may take to answer before its code counts as not found. */
  readonly answerMs?: number
  /** Begin browsing LAN sessions; deliver each event to `onEvent`. */
  startBrowsing(onEvent: (event: LanDiscoveryEvent) => void): void
  /** Stop browsing. */
  stopBrowsing(): void
  /** Publish a session via Avahi + bind the local LAN signalling server. */
  startHosting(opts: HostingOptions): Promise<HostingHandle>
  /** Connect to a peer over LAN, whose room it has to be. Returns the joiner-side transport. */
  connectLan(host: string, port: number, roomId: string): Promise<SignallingTransport>
  /** Whether somebody answers there. Left out: always. */
  isAwake?(host: string, port: number): Promise<boolean>
  /** Throws a `JoinError` when this device cannot open a line to another one. Left out: it can. */
  checkSupport?(): void
  /** Connect to the cross-internet relay. */
  connectRelay(roomId: string, role: PeerRole): Promise<SignallingTransport>
}

export interface HostingOptions {
  roomId: string
  /** Whether the game is built or played there, `edit` when nothing is said. */
  kind?: SessionKind
  /** Asked every time the game is announced: it may have been renamed. */
  gameName: () => string
  hostDisplayName: string
  /**
   * Devices on the same network list the session without a code
   * (Preferences › Together, "Visible to devices nearby"). Defaults to
   * `true`. Off, it is announced without a name and only the code finds it.
   */
  publishLocally?: boolean
}

export interface HostingHandle {
  /** Port bound by the LAN signalling server. */
  port: number
  /** Fires for everybody who connects; the resulting transport is wired into a PeerSession. `from`: the address of their device. */
  onPeerConnected: (cb: (transport: SignallingTransport, from?: string) => void) => void
  /** Show the running session in the lists nearby, or hide it from them. */
  setVisible(visible: boolean): void
  /** The game has another name: announce it again, if it is announced under one. */
  renamed(): void
  close(): Promise<void>
}

/** So many friends can be in a game beside its host. */
export const MAX_GUESTS = 3

/** A few seconds are normal: the first answer on a network that was not asked before. */
const ANSWER_MS = 4_000

/** `transport`, and whether the other one has hung up on it. */
function listenedTo(transport: SignallingTransport): { line: SignallingTransport; hasLeft: () => boolean } {
  let left = false
  const line: SignallingTransport = {
    send: (message) => transport.send(message),
    close: (code) => transport.close(code),
    onMessage: (handler) =>
      transport.onMessage((message) => {
        left ||= message.type === 'bye'
        handler(message)
      }),
    onClose: (handler) =>
      transport.onClose?.((code) => {
        left = true
        handler(code)
      }),
  }
  return { line, hasLeft: () => left }
}

/** How a session ended, for the sentence that says so. */
export interface SessionEnd {
  /** Our own part in it. */
  role: PeerRole
  /** We ended it, the other person did, the connection broke, or the guest did not keep up and was let go. */
  by: 'me' | EndedBy
  /** The other person, when anybody had joined. */
  peerName: string | null
  /** Host only: the room is still open, the next guest comes in with the same code. */
  goesOn?: true
  /** Guest only: the host may not have the last things we did, or the two games differed. */
  undelivered?: true
}

/** Raised inside a join that was called off; nobody has to hear about it. */
class JoinCalledOff extends Error {}

export interface SessionEvents {
  'state-changed': SessionState
  'service-discovered': DiscoveredService
  'service-gone': string
  /** A game nearby came, changed or went, also one that only its code finds. */
  'nearby-changed': undefined
  /**
   * Guest only: the host's game is on disk and has to be opened. Answer with
   * {@link SessionService.copyOpened} once it is, or leave when it does not open.
   */
  'sandbox-project-ready': { roomId: string; sandboxProjectPath: string }
  /** A session that had begun is over; the state is already back, for a host whose guest left to `hosting`. */
  'session-ended': SessionEnd
  /** Guest only: the host has everything that was made here. */
  'in-step': undefined
  /** The two games are no longer the same, and nothing here can repair it. */
  'games-differ': { role: PeerRole; peerName: string | null }
  /** Host only: one of several guests is gone, and the others build on. */
  'guest-left': SessionEnd
  /** Host only: somebody wanted to join, and it did not work. A join of our own rejects with a {@link JoinError}. */
  'guest-failed': { problem: JoinProblem }
}

/**
 * Finds, opens and ends shared sessions; one at a time.
 *
 *  - **Browse**: list the sessions on this network in the welcome view.
 *  - **Host**: announce a room and let up to {@link MAX_GUESTS} people in. Needs an open project,
 *    not an open map.
 *  - **Join**: from the list or with a code. The host's game is copied to disk
 *    and opened from there.
 *
 * {@link leaveSession} ends whatever is going on, for host and guest alike, and
 * the state is back before it returns: what the button says is true at once.
 */
export class SessionService {
  private readonly events = new TypedEmitter<SessionEvents>()
  private state: SessionState = { kind: 'idle' }
  private hostingHandle: HostingHandle | null = null
  /** Joins whose handshake is not over. One that is no longer in here was called off. */
  private readonly opening = new Set<CollabSession>()
  /** The session with our guests, from the first handshake on. */
  private table: CollabSession | null = null
  /** Counts the joins, so one that was called off notices after every wait. */
  private joinAttempt = 0
  /** The list of games nearby is on screen. */
  private wantsBrowsing = false
  private browserOpen = false
  /** Without the Avahi daemon nobody nearby can answer, so nobody waits for one. */
  private canLook = true
  /** Joins that wait for a game nearby to answer to its code. */
  private readonly lookingFor = new Set<() => void>()
  /** Updated as `service-discovered` / `service-gone` events flow. */
  private readonly discoveredByRoom: DiscoveredByRoom = new Map()
  /** The names somebody was told of with `service-discovered`. */
  private readonly listed = new Set<string>()

  constructor(
    /** The open project; what a guest gets a copy of. */
    private readonly openProject: () => GameProjectResource | null,
    private readonly backend: SessionBackend,
    /** Stable id for this peer — stamped onto every emitted Operation. */
    private readonly peerId: string,
    /**
     * Override the joiner-side snapshot timeout. Production
     * default is 10 s (CollabSession's own default). Tests pass
     * a small value to avoid blocking the test runner when the
     * mock peer never responds.
     */
    private readonly snapshotTimeoutMs?: number,
    /**
     * Override the WebRTC negotiation deadline that gates
     * {@link CollabSession.start}. Production default is 15 s
     * (CollabSession's `PEER_CONNECT_TIMEOUT_MS`). Tests pass a
     * small value so a `MockTransport` that never carries SDP
     * fails fast rather than blocking the test runner. Forwarded
     * verbatim to every CollabSession this service constructs.
     */
    private readonly peerConnectTimeoutMs?: number,
    /**
     * Inject the RTCPeerConnection factory used by every
     * CollabSession this service constructs — forwarded as-is to
     * {@link CollabSession}. Production omits this so the shared
     * `globalThis.RTCPeerConnection` (wired by `main.ts`'s
     * `@gjsify/webrtc/register` import) is used. Tests pass a
     * paired `rtcFactoryFor(new FakeRTCPeerConnection())` so the
     * full join flow can be exercised without GStreamer.
     */
    private readonly rtcFactory?: ConstructorParameters<typeof CollabSession>[0]['rtcFactory'],
    /**
     * How this user shows up on everyone else's roster — the name and
     * colour from Preferences › Together. Omitted in tests and in any
     * build without settings, which leaves {@link CollabSession} on its
     * peerId-derived default.
     */
    private readonly localInfo?: () => AwarenessPeerInfo,
    /** How many edits may wait in a session; tests pass a small number. */
    private readonly maxWaitingEdits?: number,
    /** Where the copies go; tests pass a folder of their own. */
    private readonly copies = new SharedCopies(),
    private readonly maxGuests = MAX_GUESTS,
  ) {}

  // ────────────────────────────────────────────────────────────
  // Discovery
  // ────────────────────────────────────────────────────────────

  /** Also while a game is shared: its host may want to join another one. */
  startBrowsing(): void {
    if (this.wantsBrowsing || !this.openBrowser()) return
    this.wantsBrowsing = true
    if (this.state.kind === 'idle') this.setState({ kind: 'browsing' })
  }

  stopBrowsing(): void {
    this.wantsBrowsing = false
    if (this.lookingFor.size === 0) this.closeBrowser()
    if (this.state.kind === 'browsing') this.setState({ kind: 'idle' })
  }

  private openBrowser(): boolean {
    if (this.browserOpen) return true
    try {
      this.backend.startBrowsing((event) => this.discovered(event))
    } catch (err) {
      // The list stays empty; sharing and the rest of the app go on, and a
      // later try is not blocked.
      log.warn('LAN discovery unavailable — continuing without it', err)
      return false
    }
    this.browserOpen = true
    return true
  }

  private closeBrowser(): void {
    this.backend.stopBrowsing()
    this.browserOpen = false
    this.canLook = true
    // Nobody tells us any more when one of them ends.
    for (const name of [...this.listed]) this.drop(name)
    this.discoveredByRoom.clear()
  }

  private discovered(event: LanDiscoveryEvent): void {
    if (event.kind === 'looking') {
      this.canLook = event.possible
      for (const look of [...this.lookingFor]) look()
      return
    }
    const outcome = applyDiscoveryEvent(this.discoveredByRoom, event)
    if (outcome.kind === 'gone') this.drop(outcome.serviceName)
    else {
      if (outcome.kind === 'discovered' && !this.isOwn(outcome.service)) {
        this.listed.add(outcome.service.name)
        this.emit('service-discovered', outcome.service)
      }
      for (const look of [...this.lookingFor]) look()
    }
    this.emit('nearby-changed', undefined)
  }

  /** The game nearby that answers to this code, as far as is known without asking. */
  findByCode(code: string): DiscoveredService | null {
    return findRoom(this.discoveredByRoom, code)
  }

  /** Whether the app behind a game nearby answers right now; nobody there notices. */
  async isAwake({ address, port }: DiscoveredService): Promise<boolean> {
    return (await this.backend.isAwake?.(address, port)) ?? true
  }

  /** A game that is over: out of the list, and its code leads nowhere. */
  private drop(serviceName: string): void {
    applyDiscoveryEvent(this.discoveredByRoom, { kind: 'gone', serviceName })
    this.listed.delete(serviceName)
    this.emit('service-gone', serviceName)
  }

  private isOwn({ txt }: DiscoveredService): boolean {
    return 'roomId' in this.state && this.state.roomId === txt.room
  }

  /** The game behind a code. It may not have answered yet, or nobody has asked so far. */
  private async findNearby(roomId: string): Promise<DiscoveredService | null> {
    const found = findRoom(this.discoveredByRoom, roomId)
    if (found || !this.openBrowser() || !this.canLook) return found
    const answer = await new Promise<DiscoveredService | null>((resolve) => {
      const done = (service: DiscoveredService | null) => {
        clearTimeout(timeout)
        this.lookingFor.delete(look)
        resolve(service)
      }
      const look = () => {
        const service = findRoom(this.discoveredByRoom, roomId)
        if (service || !this.canLook) done(service)
      }
      const timeout = setTimeout(() => done(null), this.backend.answerMs ?? ANSWER_MS)
      this.lookingFor.add(look)
    })
    if (!this.wantsBrowsing && this.lookingFor.size === 0) this.closeBrowser()
    return answer
  }

  // ────────────────────────────────────────────────────────────
  // Host
  // ────────────────────────────────────────────────────────────

  /**
   * Publish the room `code`, or a fresh one, via Avahi and start the LAN
   * signalling server. Resolves once the server is bound; the joiner
   * may arrive at any later point — handled by the
   * `onPeerConnected` callback.
   *
   * `gameName` populates the mDNS TXT records the
   * joiner-side Welcome view filters on.
   */
  async startHosting(opts: {
    gameName: () => string
    hostDisplayName: string
    publishLocally?: boolean
    code?: string
  }): Promise<string> {
    if (blocksHosting(this.state.kind)) {
      throw new Error(`SessionService: cannot start hosting from state "${this.state.kind}"`)
    }
    this.backend.checkSupport?.()
    const roomId = opts.code ?? generateRoomId()
    const handle = await this.backend.startHosting({
      roomId,
      gameName: opts.gameName,
      hostDisplayName: opts.hostDisplayName,
      publishLocally: opts.publishLocally,
    })
    this.hostingHandle = handle
    handle.onPeerConnected((transport) => {
      void this.knocked(handle, roomId, transport)
    })
    this.setState({ kind: 'hosting', roomId, port: handle.port })
    return roomId
  }

  /** Show the game that is shared right now in the lists nearby, or only to those with the code. */
  setVisibleNearby(visible: boolean): void {
    try {
      this.hostingHandle?.setVisible(visible)
    } catch (err) {
      log.warn('the announcement did not change', err)
    }
  }

  /** The open game has another name now. */
  gameRenamed(): void {
    try {
      this.hostingHandle?.renamed()
    } catch (err) {
      log.warn('the announcement did not change', err)
    }
  }

  // ────────────────────────────────────────────────────────────
  // Join
  // ────────────────────────────────────────────────────────────

  /** The port of the share this guest came into last; `null` over the relay. */
  joinedPort: number | null = null

  private knock({ address, port }: DiscoveredService, roomId: string): Promise<SignallingTransport> {
    this.joinedPort = port
    return this.backend.connectLan(address, port, roomId)
  }

  async joinLan(service: DiscoveredService): Promise<void> {
    const roomId = service.txt.room ?? service.name
    try {
      await this.join(roomId, () => this.knock(service, roomId))
    } catch (err) {
      if (err instanceof JoinError && err.problem === 'not-found') this.drop(service.name)
      throw err
    }
  }

  async joinByRoomId(code: string): Promise<void> {
    // Rooms are named in small letters only; a phone starts a field with a capital by itself.
    const roomId = code.toLowerCase()
    await this.join(roomId, async () => {
      const service = await this.findNearby(roomId)
      // Before anybody is asked whether we may play along, whose app would only be puzzled.
      if (service && isPlayed(service)) throw new JoinError('other-kind')
      // The relay is for friends in other networks; no public one is running yet.
      if (service) return this.knock(service, roomId)
      this.joinedPort = null
      return this.backend.connectRelay(roomId, 'joiner')
    })
  }

  private async join(roomId: string, connect: () => Promise<SignallingTransport>): Promise<void> {
    if (blocksJoin(this.state.kind)) {
      throw new JoinError('busy')
    }
    this.backend.checkSupport?.()
    // One session at a time: our own room would go on being announced.
    if (this.state.kind === 'hosting') await this.leaveSession()
    const attempt = ++this.joinAttempt
    this.setState({ kind: 'connecting' })
    try {
      const transport = await connect().catch((err: unknown) => {
        throw err instanceof JoinError ? err : new JoinError('not-found', err)
      })
      if (attempt !== this.joinAttempt) {
        transport.close()
        throw new JoinCalledOff()
      }
      await this.openJoinerSession(roomId, transport)
    } catch (err) {
      if (err instanceof JoinCalledOff) return
      if (attempt !== this.joinAttempt) return
      log.warn('could not join', err instanceof JoinError ? err.cause : err)
      this.resetToPreSession()
      throw err instanceof JoinError ? err : new JoinError('failed', err)
    }
  }

  /** The copy at `sandboxProjectPath` is open: from here on both edit the same game. `false` when it ended meanwhile. */
  copyOpened(sandboxProjectPath: string): boolean {
    const { state } = this
    if (state.kind !== 'opening-copy' || state.sandboxProjectPath !== sandboxProjectPath) return false
    this.setState({ kind: 'connected', role: state.role, roomId: state.roomId, collab: state.collab })
    return true
  }

  // ────────────────────────────────────────────────────────────
  // Leave
  // ────────────────────────────────────────────────────────────

  /**
   * End whatever is going on: a session, a room nobody has joined, a handshake.
   * The state is back and nothing is let in any more when this returns its
   * promise; that resolves when the room is closed too.
   */
  async leaveSession(): Promise<void> {
    this.joinAttempt++
    for (const collab of [...this.opening]) {
      this.opening.delete(collab)
      collab.close('ended')
    }
    const { state, hostingHandle, table } = this
    this.hostingHandle = null
    this.table = null
    if (hasLiveCollab(state)) {
      const end = endOf(state, 'me')
      state.collab.end()
      this.finish(end)
    } else if (state.kind === 'hosting') {
      table?.close('ended')
      this.finish({ role: 'host', by: 'me', peerName: null })
    } else if (state.kind === 'connecting') {
      this.resetToPreSession()
    }
    await hostingHandle?.close().catch((err: unknown) => log.warn('the room did not close', err))
  }

  /** {@link leaveSession} for an app that is about to close: resolves when the other side was told. */
  async goodbye(): Promise<void> {
    const { state } = this
    const left = this.leaveSession()
    if (hasLiveCollab(state)) await state.collab.whenClosed
    await left
  }

  private finish(end: SessionEnd): void {
    this.resetToPreSession()
    this.emit('session-ended', end)
  }

  // ────────────────────────────────────────────────────────────
  // Events
  // ────────────────────────────────────────────────────────────

  on<K extends keyof SessionEvents>(event: K, listener: (payload: SessionEvents[K]) => void): () => void {
    return this.events.on(event, listener)
  }

  getState(): SessionState {
    return this.state
  }

  // ────────────────────────────────────────────────────────────
  // Internals
  // ────────────────────────────────────────────────────────────

  /**
   * Somebody is at the door of the room. At a full table that can be a friend
   * who comes back while their old line only seems to be there, so one more is
   * let in while somebody is silent. Who it is shows only later: when the
   * silent one wakes up again, there is one too many.
   */
  private async knocked(handle: HostingHandle, roomId: string, transport: SignallingTransport): Promise<void> {
    const isOpen = () => this.hostingHandle === handle && this.openProject() !== null
    const size = () => this.table?.size ?? 0
    if (isOpen() && size() >= this.maxGuests) {
      const isSomebodySilent = size() === this.maxGuests && (await this.table?.hasSilentLine())
      if (isOpen() && !(size() < this.maxGuests || (isSomebodySilent && size() === this.maxGuests))) {
        transport.close(LINE_BUSY_CODE)
        return
      }
    }
    if (!isOpen()) {
      transport.close()
      return
    }
    // The room stays open: the next one may have more luck.
    const { line, hasLeft } = listenedTo(transport)
    this.letIn(roomId, line).catch((err) => {
      log.warn('host-side openSession failed', err)
      // Whoever gave up knows it. A host whose laptop was closed finds their knocks hours later.
      const problem = err instanceof JoinError ? err.problem : 'failed'
      if (!hasLeft() || problem === 'other-version') this.emit('guest-failed', { problem })
    })
  }

  private async letIn(roomId: string, transport: SignallingTransport): Promise<void> {
    const collab = this.table ?? this.createCollab({ project: this.openProject, role: 'host', roomId })
    if (!this.table) this.watch(collab)
    this.table = collab
    try {
      await collab.letIn(transport, () => {
        if (this.table === collab && this.state.kind === 'hosting') {
          this.setState({ kind: 'connected', role: 'host', roomId, collab })
        }
      })
    } catch (err) {
      if (this.table !== collab) return
      // The others may have left while this one tried.
      if (collab.size === 0) this.clearTable(collab)
      throw err
    }
  }

  /** Nobody is here any more; the room stays open. */
  private clearTable(collab: CollabSession): void {
    const { state, hostingHandle } = this
    this.table = null
    collab.close('ended')
    if (hasLiveCollab(state) && state.collab === collab && hostingHandle) {
      this.setState({ kind: 'hosting', roomId: state.roomId, port: hostingHandle.port })
    }
  }

  /** Connect, copy the host's game to disk and ask the window to open it. */
  private async openJoinerSession(roomId: string, transport: SignallingTransport): Promise<void> {
    const collab = this.createCollab({ role: 'joiner', roomId, transport })
    this.opening.add(collab)
    try {
      const sandboxProjectPath = await pullSnapshotToSandbox(collab, roomId, {
        log,
        snapshotTimeoutMs: this.snapshotTimeoutMs,
        writeSandbox: (snapshot, room) => this.copies.place(snapshot, room),
      })
      if (!this.opening.delete(collab)) throw new JoinCalledOff()
      this.watch(collab)
      this.setState({ kind: 'opening-copy', role: 'joiner', roomId, collab, sandboxProjectPath })
      this.emit('sandbox-project-ready', { roomId, sandboxProjectPath })
    } catch (err) {
      if (err instanceof JoinCalledOff || !this.opening.delete(collab)) throw new JoinCalledOff()
      const problem = err instanceof JoinError ? err.problem : joinProblemOf(collab.peer.failure)
      collab.close('join-failed')
      throw new JoinError(problem, err)
    }
  }

  private createCollab(opts: {
    project?: () => GameProjectResource | null
    role: PeerRole
    roomId: string
    transport?: SignallingTransport
  }): CollabSession {
    return new CollabSession({
      project: opts.project,
      role: opts.role,
      signalling: opts.transport,
      peerId: this.peerId,
      roomId: opts.roomId,
      // Read at session creation, not at construction: the user can
      // change their name or colour in Preferences between launching the
      // app and sharing anything (REDESIGN.md § 4.8).
      localInfo: this.localInfo?.(),
      peerConnectTimeoutMs: this.peerConnectTimeoutMs,
      rtcFactory: this.rtcFactory,
      maxWaitingEdits: this.maxWaitingEdits,
    })
  }

  /** Follow a session until the other side ends it. The host's room stays open: ending it is the host's own button. */
  private watch(collab: CollabSession): void {
    collab.on('drifted', ({ peerName }) =>
      this.emit('games-differ', { role: collab.isGuest ? 'joiner' : 'host', peerName }),
    )
    collab.on('in-step', () => {
      const { state } = this
      if (state.kind === 'connected' && state.collab === collab) this.emit('in-step', undefined)
    })
    collab.on('ended', ({ by }) => {
      const { state, hostingHandle } = this
      if (!hasLiveCollab(state) || state.collab !== collab) {
        // Gone again before the handshake was over.
        if (this.table === collab) this.table = null
        return
      }
      const end = endOf(state, by)
      if (!hostingHandle) {
        this.finish(end)
        return
      }
      if (collab.isOver) this.clearTable(collab)
      // Somebody is on the way in. Until they are, nobody is here.
      else this.setState({ kind: 'hosting', roomId: state.roomId, port: hostingHandle.port })
      this.emit('session-ended', { ...end, goesOn: true })
    })
    collab.on('guest-left', ({ by, peerName }) => this.emit('guest-left', { role: 'host', by, peerName, goesOn: true }))
  }

  /**
   * Reset to the pre-session state after a session ends or fails: back to
   * `browsing` if the welcome view was browsing when we started, else
   * `idle`. Recurs across every host/join teardown + error path.
   */
  private resetToPreSession(): void {
    this.setState(preSessionState(this.wantsBrowsing))
  }

  private setState(state: SessionState): void {
    this.state = state
    this.emit('state-changed', state)
  }

  private emit<K extends keyof SessionEvents>(event: K, payload: SessionEvents[K]): void {
    this.events.emit(event, payload)
  }
}

function endOf({ role, collab }: LiveSessionState, by: SessionEnd['by']): SessionEnd {
  const undelivered = role === 'joiner' && collab.mayLackEdits(by)
  return { role, by, peerName: collab.endName, ...(undelivered ? { undelivered } : {}) }
}

/**
 * Generate a stable per-user peer id. Used by the SessionService at
 * construction; the maker may eventually persist it via GSettings
 * for "this user's id stays the same across launches" UX.
 */
export function generatePeerId(): string {
  // Browser-style randomness with a `peer-` prefix to make logs
  // self-documenting. Length matches the relay's roomId budget so
  // both fit comfortably in log lines.
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let id = 'peer-'
  for (let i = 0; i < 12; i++) id += alphabet[Math.floor(Math.random() * alphabet.length)]
  return id
}
