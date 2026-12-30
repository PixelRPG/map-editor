import {
  type DeviceLine,
  type DoorTo,
  joinDevice,
  JoinError,
  type JoinProblem,
  type LookOnProblem,
} from '@pixelrpg/engine'

import { scopedLogger } from './collab-log.ts'
import { type GameStore, GameTaker } from './game-over-line.ts'

const log = scopedLogger('run-guest')

/** So often it is looked whether the picture is there, or something speaks against it. */
const LOOK_MS = 100

/** Somebody's run, as far as it is known before they let anybody in. */
export interface RunTarget {
  readonly code: string
  readonly door: DoorTo
  /** Whose it is; `null` = they do not say. */
  readonly who: string | null
}

/**
 * Why there is nothing to play, or not any more:
 *
 * - `they-left`: whoever leads has stopped
 * - `lost`: the line broke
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
  | { readonly at: 'over'; readonly why: GuestEnd }

/** The game of the others, opened here. */
export interface GuestGame {
  /** `null` = it is gone already. */
  playAlong(line: DeviceLine): { problem: LookOnProblem | null; plays: string | null; isLooking: boolean } | null
  /** Files that were missing are there now. */
  filesCame(): void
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
    private readonly join: typeof joinDevice = joinDevice,
  ) {}

  go(target: RunTarget): void {
    void this.stop()
    this.visit = new Visit(target, null, this.ctx, this.store, this.join)
  }

  /** The same once more. Whose line broke is let in without a question, as long as their place is kept. */
  again(): void {
    const { visit } = this
    if (!visit) return
    void visit.leave()
    this.visit = new Visit(visit.target, visit.ticket, this.ctx, this.store, this.join)
  }

  /** Call it off, or say goodbye. Resolves when that is said. */
  async stop(): Promise<void> {
    const { visit } = this
    this.visit = null
    await visit?.leave()
  }
}

/** One time in, from the knock to the end. */
class Visit {
  ticket: string | null
  private readonly callOff = new AbortController()
  private who: string | null
  private line: DeviceLine | null = null
  private taker: GameTaker | null = null
  private game: GuestGame | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private isOver = false

  constructor(
    readonly target: RunTarget,
    ticket: string | null,
    private readonly ctx: RunGuestContext,
    private readonly store: GameStore,
    private readonly join: typeof joinDevice,
  ) {
    this.ticket = ticket
    this.who = target.who
    void this.comeIn()
  }

  async leave(): Promise<void> {
    this.close()
    this.callOff.abort()
    await this.line?.leave()
  }

  private async comeIn(): Promise<void> {
    const { code, door } = this.target
    this.show({ at: 'knocking' })
    try {
      const line = await this.join(code, {
        session: 'play',
        name: this.ctx.displayName(),
        iceServers: [],
        door,
        ticket: this.ticket ?? undefined,
        signal: this.callOff.signal,
        onWaiting: () => this.show({ at: 'asked' }),
      })
      this.isIn(line)
    } catch (error) {
      if (this.isOver) return
      log.info(`did not get in: ${error}`)
      this.end(error instanceof JoinError ? error.problem : 'failed')
    }
  }

  private isIn(line: DeviceLine): void {
    this.line = line
    if (this.isOver) {
      void line.leave()
      return
    }
    this.ticket = line.ticket
    this.who = line.otherName ?? this.who
    this.ctx.keepAwake(true)
    line.events.on('ended', ({ by }) => {
      const problem = this.problemNow?.()
      this.end(problem ?? (by === 'peer' ? 'they-left' : 'lost'))
    })
    this.show({ at: 'coming', share: 0 })
    this.taker = new GameTaker(line, this.store, {
      onProgress: (share) => this.show({ at: 'coming', share }),
      onReady: (path) => void this.openGame(line, path),
      onFiles: ({ arrived }) => {
        if (arrived.length > 0) this.game?.filesCame()
      },
      onFailed: (error) => this.failed(error),
    })
  }

  /** What speaks against the picture right now. */
  private problemNow: (() => GuestEnd | null) | null = null

  private async openGame(line: DeviceLine, path: string): Promise<void> {
    if (this.isOver || this.game) return
    this.show({ at: 'opening' })
    try {
      const game = await this.ctx.open(path)
      if (this.isOver) return
      this.game = game
      const picture = game.playAlong(line)
      if (!picture) throw new Error('the game is gone again')
      this.problemNow = () => (picture.problem === null ? null : (END_OF[picture.problem] ?? 'no-game'))
      let isShown = false
      this.timer = setInterval(() => {
        const problem = this.problemNow?.()
        if (problem) this.end(problem)
        else if (!isShown && picture.isLooking) {
          isShown = true
          this.show({ at: 'playing', looksOn: picture.plays === null })
        }
      }, LOOK_MS)
    } catch (error) {
      this.failed(error)
    }
  }

  private failed(error: unknown): void {
    log.warn('the game did not open', error)
    this.end('no-game')
  }

  private end(why: GuestEnd): void {
    if (this.isOver) return
    // Whoever was let go is asked about again, like somebody new.
    if (why === 'sent-away') this.ticket = null
    this.close()
    void this.line?.leave()
    this.ctx.show({ at: 'over', why }, this.who)
  }

  /** Nothing is shown any more after this. */
  private close(): void {
    if (this.isOver) return
    this.isOver = true
    this.taker?.stop()
    if (this.timer) clearInterval(this.timer)
    if (this.line) this.ctx.keepAwake(false)
  }

  private show(stage: GuestStage): void {
    if (!this.isOver) this.ctx.show(stage, this.who)
  }
}
