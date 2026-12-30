import {
  type DeviceLine,
  type DoorTo,
  joinDevice,
  type JoinProblem,
  type LookOnProblem,
  RETURN_MS,
} from '@pixelrpg/engine'

import { scopedLogger } from './collab-log.ts'
import { type GameStore, GameTaker } from './game-over-line.ts'
import { mayPass, problemOf, REST_MS, sayGoodbyeLate } from './late-goodbye.ts'

const log = scopedLogger('run-guest')

/** So often it is looked whether the picture is there, or something speaks against it. */
const LOOK_MS = 100
/** So long they are out of reach while the line is open, and we look for another way. A line whose network is gone notices only after half a minute. */
const PATIENCE_MS = 5_000
/** Between two looks nobody waits so long: the device slept. */
const SLEPT_MS = 10_000
/** So long after that the line has to say something. */
const WAKE_MS = 2_000
/** So long it is tried when somebody asks for it once more: the game may have to be found anew first. */
const ONCE_MORE_MS = 6_000
/** So often it is written down that they are still there: whose app crashes finds nothing newer. */
const KEEP_MS = 10_000

/** Where somebody plays along, and what brings them back there. */
export interface KeptPlace {
  readonly code: string
  readonly who: string | null
  readonly ticket: string
  /** When the others were there the last time, by the clock on the wall. */
  readonly heardAt: number
}

/** Keeps one place over the end of the app. */
export interface PlaceStore {
  get(): KeptPlace | null
  keep(place: KeptPlace): void
  forget(): void
}

/** What is left of a place that was kept. `isOver`: the others do not wait any more. */
export interface PlaceNow {
  readonly who: string | null
  readonly isOver: boolean
}

/** So long after it ended it is worth a word. Whoever opens the app the next day has forgotten it. */
const NEWS_MS = 60 * 60 * 1000

/** Until when the others wait for whoever had that place. */
export const placeEnds = ({ heardAt }: Pick<KeptPlace, 'heardAt'>): number => heardAt + RETURN_MS

/** Somebody's run, as far as it is known before they let anybody in. */
export interface RunTarget {
  readonly code: string
  readonly door: DoorTo
  /** Whose it is; `null` = they do not say. */
  readonly who: string | null
  /** Look for it anew: they or we may be in another network by now. */
  search(): RunSearch
}

export interface RunSearch {
  /** The way there as it is known now, `null` as long as it is not found. */
  door(): DoorTo | null
  stop(): void
}

/**
 * Why there is nothing to play, or not any more:
 *
 * - `they-left`: whoever leads has stopped
 * - `lost`: the line broke, and there was no way back
 * - `sent-away`: whoever leads let us go
 * - `no-game`: the game did not come whole, or cannot be shown here
 */
export type GuestEnd = JoinProblem | 'they-left' | 'lost' | 'sent-away' | 'no-game'

export type GuestStage =
  | { readonly at: 'knocking' | 'asked' }
  | { readonly at: 'opening' }
  | { readonly at: 'coming'; readonly share: number }
  /** `looksOn`: every place is taken. */
  | { readonly at: 'playing'; readonly looksOn: boolean }
  /** They are out of reach, and we look for them. What is on the screen stays there. */
  | { readonly at: 'searching' }
  | { readonly at: 'over'; readonly why: GuestEnd }

/** The game of the others, opened here. */
export interface GuestGame {
  /** Also once more over another line. `null` = it is gone already. */
  playAlong(line: DeviceLine): Picture | null
  /** Files that were missing are there now. */
  filesCame(): void
}

interface Picture {
  readonly problem: LookOnProblem | null
  readonly plays: string | null
  readonly isLooking: boolean
}

export interface RunGuestContext {
  /** What the person here is called. */
  displayName(): string
  open(projectFile: string): Promise<GuestGame>
  show(stage: GuestStage, who: string | null): void
  keepAwake(isNeeded: boolean): void
}

