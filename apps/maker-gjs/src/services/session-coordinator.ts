import type Gdk from '@girs/gdk-4.0'
import type Gtk from '@girs/gtk-4.0'
import { ASSISTANT_PEER_ID, type Engine, type GameProjectResource, JoinError, type JoinProblem } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import type { CollaboratorEntry } from '@pixelrpg/gjs'
import type { WaitingPlayer } from '@pixelrpg/home-line'
import type { CollabIdentityService } from './collab-identity.service.ts'
import type { CollabSession } from './collab-session.ts'
import { wayHome } from './home-door.ts'
import { JoinController, type JoinSurface } from './join-controller.ts'
import type { DiscoveredService } from './lan-discovery-parse.ts'
import { connectionIndicator, type ConnectionIndicator } from './connection-indicator.ts'
import { LanSessionBackend } from './lan-session-backend.ts'
import {
  generatePeerId,
  type SessionBackend,
  type SessionEnd,
  SessionService,
  type SessionState,
} from './session-service.ts'
import type { RunSearch, RunTarget } from './run-guest.ts'
import { isPlayed } from './session-discovery-index.ts'
import { recordEarlierCopies } from './recent-projects.ts'
import {
  backSentence,
  builtTogetherSentence,
  cannotConnectSentence,
  doNotMatchAtDoorSentence,
  doNotMatchSentence,
  endSentence,
  joinedSentence,
  leftSentence,
  notSharedNow,
  ownVersionName,
  sharedAgainSentence,
} from './session-sentences.ts'
import { blocksJoin, hasLiveCollab } from './session-state.ts'
import { SharedCopies } from './shared-copies.ts'
import { SharingCodes } from './sharing-codes.ts'
import { TogetherController } from './together-controller.ts'
import type { WayBack } from './way-back.ts'
import { type WayBackAnswer, WayBackController } from './way-back-controller.ts'

/** What pair-editing needs from the window that hosts it. */
export interface SessionCoordinatorContext {
  /** The engine that shows a map right now, or `null`. */
  getEngine(): Engine | null
  /** One is being started; edits of a peer wait for it. */
  isEngineComing(): boolean
  /** The open project, which a guest gets a copy of. */
  getProject(): GameProjectResource | null
  /** Returns how to take the toast down again. */
  showToast(message: string): () => void
  /** A sentence that has to be read: it wraps, and `stays` until it is closed. */
  showNotice(message: string, button?: { label: string; press: () => void }): void
  /** The same for the game that is open: it goes with it. */
  showGameNotice(message: string, button: { label: string; press: () => void }): void
  /** The loaded project's display name, or `null` when none is open. */
  getProjectName(): string | null
  /** Its project file, or `null` when none is open. */
  getProjectPath(): string | null
  /** Modal parent + clipboard owner for the Together dialog. */
  getParentWindow(): Gtk.Widget
  getDisplay(): Gdk.Display | null
  /** A LAN host appeared / vanished — the welcome view lists them. */
  addDiscoveredService(service: DiscoveredService): void
  removeDiscoveredService(name: string): void
  /** Run `join` when the open game may go; it is replaced once the copy is here. `'stayed'` when it may not. */
  leaveGame(join: () => Promise<boolean>): Promise<boolean | 'stayed'>
  /** Write what is unsaved now. Answers whether all of it is on disk. */
  saveOpenGame(): boolean
  /** Write the edits that wait for it, without a word and without ending what somebody types. Answers as {@link saveOpenGame}. */
  storeEdits(): boolean
  /** Play along in somebody's run, in the place of the open game. Answers whether it goes there. */
  playAlong(target: RunTarget): Promise<boolean>
  /** Open the copy of the host's game. Answers whether it did. */
  openSharedCopy(projectPath: string): Promise<boolean>
  /** The map the person is on, or `null`. */
  getMapInView(): string | null
  /** Go to a map. Answers whether the open game has it. */
  showMap(mapId: string): boolean
  /** Project-op channel: the store broadcasts + applies inbound peer ops. */
  setStoreCollabSession(collab: CollabSession | null): void
  /** Show (or hide, on `none`) the connection chip — REDESIGN.md § 4.7. `who`: the one of several it is about. */
  setConnectionIndicator(indicator: ConnectionIndicator, who: string | null): void
  /** A guest is out of their friend's game and may go back in; `null` when not, or when they want it so. */
  showWayBack(back: WayBack | null): void
  /** Ask whether a game that was built together goes on with the friend or without. */
  askWayBack(back: WayBack, isShared: boolean): Promise<WayBackAnswer>
  /** Live roster for the collaborators bar + camera follow. */
  setPresenceSession(collab: CollabSession | null): void
  /** The live roster, AI first, exactly as the roster chip shows it. */
  getParticipants(): CollaboratorEntry[]
  /** peerId → the map that peer is on, already resolved to its name. */
  getPeerLocations(): ReadonlyMap<string, string>
  /** The peer the camera follows, or `null`. */
  getFollowedPeerId(): string | null
  /** Toggle camera-follow, exactly as activating the roster chip's row does. */
  toggleFollow(peerId: string): boolean
  /** Who waits for the next run on a device of their own. */
  getWaiting(): readonly WaitingPlayer[]
  /** They are not waited for any more. */
  letGo(seat: number): void
  /** How many can play the open game together. */
  getPlayers(): number
  /** Whether the AI collaborator is paused right now. */
  isAssistantPaused(): boolean
  /** Pause or resume the AI collaborator. */
  setAssistantPaused(paused: boolean): void
  /** Ask what to call this person, the first time only. `false`: they went back. */
  askName(): Promise<boolean>
  /** The game is open to friends now. */
  gameShared(): void
  /** The user's chosen name / colour and the two Together switches. */
  getIdentity(): CollabIdentityService
}

