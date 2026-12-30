import {
  BUILDING_KIND,
  CANNOT_KIND,
  type DeviceLine,
  JoinError,
  type JoinProblem,
  type LookOnProblem,
  SENT_AWAY_KIND,
} from '@pixelrpg/engine'
import { askWhereGameIs } from '@pixelrpg/engine/line'

/** So often it is looked whether the picture is there, or something speaks against it. */
const LOOK_MS = 100

/**
 * Why there is nothing to play, or not any more:
 *
 * - `left`: this player stopped
 * - `they-left`: whoever leads has stopped
 * - `lost`: the line broke
 * - `sent-away`: whoever leads let this player go
 * - `no-game`: the game did not come whole, or cannot be shown here
 */
export type VisitEnd = Exclude<JoinProblem, 'not-found'> | 'left' | 'they-left' | 'lost' | 'sent-away' | 'no-game'

export type VisitStage =
  | { readonly at: 'name' }
  /** `isWrong`: there is no game under the code they had. */
  | { readonly at: 'code'; readonly isWrong: boolean }
  | { readonly at: 'knocking' | 'asked' | 'coming' }
  /** `looksOn`: every place is taken. `isSearching`: they are out of reach right now. */
  | { readonly at: 'playing'; readonly looksOn: boolean; readonly isSearching: boolean }
  /** They change the game, and the next run comes by itself. `isBroken`: the game of the run that is on does not open here. */
  | { readonly at: 'waiting'; readonly who: string | null; readonly isBroken: boolean }
  /** `who`: what they are called there, where the end is about that. */
  | { readonly at: 'over'; readonly why: VisitEnd; readonly who?: string | null }

/** Somebody waits for the next run while the page is loaded anew. */
export interface Waiting {
  readonly name: string
  /** What they are called whom they wait for. */
  readonly who: string | null
}

/** The game, opened on this page. */
export interface VisitGame {
  /** Also once more, over another line. */
  playAlong(line: DeviceLine): VisitPicture
  /** Nothing is heard or fetched any more. */
  stop(): void
}

/** The run of the others on this page. */
export interface VisitPicture {
  readonly problem: LookOnProblem | null
  readonly plays: string | null
  readonly isLooking: boolean
}

export interface VisitContext {
  /** Rejects with a `JoinError`. */
  join(
    code: string,
    options: { name: string; ticket?: string; onWaiting: () => void; signal: AbortSignal },
  ): Promise<DeviceLine>
  open(projectFile: string): Promise<VisitGame>
  show(stage: VisitStage): void
  /** What brings them back to their place without a question, also after the page was loaded anew. `null` = nothing waits. */
  keep(ticket: string | null, code: string | null): void
  /** The page from the beginning: another game may be played there by now. */
  restart(): void
  /** The same for somebody who waits: that page calls {@link GuestVisit.goOn} by itself. */
  restartWaiting(waiting: Waiting): void
}

/** From the name to the last picture: what the page of somebody does who plays along from a browser. */
export class GuestVisit {
  private name = ''
  private ticket: string | undefined
  private callOff: AbortController | null = null
  private line: DeviceLine | null = null
  private game: VisitGame | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private shown = ''
  private why: VisitEnd | null = null
  /** A page has one canvas, and so one game. */
  private hasOpened = false
  /** They were in a run before, and may wait for the one after this when its game does not open. */
  private hasWaited = false
  private who: string | null = null

  constructor(
    private readonly ctx: VisitContext,
    private code: string | null,
    ticket: string | null = null,
  ) {
    this.ticket = ticket ?? undefined
  }

  begin(): void {
    this.show({ at: 'name' })
  }

  /** `name` may be empty: they do not say. */
  knock(name: string): void {
    this.name = name
    if (this.code === null) this.show({ at: 'code', isWrong: false })
    else void this.comeIn(this.code)
  }

  /** The page was loaded anew between two runs. Nobody has to press anything. */
  goOn({ name, who }: Waiting): void {
    Object.assign(this, { name, who, hasWaited: true })
    if (this.code !== null) void this.comeIn(this.code)
    else this.begin()
  }

  /** As it was typed, in groups or not. */
  enterCode(typed: string): void {
    this.code = typed.replace(/[^A-Za-z0-9]/g, '').toLowerCase()
    void this.comeIn(this.code)
  }

  /** Not any more: before somebody said Yes, or in the middle of the run. */
  async leave(): Promise<void> {
    const { line } = this
    if (!line) {
      this.callOff?.abort()
      this.show({ at: 'name' })
      return
    }
    this.end('left')
    await line.leave()
  }

