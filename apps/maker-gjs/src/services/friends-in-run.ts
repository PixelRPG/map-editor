import type Adw from '@girs/adw-1'
import type { SignalScope, WaitingFriend } from '@pixelrpg/gjs'
import { BrowserDoor, readPage, RunDoor, type RunDoorContext, type WaitingPlayer } from '@pixelrpg/home-line'
import { gettext as _ } from 'gettext'

import type { Playtest } from '../actions/playtest-actions.ts'
import { APP_FILES, APPLICATION_ID } from '../constants.ts'
import { askToPlayOn } from '../widgets/play-on-question.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import type { CollabIdentityService } from './collab-identity.service.ts'
import { colourForPeer } from './collab-peer-colour.ts'
import { homeDoor } from './home-door.ts'
import { LanSessionBackend } from './lan-session-backend.ts'
import { gameForBrowsers, sourceOf } from './open-game.ts'
import { PlayOn, type PlayOnContext } from './play-on.ts'
import type { ProjectLifecycle } from './project-lifecycle.ts'
import type { ProjectStore } from './project-store.ts'
import { gameAt, newRunId, RunFilesOnDisk, RunNamesOnBus } from './run-files.ts'
import { RunKeeper } from './run-keeper.ts'
import type { SessionCoordinator } from './session-coordinator.ts'
import { doorShutSentence } from './session-sentences.ts'
import type { StayAwake } from './stay-awake.ts'
import type { TestRun } from './test-run.ts'
import { cannotComeWords, theyWaitWords, waitsWords } from './waiting-words.ts'

/** How often it is looked whether something that is kept for a day is older than that. */
const TIDY_MS = 60 * 60 * 1000

export interface FriendsInRunHost {
  readonly window: Adw.ApplicationWindow
  readonly store: Pick<ProjectStore, 'on' | 'resource'>
  readonly projects: Pick<ProjectLifecycle, 'load'>
  readonly session: Pick<SessionCoordinator, 'refreshTogether'>
  readonly toasts: Pick<WindowToasts, 'sayWhoWaits' | 'showNotice' | 'showRunToast' | 'showToast'>
  /** One for all who play together here, whoever leads. */
  readonly awake: Pick<StayAwake, 'set'>
  /** The run at this device. Asked late, for it tells {@link FriendsInRun.saved} what it saves. */
  run(): Pick<TestRun, 'goOn' | 'whoIsHere'>
  playtest(): Pick<Playtest, 'begin' | 'friendsChanged'> | null
  engine: RunDoorContext['engine']
  gameName(): string
  identity(): Pick<CollabIdentityService, 'displayName' | 'visibleNearby'>
  askName(): Promise<boolean>
  /** The pages that show who is here. */
  pages(): Iterable<{ setWaiting(friends: readonly WaitingFriend[]): void }>
  /** The first page is there, and nothing lies over it. */
  isAtStart(): boolean
  reachMap(): Promise<boolean>
}

/** What a spec puts in the place of the network, the disk and the dialog. */
export interface FriendsInRunParts {
  door(
    ctx: RunDoorContext,
  ): Pick<RunDoor, 'breakOff' | 'close' | 'goOn' | 'hasFriendsIn' | 'letGo' | 'runBegan' | 'runEnded' | 'waiting'>
  keeper(
    whoIsHere: () => TestRun['whoIsHere'],
  ): Pick<RunKeeper, 'breakOff' | 'find' | 'forget' | 'giveBack' | 'keep' | 'saved' | 'take' | 'tidy'>
  ask: PlayOnContext['ask']
}

/**
 * Friends with a device of their own in the run that is played here: the door
 * they come through, who of them waits for the next run, and the way on for a
 * run that broke off because the app went away.
 */
export class FriendsInRun {
  readonly door: ReturnType<FriendsInRunParts['door']>
  private readonly _keeper: ReturnType<FriendsInRunParts['keeper']>
  private readonly _playOn: PlayOn
  private _tidyTimer: ReturnType<typeof setInterval> | null = null
  /** The first page is on the screen, with whatever was to be opened over it. */
  private _isUp = false