/**
 * Owns pair-editing: the {@link SessionService} lifetime, its event
 * subscriptions, the Together dialog, and the wiring that points the engine's
 * assistant-awareness relay + the project store + the presence roster at
 * whatever session is live.
 */
export class SessionCoordinator {
  private _svc: SessionService | null = null
  /** Closes the subscriptions to the session shown right now. */
  private _collabUnsub: (() => void) | null = null
  /** Drained atomically on `stop()` — every subscription opened by `start()`. */
  private _unsubscribes: Array<() => void> = []
  /** The copy of a host's game that is being opened. */
  private _opening: Promise<void> | null = null
  private _copyPath: string | null = null
  /** Where somebody was who is on the way back into the game, and with whom. */
  private _goesBackTo: { mapId: string; who: string | null } | null = null
  private readonly _together: TogetherController
  private readonly _joining: JoinController
  private readonly _wayBack: WayBackController
  /** The games nearby that are known right now, by name. */
  private readonly _nearby = new Map<string, DiscoveredService>()
  /** Who wants to know them: the start page's list, the join dialog, somebody who wants to get back in. */
  private _listShown = false
  private _joinOpen = false
  private _backWanted = false
  /** Those who look for a run they got lost from. */
  private readonly _runSearches = new Set<object>()
  /** They go out only to come in again, so nobody says that they left. */
  private _isBackAtOnce = false
  /** Who builds in our game, as it was written down last. */
  private _friends = ''
  private readonly _toasts: JoinSurface = {
    progress: (message) => (this._together.isOpen ? () => {} : this.ctx.showToast(message)),
    problem: (sentence) => this.ctx.showNotice(sentence),
  }
  /**
   * The local peer id. Generated once here (the service takes it at
   * construction) and read back by Together, which has to add the local
   * user to the roster itself: awareness carries everyone BUT us.
   */
  private readonly _peerId = generatePeerId()