const END_OF: Partial<Record<LookOnProblem, GuestEnd>> = { 'sent-away': 'sent-away', 'other-app': 'other-version' }

/**
 * Plays along in the run of another device: knocks, gets the game, opens it
 * and shows how that goes. One run at a time; whatever comes of an earlier one
 * counts for nothing.
 */
export class RunGuest {
  private visit: Visit | null = null

  constructor(
    private readonly ctx: RunGuestContext,
    private readonly store: GameStore,
    private readonly places: PlaceStore,
    private readonly join: typeof joinDevice = joinDevice,
    /** By the clock on the wall: any other stands still while a device sleeps. */
    private readonly now: () => number = Date.now,
  ) {}

  /** The place somebody got lost from and may still go back to. */
  get place(): KeptPlace | null {
    const place = this.places.get()
    return place && this.isKept(place) ? place : null
  }

  /** What to say of it to somebody who comes back. That it is over is said once: the place is forgotten with it. */
  lookForPlace(): PlaceNow | null {
    const place = this.places.get()
    if (!place) return null
    const isOver = !this.isKept(place)
    if (isOver) this.places.forget()
    const isOldNews = place.heardAt > this.now() || this.now() >= placeEnds(place) + NEWS_MS
    return isOver && isOldNews ? null : { who: place.who, isOver }
  }

  private isKept(place: KeptPlace): boolean {
    // A clock that was set back says nothing about how long ago that was.
    return place.heardAt <= this.now() && this.now() < placeEnds(place)
  }

  go(target: RunTarget): void {
    void this.stop()
    const { place } = this
    const visit = this.newVisit(target)
    if (place?.code === target.code) visit.knockAgain(place)
    else visit.knock()
  }

  /** To the place that was kept, or nowhere: nobody there is asked anything. */
  goBack(target: RunTarget): void {
    const { place } = this
    void this.stop()
    this.newVisit(target).goBack(place)
  }

  /** The same once more. Whose line broke is let in without a question, as long as their place is kept. */
  again(): void {
    const { visit } = this
    if (!visit) return
    void visit.leave()
    this.newVisit(visit.target).knockAgain(visit)
  }

  /** The app goes, and nobody said that they want to stop: their place waits for them. */
  suspend(): void {
    this.visit?.suspend()
    this.visit = null
  }

  private newVisit(target: RunTarget): Visit {
    this.visit = new Visit(target, this.ctx, this.store, this.places, this.join, this.now)
    return this.visit
  }

  /** Call it off, or say goodbye. Resolves when that is said. */
  async stop(): Promise<void> {
    const { visit } = this
    this.visit = null
    await visit?.stop()
  }
}

/** One time in, from the knock to the end, over one line after the other where the first breaks. */
class Visit {
  ticket: string | null = null
  private readonly callOff = new AbortController()
  private who: string | null
  private line: DeviceLine | null = null
  private taker: GameTaker | null = null
  private game: { readonly path: string; readonly opened: Promise<GuestGame> } | null = null
  private picture: Picture | null = null
  private isShown = false
  private timer: ReturnType<typeof setInterval> | null = null
  private search: RunSearch | null = null
  private isOver = false
  private wasIn = false
  private isAwake = false
  /** When the other side was there the last time, and since when it is not. */
  heardAt = 0
  private keptAt = 0
  private silentSince: number | null = null
  private lookedAt = 0
  private wokeAt: number | null = null

  constructor(
    readonly target: RunTarget,
    private readonly ctx: RunGuestContext,
    private readonly store: GameStore,
    private readonly places: PlaceStore,
    private readonly join: typeof joinDevice,
    private readonly now: () => number,
  ) {
    this.who = target.who
  }

  knock(): void {
    this.show({ at: 'knocking' })
    void this.comeIn({ until: 0 })
  }

  knockAgain({ ticket, heardAt }: Pick<Visit, 'ticket' | 'heardAt'>): void {
    Object.assign(this, { ticket, heardAt })
    this.show({ at: 'knocking' })
    void this.comeIn({ until: this.now() + ONCE_MORE_MS })
  }

