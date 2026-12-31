import {
  BUILDING_KIND,
  CANNOT_KIND,
  type DeviceLine,
  JoinError,
  type JoinProblem,
  type LookOnProblem,
  SENT_AWAY_KIND,
} from '@pixelrpg/engine'
import {
  askWhereGameIs,
  comeBack,
  type DoorSign,
  joinProblemIn,
  Reach,
  RETURN_MS,
  sayGoodbyeLate,
} from '@pixelrpg/engine/line'

/** So often it is looked whether the picture is there, or something speaks against it. */
const LOOK_MS = 100
/** After so long the search gets a page of its own, with a way to stop. */
const LONG_MS = 15_000
/** The page answers, and yet no line comes about: after so many tries it is loaded anew. */
const TRIES_WITHOUT_LINE = 2
/** So long it is seen at least that a press did something. */
const MOMENT_MS = 600

/**
 * Why there is nothing to play, or not any more:
 *
 * - `left`: this player stopped
 * - `they-left`: whoever leads has stopped
 * - `sent-away`: whoever leads let this player go
 * - `no-game`: the game did not come whole, or cannot be shown here
 * - `elsewhere`: they went back to their place on another page of this browser
 */
export type VisitEnd = Exclude<JoinProblem, 'not-found'> | 'elsewhere' | 'left' | 'they-left' | 'sent-away' | 'no-game'

export type VisitStage =
  /** `sign`: who plays there and what, as soon as that is known. */
  | { readonly at: 'name'; readonly sign: DoorSign | null }
  /** Their place is still kept, and they say whether they want it. */
  | { readonly at: 'back' }
  /** `isWrong`: there is no game under the code they typed. `isMixedUp`: it has signs that are in no code. */
  | { readonly at: 'code'; readonly isWrong: boolean; readonly isMixedUp: boolean }
  | { readonly at: 'knocking' | 'coming' }
  /** `who` has to say Yes. */
  | { readonly at: 'asked'; readonly who: string | null }
  /** `looksOn`: every place is taken. */
  | { readonly at: 'playing'; readonly looksOn: boolean }
  /** They are out of reach, and we look for them. `hasPicture`: what was seen last stays there. */
  | {
      readonly at: 'searching'
      readonly who: string | null
      readonly hasPicture: boolean
      readonly isLong: boolean
    }
  /** They change the game, and the next run comes by itself. `isBroken`: the game of the run that is on does not open here. */
  | { readonly at: 'waiting'; readonly who: string | null; readonly isBroken: boolean }
  /** We look whether anybody is there. */
  | { readonly at: 'looking' }
  /** Nobody is, and the page goes on by itself when that changes. `wasLost`: they were in, and it may be the network. */
  | { readonly at: 'nobody'; readonly wasLost: boolean }
  /** `who`: what they are called there, where the end is about that. */
  | { readonly at: 'over'; readonly why: VisitEnd; readonly who?: string | null }

/** Somebody goes back to their place while the page is loaded anew. */
export interface Waiting {
  readonly name: string
  /** What they are called whom they wait for. */
  readonly who: string | null
  readonly isBuilding: boolean
}

/** The game, opened on this page. */
export interface VisitGame {
  /** Also once more, over another line. */
  playAlong(line: DeviceLine): VisitPicture
  /** Nothing is heard or fetched any more. Kept when the page may go (`endStream`). */
  stop(): Promise<void>
}

interface OpenedGame {
  readonly at: string
  readonly opening: Promise<VisitGame>
  /** `null` until it is open. */
  opened: VisitGame | null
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
    options: { name?: string; ticket?: string; onlyBack?: boolean; onWaiting?: () => void; signal?: AbortSignal },
  ): Promise<DeviceLine>
  /** Who plays behind the door with that code, and what. `null` = nobody says. */
  readSign(code: string): Promise<DoorSign | null>
  open(projectFile: string): Promise<VisitGame>
  show(stage: VisitStage): void
  /** What brings them back to their place without a question, also after the page was loaded anew. `null` = nothing waits. */
  keep(ticket: string | null, code: string | null): void
  /** Their place is on this page from now on, also when another one is still open. */
  takeOver(): void
  /** Whether it is on another page by now. */
  isElsewhere(): boolean
  /** Whether the app is there that this page came from. */
  isSomebodyThere(): Promise<boolean>
  /** Once, when it is. Returns how to stop waiting for that. */
  whenSomebodyIsThere(onThere: () => void): () => void
  /** The page from the beginning: another game may be played there by now. Only when somebody is there. */
  restart(): void
  /** The same for somebody who has a place: that page calls {@link GuestVisit.goOn} by itself. */
  restartWaiting(waiting: Waiting): void
}

export interface VisitTimes {
  /** By the clock on the wall. */
  readonly now?: () => number
  /** Between two tries to get back in. */
  readonly restMs?: number
  readonly momentMs?: number
}