  constructor(
    private readonly ctx: SessionCoordinatorContext,
    private readonly backend: SessionBackend = new LanSessionBackend(),
    private readonly copies = new SharedCopies(),
    private readonly codes = new SharingCodes(),
  ) {
    this._together = new TogetherController({
      getSessionService: () => this._svc,
      getProjectName: () => this.ctx.getProjectName(),
      showToast: (message) => this.ctx.showToast(message),
      showNotice: (message) => this.ctx.showNotice(message),
      getParentWindow: () => this.ctx.getParentWindow(),
      getDisplay: () => this.ctx.getDisplay(),
      startSharing: () => this.startHosting(),
      stopSharing: () => this._stopSharing(),
      askName: () => this.ctx.askName(),
      gameShared: () => this.ctx.gameShared(),
      getSelfPeerId: () => this._peerId,
      getSelfColour: () => this.connectedCollab()?.awareness.localColour ?? this.ctx.getIdentity().colour,
      getParticipants: () => this.ctx.getParticipants(),
      getPeerLocations: () => this.ctx.getPeerLocations(),
      getFollowedPeerId: () => this.ctx.getFollowedPeerId(),
      toggleFollow: (peerId) => this.ctx.toggleFollow(peerId),
      getWaiting: () => this.ctx.getWaiting(),
      letGo: (seat) => this.ctx.letGo(seat),
      getPlayers: () => this.ctx.getPlayers(),
      isAssistantPaused: () => this.ctx.isAssistantPaused(),
      setAssistantPaused: (paused) => this.ctx.setAssistantPaused(paused),
      getIdentity: () => this.ctx.getIdentity(),
      registerSessionUnsub: (unsub) => this._unsubscribes.push(unsub),
      getWayBack: () => this._wayBack.current,
      goBack: () => this.goBack(),
      getAnew: () => this.getAnew(),
    })
    this._wayBack = new WayBackController(
      {
        getProjectPath: () => this.ctx.getProjectPath(),
        isOnTheirOwn: () => ['idle', 'browsing'].includes(this._svc?.getState().kind ?? ''),
        getNearby: () => [...this._nearby.values()].filter((service) => !isPlayed(service)),
        findByCode: (code) => this._built(code),
        isAwake: async (game) => (await this._svc?.isAwake(game)) ?? false,
        setLooking: (looking) => {
          this._backWanted = looking
          this._refreshBrowsing()
        },
        changed: () => {
          const back = this._wayBack.current
          this.ctx.showWayBack(back?.alone ? null : back)
          this._together.refresh()
        },
        sayShared: (back, join) =>
          this.ctx.showNotice(sharedAgainSentence(back), { label: _('Join again'), press: join }),
        ask: (back, isShared) => this.ctx.askWayBack(back, isShared),
        join: (back, service, alone) => this._joinAgain(back, service, alone),
      },
      this.copies,
    )
    this._joining = new JoinController({
      getParentWindow: () => this.ctx.getParentWindow(),
      hasOpenGame: () => this.ctx.getProject() !== null,
      getNearby: () => this._nearby.values(),
      setLooking: (looking) => {
        this._joinOpen = looking
        this._refreshBrowsing()
      },
      joinCode: (roomId, on) => this.joinByRoomId(roomId, on),
      joinGame: (service, on) => this.joinLan(service, on),
      callOff: () => {
        if (this._svc?.getState().kind === 'connecting') void this._svc.leaveSession()
      },
    })
  }

  /**
   * Construct the service (once) and (re)open its subscriptions. The
   * engine provider is lazy: welcome-view discovery works without a
   * project, and joining rejects until an engine is available.
   */
  start(): void {
    // The colour default is a hash of the peer id, so the identity
    // service cannot answer `colour` until it knows ours. Here and not
    // in the constructor: this coordinator is a field initializer of the
    // window, which runs before the window's own constructor body has
    // assigned the identity service.
    this.ctx.getIdentity().setPeerId(this._peerId)
    if (!this._svc) {
      this._svc = new SessionService(
        () => this.ctx.getProject(),
        this.backend,
        this._peerId,
        // snapshotTimeoutMs, peerConnectTimeoutMs, rtcFactory — all
        // production defaults; only tests override them.
        undefined,
        undefined,
        undefined,
        () => {
          const identity = this.ctx.getIdentity()
          return { displayName: identity.displayName, color: identity.colour }
        },
      )
      // From Together and from Preferences alike. Once: the service lives as long as this does.
      const identity = this.ctx.getIdentity()
      identity.connect('notify::visible-nearby', () => {
        this._svc?.setVisibleNearby(identity.visibleNearby)
        const path = this.ctx.getProjectPath()
        if (path && identity.visibleNearby && this._isSharing()) this.codes.shown(path)
        this._together.refresh()
      })
    }
    const svc = this._svc
    // SessionService is not a GObject, so its unsubscribe closures go in
    // this list rather than the window's `SignalScope`.
    this._unsubscribes = [
      svc.on('service-discovered', (service) => {
        this._nearby.set(service.name, service)
        this.ctx.addDiscoveredService(service)
        this._joining.added(service)
      }),
      svc.on('service-gone', (name) => {
        this._nearby.delete(name)
        this.ctx.removeDiscoveredService(name)
        this._joining.removed(name)
      }),
      svc.on('guest-failed', ({ problem }) => {
        const failed = _('Somebody could not get into your game. Try it once more.')
        this.ctx.showNotice(problem === 'other-version' ? doNotMatchAtDoorSentence() : failed)
      }),
      svc.on('sandbox-project-ready', (event) => {
        this._opening = this._openCopy(event.sandboxProjectPath)
      }),
      svc.on('state-changed', (state) => this._wireSession(state)),
      svc.on('session-ended', (end) => {
        this._rememberCopy(end)
        const path = this.ctx.getProjectPath()
        if (path && end.role === 'host' && end.by === 'peer') this._writeFriends(path, [])
        this._wayBack.ended(end.by)
        this._wayBack.refresh()
        // On a phone the open dialog would cover the sentence. A host who stops may want to share again.
        this._together.sessionEnded(end.by !== 'me' || end.role === 'joiner')
        if (!this._isBackAtOnce) this.ctx.showNotice(endSentence(end), this._joinAgainButton(end))
      }),
      svc.on('guest-left', (end) => {
        const message = leftSentence(end)
        if (end.by === 'peer') this.ctx.showToast(message)
        else this.ctx.showNotice(message)
      }),
      svc.on('nearby-changed', () => this._wayBack.look()),
      svc.on('in-step', () => {
        // An app that is killed cannot do it any more, and its copy would count as built on alone.
        if (this._copyPath && this.ctx.storeEdits()) void this.copies.sameAsHostNow(this._copyPath)
      }),
      svc.on('games-differ', (what) => this._together.sayGamesDiffer(what)),
    ]
  }

