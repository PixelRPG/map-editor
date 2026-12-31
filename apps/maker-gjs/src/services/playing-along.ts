import type { Engine, SignalScope } from '@pixelrpg/gjs'

import type { GuestView } from '../widgets/guest-view.ts'
import type { WelcomeView } from '../widgets/welcome-view.ts'
import { KeptPlaceFile } from './kept-place.ts'
import { PlayedGames } from './played-games.ts'
import type { ProjectLifecycle } from './project-lifecycle.ts'
import { type PlaceStore, placeEnds, RunGuest, type RunTarget } from './run-guest.ts'
import type { SessionCoordinator } from './session-coordinator.ts'
import type { StayAwake } from './stay-awake.ts'
import type { ViewRouter } from './view-router.ts'

export interface PlayingAlongHost {
  readonly router: Pick<ViewRouter, 'currentView' | 'setView'>
  readonly projects: Pick<ProjectLifecycle, 'close'>
  readonly session: Pick<SessionCoordinator, 'runOf'>
  /** One for all who play together here, whoever leads. */
  readonly awake: Pick<StayAwake, 'set'>
  /** What the person here is called. */
  displayName(): string
  guestView(): GuestView
  welcomeView(): WelcomeView
  isGameOpen(): boolean
  newEngine(): Engine
  /** The list of games on the first page, as it is now. */
  showGames(): void
}

/** Plays along in the run of somebody else: the way there from any page, the page itself, and the way back to a place somebody had. */
export class PlayingAlong {
  private readonly _guest: RunGuest
  private _placeTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly _host: PlayingAlongHost,
    private readonly _games: ConstructorParameters<typeof RunGuest>[1] & Pick<PlayedGames, 'tidy'> = new PlayedGames(),
    places: PlaceStore = new KeptPlaceFile(),
    join?: ConstructorParameters<typeof RunGuest>[3],
  ) {
    this._guest = new RunGuest(
      {
        displayName: () => _host.displayName(),
        open: (projectFile) => _host.guestView().openGame(_host.newEngine(), projectFile),
        show: (stage, who) => _host.guestView().showStage(stage, who),
        keepAwake: (isNeeded) => _host.awake.set(isNeeded),
      },
      _games,
      places,
      join,
    )
  }

  /** Until `signals` end. */
  start(signals: SignalScope): void {
    signals.connect(this._host.welcomeView(), 'run-selected', () => void this._goBack())
    signals.connect(this._host.guestView(), 'left', () => this._leave())
    signals.connect(this._host.guestView(), 'again', () => this._guest.again())
    signals.onEnd(() => this._forgetTimer())
  }

  /** `false`: they stay in the game that is open. */
  async go(target: RunTarget): Promise<boolean> {
    if (!(await this._openPage())) return false
    this._guest.go(target)
    return true
  }

  /** The way back for as long as the others wait, and then that they do not any more, until the first page is left. */
  offerWayBack(): void {
    this._forgetTimer()
    if (this._host.router.currentView !== 'welcome') return
    this._host.welcomeView().setKeptRun(this._guest.lookForPlace())
    const { place } = this._guest
    if (place) this._placeTimer = setTimeout(() => this.offerWayBack(), placeEnds(place) - Date.now() + 1)
  }

  /** Whatever led away from it: nobody plays along behind another page. */
  pageChanged(): void {
    if (this._host.router.currentView !== 'guest') void this._guest.stop()
  }

  /** The app goes, and nobody said that they want to stop. */
  suspend(): void {
    this._guest.suspend()
  }

  /** Games of others that nobody played for long go. */
  tidy(): void {
    this._games.tidy()
  }

  /** The page says so when it is too late meanwhile. */
  private async _goBack(): Promise<void> {
    const { place } = this._guest
    if (!place) this.offerWayBack()
    else if (await this._openPage()) this._guest.goBack(this._host.session.runOf(place))
  }

  /** The open game goes first, as for any other: there is one canvas at a time. */
  private async _openPage(): Promise<boolean> {
    const { projects, router } = this._host
    if (this._host.isGameOpen()) await projects.close()
    if (this._host.isGameOpen()) return false
    router.setView('guest')
    return true
  }

  private _leave(): void {
    void this._guest.stop()
    this._host.showGames()
    this._host.router.setView('welcome')
  }

  private _forgetTimer(): void {
    if (this._placeTimer) clearTimeout(this._placeTimer)
    this._placeTimer = null
  }
}