/** Easily taken for one another, so no code has them (`sync/room-code.ts`). */
const IN_NO_CODE = /[01ol]/i

/** Only a page that is loaded anew gets on from there. */
const NEEDS_NEW_PAGE: ReadonlySet<VisitEnd> = new Set(['other-version', 'elsewhere'])

/** From the name to the last picture: what the page of somebody does who plays along from a browser. */
export class GuestVisit {
  private name = ''
  private ticket: string | undefined
  private callOff = new AbortController()
  private line: DeviceLine | null = null
  private game: OpenedGame | null = null
  /** The game was seen, and what was seen last still is. */
  private hasPicture = false
  private picture: VisitPicture | null = null
  /** The run came into sight over the line of now. */
  private isShown = false
  private timer: ReturnType<typeof setInterval> | null = null
  private stage: VisitStage | null = null
  private why: VisitEnd | null = null
  private isTyped = false
  /** They have a place there, or had one. */
  private wasIn = false
  /** A page has one canvas, and so one game. */
  private hasOpened = false
  /** Until then its music may still load, and WebKit can lock up when the page goes. */
  private closed: Promise<void> = Promise.resolve()
  /** They were in a run before, and may wait for the one after this when its game does not open. */
  private hasWaited = false
  private who: string | null = null
  private sign: DoorSign | null = null
  private stopWaiting: (() => void) | null = null
  private readonly now: () => number
  private readonly reach: Reach

  constructor(
    private readonly ctx: VisitContext,
    private code: string | null,
    ticket: string | null = null,
    private readonly times: VisitTimes = {},
  ) {
    this.ticket = ticket ?? undefined
    this.now = times.now ?? Date.now
    this.reach = new Reach(this.now)
  }

  /** `isKept`: the page was loaded anew in the middle of the run, and their place waits. */
  begin(isKept = false): void {
    this.wasIn = isKept
    if (isKept) this.reach.heard()
    this.show(isKept ? { at: 'back' } : this.nameStage)
    void this.lookAtSign()
  }

  /** Whether there is a line to the others. */
  get isInRun(): boolean {
    return this.line !== null
  }

  /** `name` may be empty: they do not say. Answers whether that was all, or the code is asked for first. */
  knock(name: string): boolean {
    this.name = name
    if (this.code === null) this.askForCode(false)
    else void this.comeIn(this.code)
    return this.code !== null
  }

  /** The page was loaded anew for somebody who has a place. Nobody has to press anything. */
  goOn({ name, who, isBuilding }: Waiting): void {
    Object.assign(this, { name, who, hasWaited: true, wasIn: true })
    this.ctx.takeOver()
    this.reach.heard()
    if (isBuilding) this.showWaiting()
    else this.showSearching()
    void this.search()
  }

  /** As it was typed, in groups or not. */
  enterCode(typed: string): void {
    this.sign = null
    this.code = typed.replace(/[^A-Za-z0-9]/g, '').toLowerCase()
    this.isTyped = true
    void this.comeIn(this.code)
  }

  /** Not any more: before somebody said Yes, or in the middle of the run. */
  async leave(): Promise<void> {
    if (this.why !== null) return
    const { line, code, ticket, reach } = this
    if (!this.wasIn) {
      this.callOff.abort()
      this.show(this.nameStage)
      return
    }
    const isUnheard = line === null || reach.isSilent
    this.end('left')
    await line?.leave()
    if (!isUnheard || code === null || ticket === undefined) return
    const { now, times } = this
    const join = () => this.ctx.join(code, { ticket, onlyBack: true })
    void sayGoodbyeLate(join, { until: reach.heardAt + RETURN_MS, now, restMs: times.restMs })
  }

  /** The button after the end: the same once more. Answers whether that is on this page, or a new one is loaded. */
  again(): boolean {
    const isFresh = this.why !== null && !NEEDS_NEW_PAGE.has(this.why) && !this.hasOpened
    const code = isFresh ? this.code : null
    if (code === null) void this.startAnew()
    else void this.comeIn(code)
    return code !== null
  }

  /** This page cannot show the game any more. A new one can, and goes on by itself. */
  async loadAnew(): Promise<void> {
    if (!this.wasIn || this.why !== null) {
      await this.startAnew()
      return
    }
    const { signal } = this.newWay()
    this.letGo()
    this.closeGame()
    if (!this.isAt('waiting', 'searching')) this.showSearching()
    const isThere = await this.ctx.isSomebodyThere()
    await this.closed
    if (signal.aborted) return
    const { name, who } = this
    if (isThere) this.ctx.restartWaiting({ name, who, isBuilding: this.isAt('waiting') })
    else void this.search()
  }