  /** A host whose guest got lost still shares, so the guest gets in again with the same code. */
  private _joinAgainButton({ role, by }: SessionEnd): { label: string; press: () => void } | undefined {
    if (role === 'host' || (by !== 'lost' && by !== 'slow') || !this._wayBack.current) return undefined
    return { label: _('Join again'), press: () => void this._wayBack.goBack() }
  }

  /** The local peer id — the awareness roster carries everyone but us. */
  get selfPeerId(): string {
    return this._peerId
  }

  /** Whether the service exists yet — it is built on the window's first map. */
  get isReady(): boolean {
    return this._svc != null
  }

  stop(): void {
    for (const dispose of this._unsubscribes) dispose()
    this._unsubscribes = []
    this._collabUnsub?.()
    this._collabUnsub = null
    this._wayBack.release()
    this._svc?.stopBrowsing()
  }

  /**
   * mDNS pings every couple of seconds, so browsing is tied to the
   * welcome view being visible rather than left running while editing.
   */
  setBrowsing(enabled: boolean): void {
    this._listShown = enabled
    this._refreshBrowsing()
  }

  private _refreshBrowsing(): void {
    if (this._listShown || this._joinOpen || this._backWanted || this._runSearches.size > 0) this._svc?.startBrowsing()
    else this._svc?.stopBrowsing()
  }

  /** Another project is open, or none. */
  gameChanged(): void {
    this._wayBack.refresh()
    this._offerToShareAgain()
  }

  /** After a crash nothing else says that a friend was here, who waits for the game. */
  private _offerToShareAgain(): void {
    const path = this.ctx.getProjectPath()
    const isFree = ['idle', 'browsing'].includes(this._svc?.getState().kind ?? '')
    const friends = path && isFree ? this.codes.takeFriends(path) : []
    if (friends.length === 0) return
    this._friends = ''
    const press = () => void this._shareAgain()
    this.ctx.showGameNotice(builtTogetherSentence(friends), { label: _('Share again'), press })
  }

  private async _shareAgain(): Promise<void> {
    if (await this._together.share()) this.ctx.showToast(_('You are sharing again.'))
  }

  private _noteFriends(): void {
    const path = this.ctx.getProjectPath()
    const { selfPeerId } = this
    if (!path || !this._isSharing() || !this.connectedCollab()) return
    const others = this.ctx.getParticipants().filter(({ isAI, peerId }) => !isAI && peerId !== selfPeerId)
    // Nobody: they left, or the line broke. The end itself knows which.
    if (others.length > 0)
      this._writeFriends(
        path,
        others.map(({ name }) => name),
      )
  }

