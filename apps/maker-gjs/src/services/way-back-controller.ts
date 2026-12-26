import type { DiscoveredService } from './lan-discovery-parse.ts'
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
  /** Whether a game nearby answers to this code, shown to everybody or not. */
  isNearby(code: string): boolean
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

/**
 * Keeps the way back for a guest whose session ended, over the end of the app
 * too: it belongs to the copy that is open, and says when the friend is there again.
 */
export class WayBackController {
  private _back: WayBack | null = null
  /** They know that the friend is there. */
  private _told = false
  private _quiet: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly host: WayBackHost,
    private readonly copies: SharedCopies,
    private readonly justLostMs = JUST_LOST_MS,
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

  /** The connection broke: somebody still nearby is no news for a moment. */
  lost(): void {
    this.release()
    this._quiet = setTimeout(() => {
      this._quiet = null
      this.look()
    }, this.justLostMs)
  }

  /** They are in: the next time counts anew. */
  connected(): void {
    this.release()
    this._told = false
  }

  /** The games nearby changed. */
  look(): void {
    const back = this._back
    if (!back || this._quiet) return
    if (!this.isShared(back)) {
      this._told = false
      return
    }
    if (this._told) return
    this._told = true
    this.host.sayShared(back, () => void this.goBack())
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
    const nearby = [...this.host.getNearby()]
    // Anybody can take the name of a friend, so the code goes first, also where it is not listed.
    const service =
      nearby.find(({ txt }) => txt.room === back.code) ??
      (this.host.isNearby(back.code) ? undefined : nearby.find((game) => leadsBack(back, game))) ??
      null
    return this.host.join(back, service, alone)
  }

  private isShared(back: WayBack): boolean {
    return this.host.isNearby(back.code) || [...this.host.getNearby()].some((game) => leadsBack(back, game))
  }
}
