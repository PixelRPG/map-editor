import type { DiscoveredService } from './lan-discovery-parse.ts'
import type { EndedBy } from '@pixelrpg/engine'
import type { SharedCopies } from './shared-copies.ts'
import { leadsBack, type WayBack } from './way-back.ts'

export type WayBackAnswer = 'back' | 'alone' | null

export interface WayBackHost {
  /** The project file of the open game. */
  getProjectPath(): string | null
  /** Neither in a session nor on the way into one. */
  isOnTheirOwn(): boolean
  /** The games nearby that are known right now. */
  getNearby(): Iterable<DiscoveredService>
  /** The game nearby that answers to this code, shown to everybody or not. */
  findByCode(code: string): DiscoveredService | null
  /** Whether somebody answers there. The network goes on telling of a laptop that was closed. */
  isAwake(game: DiscoveredService): Promise<boolean>
  /** Look for games nearby, or no longer. */
  setLooking(looking: boolean): void
  /** The way back is another one, or gone. */
  changed(): void
  /** Say that the friend shares the game again; `join` is the way there. */
  sayShared(back: WayBack, join: () => void): void
  ask(back: WayBack, isShared: boolean): Promise<WayBackAnswer>
  /**
   * `service`: where to knock, when it is known better than by the code.
   * `alone`: what else there is to do when nobody opens.
   */
  join(back: WayBack, service: DiscoveredService | null, alone?: () => void): Promise<unknown>
}

/** As long as the sentence stays up that says the connection broke; it has the same button. */
const JUST_LOST_MS = 11_000

/** Between two tries at a friend whose game is listed and who does not answer. */
const ASLEEP_MS = 5_000

/**
 * Keeps the way back for a guest whose session ended, over the end of the app
 * too: it belongs to the copy that is open, and says when the friend is there again.
 */
export class WayBackController {
  private _back: WayBack | null = null
  /** They know that the friend is there. */
  private _told = false
  private _isAsking = false
  private _quiet: ReturnType<typeof setTimeout> | null = null
  /**
   * The port of the share they were in. Each share has another one, also with
   * the same code, and the network goes on telling of the old one for seconds.
   */
  private _left: number | null = null
  /** The friend ended that one. */
  private _isOver = false

  constructor(
    private readonly host: WayBackHost,
    private readonly copies: SharedCopies,
    private readonly justLostMs = JUST_LOST_MS,
    private readonly asleepMs = ASLEEP_MS,
  ) {}

  /** `null` while there is nowhere to go back to. */
  get current(): WayBack | null {
    return this._back
  }

  /** Another game is open, or a session began or ended. */
  refresh(): void {
    const path = this.host.getProjectPath()
    const back = path && this.host.isOnTheirOwn() ? this.copies.wayBack(path) : null
    if (JSON.stringify(back) !== JSON.stringify(this._back)) {
      this._back = back
      this.host.setLooking(back !== null)
      this.host.changed()
    }
    this.look()
  }

  /** A broken connection leads back into the same share, but somebody still nearby is no news for a moment. */
  ended(by: 'me' | EndedBy): void {
    this._isOver = by === 'peer'
    if (by === 'me' || by === 'peer') return
    this._left = null
    this.lookLater(this.justLostMs)
  }

  /** They are in, by this port if it is known: the next time counts anew. */
  connected(port: number | null): void {
    this.release()
    this._left = port
    this._isOver = false
    this._told = false
  }

  /** The games nearby changed. */
  look(): void {
    const back = this._back
    if (!back || this._quiet) return
    const game = this.shared(back, this._left)
    if (!game) {
      this._told = false
      return
    }
    if (!this._told && !this._isAsking) void this.tell(back, game)
  }

  private async tell(back: WayBack, game: DiscoveredService): Promise<void> {
    this._isAsking = true
    const isAwake = await this.host.isAwake(game).catch(() => false)
    this._isAsking = false
    // Meanwhile they may be in, elsewhere, or the friend is gone for good.
    if (this._back !== back || this._quiet || this._told) return
    if (!isAwake) this.lookLater(this.asleepMs)
    else if (this.shared(back, this._left)?.port !== game.port) this.look()
    else {
      this._told = true
      this.host.sayShared(back, () => void this.goBack())
    }
  }

  private lookLater(ms: number): void {
    this.release()
    this._quiet = setTimeout(() => {
      this._quiet = null
      this.look()
    }, ms)
  }

  async goBack(): Promise<void> {
    if (this._back) await this.join(this._back)
  }

  /** A game was picked to go on with; `open` opens it. A copy of a friend's game may be meant as the way to the friend. */
  async pick(path: string, open: () => void): Promise<void> {
    const back = this.copies.wayBack(path)
    if (!back) return open()
    const isShared = this.isShared(back)
    if (back.alone && !isShared) return open()
    const alone = () => {
      this._told = this.isShared(back)
      this.copies.goAlone(path)
      open()
    }
    const answer = await this.host.ask(back, isShared)
    if (answer === 'alone') alone()
    else if (answer === 'back') await this.join(back, alone)
  }

  release(): void {
    if (this._quiet) clearTimeout(this._quiet)
    this._quiet = null
  }

  private join(back: WayBack, alone?: () => void): Promise<unknown> {
    const nearby = [...this.host.getNearby()].filter(({ port }) => port !== this.over)
    // Anybody can take the name of a friend, so the code goes first, also where it is not listed.
    const service =
      nearby.find(({ txt }) => txt.room === back.code) ??
      (this.isFound(back, this.over) ? undefined : nearby.find((game) => leadsBack(back, game))) ??
      null
    return this.host.join(back, service, alone)
  }

  /** The share that is no more, whatever the network says. */
  private get over(): number | null {
    return this._isOver ? this._left : null
  }

  private isFound(back: WayBack, except: number | null): boolean {
    return this.found(back, except) !== null
  }

  private found(back: WayBack, except: number | null): DiscoveredService | null {
    const game = this.host.findByCode(back.code)
    return game?.port === except ? null : game
  }

  /** `except`: the port of a share that does not count. */
  private isShared(back: WayBack, except = this.over): boolean {
    return this.shared(back, except) !== null
  }

  private shared(back: WayBack, except: number | null): DiscoveredService | null {
    const byName = () => [...this.host.getNearby()].find((game) => game.port !== except && leadsBack(back, game))
    return this.found(back, except) ?? byName() ?? null
  }
}