  private async startAnew(): Promise<void> {
    const { signal } = this.newWay()
    this.show({ at: 'looking' })
    const moment = new Promise((resolve) => setTimeout(resolve, this.times.momentMs ?? MOMENT_MS))
    const isThere = await this.ctx.isSomebodyThere()
    if (!isThere) await moment
    await this.closed
    if (signal.aborted) return
    if (isThere) this.ctx.restart()
    else this.nobody(false)
  }

  /** Whatever was tried before counts for nothing any more. */
  private newWay(): AbortController {
    this.callOff.abort()
    this.stopWaiting?.()
    this.stopWaiting = null
    this.callOff = new AbortController()
    return this.callOff
  }

  private async comeIn(code: string): Promise<void> {
    const { signal } = this.newWay()
    this.why = null
    this.ctx.takeOver()
    this.show({ at: 'knocking' })
    try {
      const line = await this.ctx.join(code, {
        name: this.name,
        ticket: this.ticket,
        onWaiting: () => !signal.aborted && this.isAsked(),
        signal,
      })
      this.cameIn(line, signal)
    } catch (error) {
      if (signal.aborted) return
      const problem = joinProblemIn(error)
      if (problem === 'not-found') this.askForCode(this.isTyped)
      else if (problem === 'no-answer' && !(await this.ctx.isSomebodyThere())) {
        if (!signal.aborted) this.nobody(false)
      } else if (!signal.aborted) this.end(problem, error instanceof JoinError ? error.by : null)
    }
  }

  /** Their place waits, so we go back there by ourselves, and nobody is asked anything. */
  private async search(): Promise<void> {
    const { code, ticket, now } = this
    const { signal } = this.newWay()
    if (code === null || ticket === undefined) {
      this.nobody(true)
      return
    }
    const since = now()
    let withoutLine = 0
    const tryIt = async () => {
      if (this.ctx.isElsewhere()) {
        // Or the two pages would take it from each other again and again.
        this.end('elsewhere')
        throw new JoinError('failed')
      }
      const isLong = now() - since > LONG_MS
      if (isLong || !this.isAt('waiting')) this.showSearching(isLong)
      try {
        return await this.ctx.join(code, { name: this.name, ticket, onlyBack: true, signal })
      } catch (error) {
        const problem = joinProblemIn(error)
        // Another door is there now, and it knows nothing of our place.
        if (problem === 'not-found') throw new JoinError('too-late', error)
        if (problem === 'no-answer' && this.hasOpened && (await this.ctx.isSomebodyThere())) withoutLine++
        throw error
      } finally {
        // A browser may open no line any more after its sleep. A new page can.
        if (withoutLine >= TRIES_WITHOUT_LINE && !signal.aborted) void this.loadAnew()
      }
    }
    try {
      const until = this.reach.heardAt + RETURN_MS
      this.cameIn(await comeBack(tryIt, { until, now, signal, restMs: this.times.restMs }), signal)
    } catch (error) {
      if (signal.aborted) return
      const problem = joinProblemIn(error)
      if (problem === 'no-answer' || problem === 'failed' || problem === 'not-found') this.nobody(true)
      else this.end(problem)
    }
  }

  private cameIn(line: DeviceLine, { aborted }: AbortSignal): void {
    if (aborted) void line.leave()
    else void this.isIn(line)
  }

  private async isIn(line: DeviceLine): Promise<void> {
    const { reach } = this
    this.line = line
    this.wasIn = true
    this.ticket = line.ticket ?? undefined
    this.who = line.otherName ?? this.who
    this.isShown = false
    this.ctx.keep(line.ticket, this.code)
    reach.begin()
    line.events.on('message', ({ kind }) => {
      if (this.line !== line) return
      reach.heard()
      if (kind === BUILDING_KIND) this.rest()
      // In a run it is the picture that says so.
      else if (kind === SENT_AWAY_KIND && !this.picture) {
        this.end('sent-away')
        void line.leave()
      }
    })
    line.events.on('fast-message', () => this.line === line && reach.heard())
    line.events.on('link-changed', ({ reconnecting }) => this.line === line && reach.link(reconnecting))
    line.events.on('ended', ({ by }) => {
      if (this.line !== line) return
      const why = endOf(this.picture?.problem ?? null) ?? (by === 'peer' ? 'they-left' : null)
      if (why) this.end(why)
      else this.lost()
    })
    this.timer = setInterval(() => this.look(line), LOOK_MS)
    try {
      await this.openGame(line)
    } catch (error) {
      console.error('[guest-visit] the game did not open:', error)
      if (this.line === line) this.cannotOpen(line)
    }
  }