  private _writeFriends(path: string, names: readonly string[]): void {
    const now = JSON.stringify([path, names])
    if (now === this._friends) return
    this._friends = now
    this.codes.withFriends(path, names)
  }

  /** The person wants back into the friend's game. */
  goBack(): void {
    void this._wayBack.goBack()
  }

  /** A guest whose game came apart: out and in again, for that brings a new copy. */
  async getAnew(): Promise<void> {
    this._isBackAtOnce = true
    await this._svc?.leaveSession().finally(() => {
      this._isBackAtOnce = false
    })
    this.goBack()
  }

  /** A game was picked to go on with. `open` opens it, unless the person rather goes back to the friend it is from. */
  async pickGame(path: string, open: () => void): Promise<void> {
    await this._wayBack.pick(path, open)
  }

  /**
   * Open "Join a game". With the `roomId` of a `pixelrpg://join/<code>` link
   * the join starts at once: following the link is the consent.
   */
  presentJoin(roomId?: string): void {
    this._joining.present(roomId)
  }

  /** Open Together (REDESIGN.md § 4.7). */
  presentTogether(): void {
    this._together.present()
  }

  /**
   * Re-render Together from the live roster. The window calls this
   * wherever it refreshes the roster chip: presence changes are not
   * session-state changes, so the dialog's own `state-changed`
   * subscription would leave a stale "where they are" on screen.
   */
  refreshTogether(): void {
    this._noteFriends()
    this._together.refresh()
  }

  /** Drop the dialog's handlers. Called from the window's teardown. */
  release(): void {
    this._together.release()
  }

  /**
   * Re-announce our presence after the user renamed or recoloured
   * themselves in Preferences, so the roster everyone else sees follows.
   * A no-op without a live session — the next `CollabSession` reads the
   * identity at construction anyway.
   */
  refreshLocalIdentity(): void {
    const identity = this.ctx.getIdentity()
    this.connectedCollab()?.awareness.setLocalInfo({
      displayName: identity.displayName,
      color: identity.colour,
    })
    this.refreshTogether()
  }

  /**
   * Join a discovered LAN session. No local project needed — the service
   * pulls the host's snapshot into a sandbox and emits
   * `sandbox-project-ready`, which the window loads.
   */
  async joinLan(
    service: DiscoveredService,
    on: JoinSurface = this._toasts,
    notFound = _('This game is not shared any more.'),
  ): Promise<boolean> {
    if (isPlayed(service)) return this._playAlong(service, on)
    return this._join(
      on,
      _('Joining “%s”…').replace('%s', () => service.txt.project ?? service.name),
      () => this._svc?.joinLan(service),
      notFound,
    )
  }

  /** Answers whether it worked. */
  async joinByRoomId(
    roomId: string,
    on: JoinSurface = this._toasts,
    notFound = _('No game found with this code. Are you on the same network?'),
  ): Promise<boolean> {
    let played: DiscoveredService | null = null
    const join = async () => {
      try {
        await this._svc?.joinByRoomId(roomId)
      } catch (err) {
        played = this._played(roomId)
        if (!played) throw err
      }
    }
    const isIn = await this._join(on, _('Joining…'), join, notFound)
    return played ? this._playAlong(played, on, roomId.toLowerCase()) : isIn
  }

  /** The game behind `code`, when somebody builds in it. */
  private _built(code: string): DiscoveredService | null {
    const service = this._svc?.findByCode(code)
    return service && !isPlayed(service) ? service : null
  }

  private _played(code: string): DiscoveredService | null {
    const service = this._svc?.findByCode(code.toLowerCase())
    return service && isPlayed(service) ? service : null
  }

  /** `service` is a run and no game to build in: the page for it says how it goes from here. */
  private async _playAlong(service: DiscoveredService, on: JoinSurface, typed?: string): Promise<boolean> {
    if (!(await this.ctx.askName())) return false
    on.joined?.()
    // One that is not listed says no code.
    const { room: code = typed ?? '', host } = service.txt
    const door = wayHome(this.backend, service)
    return this.ctx.playAlong({ code, who: host || null, door, search: () => this._searchRun(code) })
  }

  /** Where the run of this code is, for whoever has a place in it and does not know yet where it is played now. */
  runOf({ code, who }: { code: string; who: string | null }): RunTarget {
    const door: RunTarget['door'] = () => Promise.reject(new JoinError('not-found'))
    return { code, who, door, search: () => this._searchRun(code) }
  }