  goBack(place: KeptPlace | null): void {
    if (place) Object.assign(this, { ticket: place.ticket, heardAt: place.heardAt })
    if (place) this.lost()
    else this.end('too-late')
  }

  suspend(): void {
    if (this.wasIn && !this.isOver) this.keepPlace()
    this.close()
    this.callOff.abort()
    this.line?.drop()
  }

  /**
   * They do not want to play any more. Whoever cannot hear that now hears it later.
   * Whoever was not in yet only calls off the way there, and may try it again.
   */
  async stop(): Promise<void> {
    const { ticket, isOver, wasIn } = this
    const isUnheard = this.line === null || this.silentSince !== null
    const until = placeEnds(this)
    const givesUp = !isOver && wasIn && ticket !== null
    if (givesUp) this.places.forget()
    await this.leave()
    if (!givesUp || !isUnheard || this.now() >= until) return
    const search = this.target.search()
    const door = () => search.door() ?? this.target.door
    void sayGoodbyeLate({ code: this.target.code, ticket, until, door }, this.join, this.now).finally(() =>
      search.stop(),
    )
  }

  async leave(): Promise<void> {
    this.close()
    this.callOff.abort()
    await this.line?.leave()
  }

  /** The line is gone. Their place waits, so we go back there by ourselves, and nobody is asked anything. */
  private lost(): void {
    if (this.isOver) return
    this.letGoOfLine()
    const until = placeEnds(this)
    if (this.ticket === null) this.end('lost')
    else if (this.now() >= until) this.end('too-late')
    else {
      this.show({ at: 'searching' })
      void this.comeIn({ until, onlyBack: true })
    }
  }

  private async comeIn({ until, onlyBack }: { until: number; onlyBack?: true }): Promise<void> {
    if (until > 0) this.search ??= this.target.search()
    for (;;) {
      const problem = await this.tryDoor(onlyBack)
      if (problem === null || this.isOver) return
      if (!mayPass(problem) || this.now() + REST_MS >= until)
        return this.end(onlyBack && mayPass(problem) ? 'lost' : problem)
      await new Promise((resolve) => setTimeout(resolve, REST_MS))
      if (this.isOver) return
    }
  }

  /** `null` = we are in. */
  private async tryDoor(onlyBack?: true): Promise<JoinProblem | null> {
    try {
      const line = await this.join(this.target.code, {
        session: 'play',
        name: this.ctx.displayName(),
        iceServers: [],
        door: this.search?.door() ?? this.target.door,
        ticket: this.ticket ?? undefined,
        onlyBack,
        signal: this.callOff.signal,
        onWaiting: () => this.show({ at: 'asked' }),
      })
      this.isIn(line)
      return null
    } catch (error) {
      if (!this.isOver) log.info(`did not get in: ${error}`)
      return problemOf(error)
    }
  }

  private isIn(line: DeviceLine): void {
    if (this.isOver) {
      void line.leave()
      return
    }
    this.line = line
    this.wasIn = true
    this.stopSearch()
    this.ticket = line.ticket
    this.who = line.otherName ?? this.who
    this.keepAwake(true)
    this.heard()
    line.events.on('message', () => this.heard(line))
    line.events.on('fast-message', () => this.heard(line))
    line.events.on('link-changed', ({ reconnecting }) => {
      if (this.line === line) this.silentSince = reconnecting ? this.now() : null
    })
    line.events.on('ended', ({ by }) => {
      if (this.line !== line) return
      const problem = this.problemNow()
      if (problem) this.end(problem)
      else if (by === 'peer') this.end('they-left')
      else this.lost()
    })
    // Whoever is back has the game on the screen already.
    if (!this.game) this.show({ at: 'coming', share: 0 })
    this.taker = new GameTaker(line, this.store, {
      onProgress: (share) => this.show({ at: 'coming', share }),
      onReady: (path) => void this.openGame(line, path),
      onFiles: ({ arrived }) => {
        if (arrived.length === 0) return
        // A game that does not open is told of where it is opened.
        void this.game?.opened.then((game) => game.filesCame()).catch(() => {})
      },
      onFailed: (error) => this.failed(error),
    })
  }