  /** After the end. When the line broke the place waits for a while, and nobody is asked again. */
  again(): void {
    const isSame = this.ticket !== undefined || !this.hasOpened
    if (this.code !== null && isSame && this.why !== 'other-version') void this.comeIn(this.code)
    else this.ctx.restart()
  }

  private async comeIn(code: string): Promise<void> {
    this.callOff?.abort()
    const callOff = new AbortController()
    this.callOff = callOff
    if (this.hasWaited && this.ticket !== undefined) this.showWaiting()
    else this.show({ at: 'knocking' })
    try {
      const line = await this.ctx.join(code, {
        name: this.name,
        ticket: this.ticket,
        onWaiting: () => !callOff.signal.aborted && this.show({ at: 'asked' }),
        signal: callOff.signal,
      })
      if (callOff.signal.aborted) await line.leave()
      else await this.isIn(line)
    } catch (error) {
      if (callOff.signal.aborted) return
      const problem = error instanceof JoinError ? error.problem : 'failed'
      if (problem === 'not-found') this.show({ at: 'code', isWrong: true })
      else this.end(problem, error instanceof JoinError ? error.by : null)
    }
  }

  private async isIn(line: DeviceLine): Promise<void> {
    this.line = line
    this.ticket = line.ticket ?? undefined
    this.who = line.otherName
    this.ctx.keep(line.ticket, this.code)
    let picture: VisitPicture | null = null
    line.events.on('message', ({ kind }) => {
      if (this.line !== line) return
      if (kind === BUILDING_KIND) this.rest()
      // In a run it is the picture that says so.
      else if (kind === SENT_AWAY_KIND && !picture) {
        this.end('sent-away')
        void line.leave()
      }
    })
    line.events.on('ended', ({ by }) => {
      if (this.line === line) this.end(endOf(picture?.problem ?? null) ?? (by === 'peer' ? 'they-left' : 'lost'))
    })
    try {
      if (!this.game) {
        if (!this.hasWaited) this.show({ at: 'coming' })
        // While they build, the answer waits for the next run.
        const projectFile = await askWhereGameIs(line)
        if (this.line !== line) return
        this.show({ at: 'coming' })
        if (projectFile === null) throw new Error('nobody says where the game is')
        this.hasOpened = true
        this.game = await this.ctx.open(projectFile)
      }
      // Lost while it was opened.
      if (this.line !== line) return
      const now = this.game.playAlong(line)
      picture = now
      this.timer = setInterval(() => this.look(line, now), LOOK_MS)
    } catch (error) {
      console.error('[guest-visit] the game did not open:', error)
      if (this.line === line) this.cannotOpen(line)
    }
  }

  /** They have gone back to building. */
  private rest(): void {
    this.hasWaited = true
    this.stopLooking()
    if (!this.hasOpened) {
      this.showWaiting()
      return
    }
    // The line breaks with the page, and the place waits.
    this.line = null
    this.game?.stop()
    this.ctx.restartWaiting({ name: this.name, who: this.who })
  }

  /** Whoever was in before can wait until it is mended. */
  private cannotOpen(line: DeviceLine): void {
    if (this.hasWaited) {
      this.stopLooking()
      this.game?.stop()
      line.send({ kind: CANNOT_KIND })
      this.showWaiting(true)
      return
    }
    this.end('no-game')
    void line.leave()
  }

  private showWaiting(isBroken = false): void {
    this.show({ at: 'waiting', who: this.who, isBroken })
  }

  private stopLooking(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private look(line: DeviceLine, picture: VisitPicture): void {
    const why = endOf(picture.problem)
    if (why === 'no-game') this.cannotOpen(line)
    else if (why) {
      this.end(why)
      void line.leave()
    } else if (picture.isLooking || this.shown.includes('playing'))
      this.show({ at: 'playing', looksOn: picture.plays === null, isSearching: line.isReconnecting })
  }

  private end(why: VisitEnd, who: string | null = null): void {
    this.line = null
    this.why = why
    this.stopLooking()
    // Only a line that broke leaves a place behind that waits.
    if (why !== 'lost') this.forget()
    this.show(who === null ? { at: 'over', why } : { at: 'over', why, who })
  }

  private forget(): void {
    this.game?.stop()
    this.ticket = undefined
    this.ctx.keep(null, this.code)
  }

  private show(stage: VisitStage): void {
    const now = JSON.stringify(stage)
    if (now === this.shown) return
    this.shown = now
    this.ctx.show(stage)
  }
}

/** What speaks against the picture. */
function endOf(problem: LookOnProblem | null): VisitEnd | null {
  if (problem === null) return null
  if (problem === 'sent-away') return 'sent-away'
  return problem === 'other-app' ? 'other-version' : 'no-game'
}