  constructor(
    private readonly _host: FriendsInRunHost,
    parts: FriendsInRunParts = realParts(_host.window),
  ) {
    this._keeper = parts.keeper(() => _host.run().whoIsHere)
    this.door = parts.door(this._doorContext())
    this._playOn = new PlayOn(this._playOnContext(parts.ask), this._keeper)
  }

  /** The run has saved itself; `null`: another one begins, or none is on any more. */
  saved(text: string | null): void {
    this._keeper.saved(text)
  }

  /** A door belongs to the game that was open, and so does whoever waits there. */
  followGame(): void {
    this._host.store.on('project-changed', () => void this.door.close())
  }

  /** Until `signals` end. Not before an invitation was looked at: whoever follows one has something else to do first. */
  start(signals: SignalScope): void {
    void this._keeper.tidy()
    this._tidyTimer ??= setInterval(() => void this._keeper.tidy(), TIDY_MS)
    signals.onEnd(() => {
      if (this._tidyTimer) clearInterval(this._tidyTimer)
      this._tidyTimer = null
    })
    this._isUp = true
    this.offerToPlayOn()
  }

  /** Whenever the first page is there: a run that broke off can go on. */
  offerToPlayOn(): void {
    if (this._isUp) void this._playOn.offer()
  }

  /** Once, when a run ends. From then on it is only their faces at the top. */
  sayWhoWaits(): void {
    const { waiting } = this.door
    if (waiting.length > 0) this._host.toasts.sayWhoWaits(theyWaitWords(waiting.map(({ name }) => name)))
  }

  /** The app goes. `isWanted` is `false` when the system ends it: the run breaks off as in a crash, and can go on. */
  goodbye(isWanted: boolean): Promise<void> {
    return isWanted ? this.door.close() : this.door.breakOff()
  }

  private _doorContext(): RunDoorContext {
    const host = this._host
    const { toasts } = host
    return {
      engine: () => host.engine(),
      project: () => host.store.resource,
      sourceOf,
      gameForBrowsers,
      gameName: () => host.gameName(),
      displayName: () => host.identity().displayName,
      askName: () => host.askName(),
      isVisibleNearby: () => host.identity().visibleNearby,
      keepAwake: (isNeeded) => host.awake.set(isNeeded),
      friendsChanged: () => host.playtest()?.friendsChanged(),
      waiting: (players) => this._showWaiting(players),
      cannotCome: (name) => toasts.showRunToast(cannotComeWords(name), (words) => toasts.showNotice(words)),
      shutWords: doorShutSentence,
      keeper: this._keeper,
    }
  }

  private _playOnContext(ask: PlayOnContext['ask']): PlayOnContext {
    const host = this._host
    return {
      isAtStart: () => host.isAtStart(),
      ask,
      load: (path) => host.projects.load(path),
      reachMap: () => host.reachMap(),
      begin: async ({ save, company }) => (await host.playtest()?.begin(() => host.run().goOn(save, company))) ?? false,
      goOn: (run) => void this.door.goOn(run),
      sayItFailed: () =>
        host.toasts.showToast(_('That did not work. You can try it again the next time you open the app.')),
    }
  }

  private _showWaiting(players: readonly WaitingPlayer[]): void {
    const friends = players.map(({ name }) => ({
      name: name ?? '',
      color: colourForPeer(name ?? ''),
      words: waitsWords(name),
    }))
    for (const page of this._host.pages()) page.setWaiting(friends)
    if (friends.length === 0) this._host.toasts.sayWhoWaits(null)
    this._host.session.refreshTogether()
  }
}

function realParts(window: Adw.ApplicationWindow): FriendsInRunParts {
  return {
    door: (ctx) => {
      /** Says on the network that a game is played here. Building has one of its own. */
      const nearby = new LanSessionBackend()
      const browsers = new BrowserDoor({ readPage: () => readPage(APP_FILES.guestPage) })
      return new RunDoor(ctx, browsers, (run) => homeDoor(nearby, run))
    },
    keeper: (whoIsHere) =>
      new RunKeeper(new RunFilesOnDisk(), new RunNamesOnBus(APPLICATION_ID), gameAt, newRunId, undefined, whoIsHere),
    ask: (run) => askToPlayOn(window, run),
  }
}