  /** The network is looked at for as long as somebody searches: after another Wi-Fi the game has another address. */
  private _searchRun(code: string): RunSearch {
    const search = {}
    this._runSearches.add(search)
    this._refreshBrowsing()
    return {
      door: () => {
        const service = this._played(code)
        return service && wayHome(this.backend, service)
      },
      stop: () => {
        this._runSearches.delete(search)
        this._refreshBrowsing()
      },
    }
  }

  private _joinAgain(back: WayBack, service: DiscoveredService | null, alone?: () => void): Promise<boolean> {
    const button = alone && { label: _('Go on alone'), press: alone }
    const on = { ...this._toasts, problem: (words: string) => this.ctx.showNotice(words, button) }
    const mapId = this.ctx.getMapInView()
    this._goesBackTo = mapId === null ? null : { mapId, who: back.who }
    const joining = service
      ? this.joinLan(service, on, notSharedNow(back))
      : this.joinByRoomId(back.code, on, notSharedNow(back))
    return joining.finally(() => {
      this._goesBackTo = null
    })
  }

  /** Asks about the open game first, so nobody connects to a host only to turn back. */
  private async _join(
    on: JoinSurface,
    message: string,
    join: () => Promise<void> | undefined,
    notFound: string,
  ): Promise<boolean> {
    const connect = async () => {
      const hopeful = on.progress(message)
      this._opening = null
      // Taken down before anything else is said: it would wait behind that and come up again.
      const joined = await this._tellProblem(join()?.finally(hopeful), notFound, on)
      if (joined) on.joined?.()
      // One answer counts until the copy is open.
      await this._opening
      return joined
    }
    const state = this._svc?.getState()
    // Refused anyway, with a sentence that says why.
    if (state && blocksJoin(state.kind)) return connect()
    if (!(await this.ctx.askName())) return false
    return (await this.ctx.leaveGame(connect)) === true
  }

  private async _tellProblem(joining: Promise<void> | undefined, notFound: string, on: JoinSurface): Promise<boolean> {
    try {
      await joining
      return true
    } catch (err) {
      const failed = _('Joining did not work. Please try again.')
      const sentences: Record<JoinProblem, string> = {
        'not-found': notFound,
        // Nobody can say more than that while no relay is running.
        'no-relay': notFound,
        'other-kind': _('This game is being played right now, not built. You can join when your friend builds again.'),
        'other-version': doNotMatchSentence(),
        // Only where a game is played is anybody asked.
        'turned-away': failed,
        'not-answered': failed,
        // Only at the door of a run.
        'is-building': failed,
        // Only a player comes back by themselves.
        'too-late': failed,
        'too-many-tries': failed,
        unsupported: cannotConnectSentence(),
        'no-answer': failed,
        full: _('Nobody else fits into this game right now. Try again when somebody has left.'),
        busy: _('You are already building together. Leave that game first.'),
        failed,
      }
      on.problem(sentences[err instanceof JoinError ? err.problem : 'failed'])
      return false
    }
  }

  private async _openCopy(path: string): Promise<void> {
    this._copyPath = path
    if (await this.ctx.openSharedCopy(path)) {
      const earlier = this.copies.settle(path)
      recordEarlierCopies(earlier)
      const own = earlier.own && ownVersionName(earlier.own.name, earlier.own.version)
      const collab = this._liveCollab()
      this.copies.joined(path, collab?.nameOf(collab.hostId) ?? null)
      if (!this._svc?.copyOpened(path)) return
      // Whoever went back from there wants to build, and to know what became of their own version.
      this._together.close()
      const to = this._goesBackTo
      const isBack = to !== null && this.ctx.showMap(to.mapId)
      this.ctx.showNotice(isBack && own === null ? backSentence(to.who) : joinedSentence(own))
    } else {
      await this._svc?.leaveSession()
    }
  }

  /** What the guest changes from now on, they change alone. */
  private _rememberCopy({ role, undelivered }: SessionEnd): void {
    const path = this._copyPath
    if (role === 'host' || !path) return
    this._copyPath = null
    if (this.ctx.saveOpenGame() && !undelivered) this.copies.sameAsHost(path)
  }