  private heard(line = this.line): void {
    if (this.line !== line) return
    this.heardAt = this.now()
    this.wokeAt = null
    if (this.heardAt - this.keptAt >= KEEP_MS) this.keepPlace()
  }

  private keepPlace(): void {
    const { ticket, who, heardAt, target } = this
    if (ticket === null) return
    this.keptAt = heardAt
    this.places.keep({ code: target.code, who, ticket, heardAt })
  }

  /** What speaks against the picture right now. */
  private problemNow(): GuestEnd | null {
    const problem = this.picture?.problem ?? null
    return problem === null ? null : (END_OF[problem] ?? 'no-game')
  }

  private async openGame(line: DeviceLine, path: string): Promise<void> {
    if (this.isOver || this.picture) return
    try {
      if (this.game?.path !== path) {
        this.show({ at: 'opening' })
        this.game = { path, opened: this.ctx.open(path) }
      }
      const game = await this.game.opened
      // Lost while it was opened: the next line finds it open.
      if (this.isOver || this.line !== line) return
      this.picture = game.playAlong(line)
      if (!this.picture) throw new Error('the game is gone again')
      this.isShown = false
      this.lookedAt = this.now()
      this.timer = setInterval(() => this.look(line), LOOK_MS)
    } catch (error) {
      if (this.line === line) this.failed(error)
    }
  }

  private look(line: DeviceLine): void {
    const now = this.now()
    if (now - this.lookedAt > SLEPT_MS) this.wokeAt = now
    this.lookedAt = now
    const problem = this.problemNow()
    if (problem) this.end(problem)
    else if (this.isGone(now)) {
      this.lost()
      line.drop()
    } else if (this.silentSince !== null) {
      if (this.isShown) this.show({ at: 'searching' })
      this.isShown = false
    } else if (!this.isShown && this.picture?.isLooking) {
      this.isShown = true
      this.show({ at: 'playing', looksOn: this.picture.plays === null })
    }
  }

  private isGone(now: number): boolean {
    if (this.wokeAt !== null) return now - this.wokeAt > WAKE_MS
    return this.silentSince !== null && now - this.silentSince > PATIENCE_MS
  }

  private failed(error: unknown): void {
    log.warn('the game did not open', error)
    this.end('no-game')
  }

  private end(why: GuestEnd): void {
    if (this.isOver) return
    // Whoever was not found may still be found, and then our place is there.
    if (this.ticket !== null && why !== 'lost' && !mayPass(why)) this.places.forget()
    // Whoever was let go is asked about again, like somebody new.
    if (why === 'sent-away' || why === 'too-late') this.ticket = null
    this.close()
    void this.line?.leave()
    this.ctx.show({ at: 'over', why }, this.who)
  }

  /** Nothing is shown any more after this. */
  private close(): void {
    if (this.isOver) return
    this.isOver = true
    this.taker?.stop()
    this.stopLooking()
    this.stopSearch()
    this.keepAwake(false)
  }

  private keepAwake(isNeeded: boolean): void {
    if (this.isAwake === isNeeded) return
    this.isAwake = isNeeded
    this.ctx.keepAwake(isNeeded)
  }

  /** The game stays open: it goes on in it over the next line. */
  private letGoOfLine(): void {
    this.taker?.stop()
    this.stopLooking()
    Object.assign(this, { line: null, taker: null, picture: null, silentSince: null, wokeAt: null })
  }

  private stopLooking(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private stopSearch(): void {
    this.search?.stop()
    this.search = null
  }

  private show(stage: GuestStage): void {
    if (!this.isOver) this.ctx.show(stage, this.who)
  }
}