  private async openGame(line: DeviceLine): Promise<void> {
    if (this.isAt('knocking', 'asked')) this.show({ at: 'coming' })
    // While they build, the answer waits for the next run.
    const at = await askWhereGameIs(line)
    if (this.line !== line) return
    if (at === null && !this.game) throw new Error('nobody says where the game is')
    if (at !== null && at !== this.game?.at) {
      if (this.hasOpened) {
        // They play another one by now.
        void this.loadAnew()
        return
      }
      this.show({ at: 'coming' })
      this.hasOpened = true
      this.game = { at, opening: this.ctx.open(at), opened: null }
    }
    const { game } = this
    if (!game) return
    const opened = await game.opening
    // Stopped while it was opened.
    if (this.game !== game) this.closed = opened.stop()
    else game.opened = opened
    // Lost meanwhile: the next line finds it open.
    if (this.line === line && this.game === game) this.picture = opened.playAlong(line)
  }

  /** They have gone back to building. */
  private rest(): void {
    this.hasWaited = true
    this.showWaiting()
    // Where a game was opened the next one needs a new page.
    if (this.hasOpened) void this.loadAnew()
  }

  /** Whoever was in before can wait until it is mended. */
  private cannotOpen(line: DeviceLine): void {
    if (this.hasWaited) {
      this.closeGame()
      line.send({ kind: CANNOT_KIND })
      this.showWaiting(true)
      return
    }
    this.end('no-game')
    void line.leave()
  }

  private look(line: DeviceLine): void {
    const { picture } = this
    const why = endOf(picture?.problem ?? null)
    const reach = this.reach.look()
    if (why === 'no-game') this.cannotOpen(line)
    else if (why) {
      this.end(why)
      void line.leave()
    } else if (reach === 'gone') this.lost()
    else if (reach === 'woke') void askWhereGameIs(line)
    else if (reach === 'silent') {
      this.isShown = false
      if (picture) this.showSearching()
    } else if (picture && (picture.isLooking || this.isShown)) {
      this.isShown = this.hasPicture = true
      this.show({ at: 'playing', looksOn: picture.plays === null })
    }
  }

  private lost(): void {
    this.letGo()
    void this.search()
  }

  /** Nothing comes over this line any more. Without a goodbye: the place waits. */
  private letGo(): void {
    const { line } = this
    this.stopLooking()
    this.line = null
    line?.drop()
  }

  private stopLooking(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.picture = null
    this.isShown = false
  }

  private closeGame(): void {
    if (this.game?.opened) this.closed = this.game.opened.stop()
    this.game = null
    this.picture = null
    this.hasPicture = false
  }

  private end(why: VisitEnd, who: string | null = null): void {
    this.newWay()
    this.why = why
    this.forget()
    this.show(who === null ? { at: 'over', why } : { at: 'over', why, who })
  }

  private nobody(wasLost: boolean): void {
    this.newWay()
    this.forget()
    this.show({ at: 'nobody', wasLost })
    this.stopWaiting = this.ctx.whenSomebodyIsThere(() => void this.closed.then(() => this.ctx.restart()))
  }

  private forget(): void {
    this.stopLooking()
    this.closeGame()
    this.line = null
    this.ticket = undefined
    this.wasIn = false
    this.ctx.keep(null, this.code)
  }

  private askForCode(isWrong: boolean): void {
    this.show({ at: 'code', isWrong, isMixedUp: isWrong && IN_NO_CODE.test(this.code ?? '') })
  }

  /** Whoever is asked about has no place there, or not any more. */
  private isAsked(): void {
    this.wasIn = false
    this.show(this.askedStage)
    void this.lookAtSign()
  }

  /** Who is there stands on the door for whoever has the code, and not on the page: that everybody gets. */
  private async lookAtSign(): Promise<void> {
    const { code } = this
    if (this.sign || code === null) return
    const sign = await this.ctx.readSign(code)
    if (code !== this.code) return
    this.sign = sign
    if (this.isAt('name')) this.show(this.nameStage)
    else if (this.isAt('asked')) this.show(this.askedStage)
  }

  private get nameStage(): VisitStage {
    return { at: 'name', sign: this.sign }
  }

  private get askedStage(): VisitStage {
    return { at: 'asked', who: this.sign?.who ?? null }
  }

  private showWaiting(isBroken = false): void {
    this.show({ at: 'waiting', who: this.who, isBroken })
  }

  private showSearching(isLong = false): void {
    this.show({ at: 'searching', who: this.who, hasPicture: this.hasPicture, isLong })
  }

  private isAt(...stages: VisitStage['at'][]): boolean {
    return this.stage !== null && stages.includes(this.stage.at)
  }

  private show(stage: VisitStage): void {
    if (JSON.stringify(stage) === JSON.stringify(this.stage)) return
    this.stage = stage
    this.ctx.show(stage)
  }
}

/** What speaks against the picture. */
function endOf(problem: LookOnProblem | null): VisitEnd | null {
  if (problem === null) return null
  if (problem === 'sent-away') return 'sent-away'
  return problem === 'other-app' ? 'other-version' : 'no-game'
}