  /** An engine started, shows a map or is about to go; tell the live session. */
  engineChanged(): void {
    const collab = this.connectedCollab()
    const engine = this.ctx.getEngine()
    engine?.setAssistantFrameRelay(collab ? (frame) => collab.awareness.relay(frame) : null)
    collab?.setEngine(engine, this.ctx.isEngineComing())
  }

  /** The open game was renamed: here, or by the friend. */
  gameRenamed(): void {
    this._svc?.gameRenamed()
    this._together.refresh()
  }

  async startHosting(): Promise<string> {
    if (!this._svc) throw new Error('Session service not ready (window not mapped yet)')
    const path = this.ctx.getProjectPath()
    const { visibleNearby } = this.ctx.getIdentity()
    this._friends = ''
    return this._svc.startHosting({
      ...(path ? { code: this.codes.codeFor(path, visibleNearby) } : {}),
      gameName: () => this.ctx.getProjectName() ?? '',
      hostDisplayName: this.ctx.getIdentity().displayName,
      publishLocally: visibleNearby,
    })
  }

  private _isSharing(): boolean {
    const state = this._svc?.getState()
    return state?.kind === 'hosting' || (state?.kind === 'connected' && state.role === 'host')
  }

  /** The person's own word, unlike an app that closes: a host's code is no longer good for anything, a guest wants to be without the friend. */
  private async _stopSharing(): Promise<void> {
    const state = this._svc?.getState()
    const path = this.ctx.getProjectPath()
    const isGuest = state?.kind === 'connected' && state.role === 'joiner'
    if (this._isSharing() && path) this.codes.forget(path)
    if (isGuest && path) this.copies.goAlone(path)
    await this.leave()
  }

  async join(roomId: string): Promise<void> {
    if (!this._svc) throw new Error('Session service not ready (window not mapped yet)')
    await this._svc.joinByRoomId(roomId)
  }

  async leave(): Promise<void> {
    await this._svc?.leaveSession()
  }

  /** End the session because the app closes. Resolves when the other person was told. */
  async goodbye(): Promise<void> {
    await this._svc?.goodbye()
  }

  getState(): SessionState | null {
    return this._svc?.getState() ?? null
  }

  /**
   * The session both are in, else `null`. Not one whose copy of the game is
   * still being opened: the project open right now is another one.
   */
  connectedCollab(): CollabSession | null {
    const state = this._svc?.getState()
    return state?.kind === 'connected' ? state.collab : null
  }

  /**
   * Point everything that cares at `state`'s session (or clear it when
   * the session goes idle). The AI's *edits* already propagate via the
   * shared op-log; the relay carries its awareness frames so a remote
   * human sees the AI cursor too (ai-collaborator.md, Phase 5).
   */
  private _wireSession(state: SessionState): void {
    const collab = state.kind === 'connected' ? state.collab : null
    if (collab) this._wayBack.connected(this._svc?.joinedPort ?? null)
    this._wayBack.refresh()
    // The engine first: an edit made here from now on has to reach the peer.
    this.engineChanged()

    // Project-level sync works without an engine — cast/library editing
    // has no live scene. The store broadcasts every project-level
    // mutation and is the single applier of inbound peer ops.
    this.ctx.setStoreCollabSession(collab)
    this.ctx.setPresenceSession(collab)

    this._collabUnsub?.()
    this._collabUnsub = null
    const show = () => {
      const who = collab && collab.size > 1 ? collab.silentName : null
      this.ctx.setConnectionIndicator(connectionIndicator(state, collab?.isReconnecting() ?? false), who)
    }
    if (collab) {
      const subs = [collab.on('link-changed', show), collab.on('guest-left', show)]
      // The host hears it from the line itself, and why.
      if (collab.isGuest)
        subs.push(collab.awareness.on('peer-left', ({ peerId }) => this._otherGuestLeft(collab, peerId)))
      this._collabUnsub = () => {
        for (const unsub of subs) unsub()
      }
    }
    show()
  }

  /** The session, also while the copy is still being opened. */
  private _liveCollab(): CollabSession | null {
    const state = this._svc?.getState()
    return state && hasLiveCollab(state) ? state.collab : null
  }

  private _otherGuestLeft(collab: CollabSession, peerId: string): void {
    if (peerId === ASSISTANT_PEER_ID || peerId === collab.hostId) return
    this.ctx.showToast(leftSentence({ by: 'peer', peerName: collab.nameOf(peerId) }))
  }
}
