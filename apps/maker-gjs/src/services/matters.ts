/** What the window can say something about. */
export enum Matter {
  /** The friends one is in a game with, and the line to them. */
  Session,
  /** Those who were in the last run and wait for the next one. */
  WhoWaits,
  /** A picture that did not load. */
  MissingPictures,
  /** A part of the game that did not open. */
  NotOpened,
  /** An empty map, and how it gets its ground. */
  EmptyMap,
  /** What to do with the thing in the hand. */
  ThingInHand,
  /** What a piece taken off the map brings along. */
  PieceInHand,
  /** A thing the eraser left where it is. */
  NotErased,
  /** Others that are called what somebody was called until now. */
  SameName,
  /** What somebody can build while friends play on: the ground, and nothing else yet. */
  BuildingInRun,
  /** Something has to wait until the game is stopped. */
  StopFirst,
  /** Who the friend is whose hero was tapped. */
  FriendOnMap,
  /** What the assistant proposes and nobody has answered. */
  Proposal,
}

/** When a message is over, besides {@link Matters.settle} and a newer one. */
export interface MatterLife {
  /** Asked each time something changed: is it settled by that? */
  isOver?(): boolean
  /** It is as true in another game as in this one. */
  outlivesGame?: boolean
}

interface Said<T> extends MatterLife {
  readonly toast: T
}

/**
 * Of one matter there is one message: a newer one takes the place of the older,
 * and it goes when the matter is settled or the game is another one.
 *
 * The newer one comes before the older goes: else one that waits behind them is up for a
 * moment and put back, and libadwaita 1.10 crashes if it is taken away soon after that.
 */
export class Matters<T> {
  private readonly said = new Map<Matter, Said<T>>()

  constructor(private readonly takeAway: (toast: T) => void) {}

  say(matter: Matter, show: () => T, life: MatterLife = {}): T {
    const older = this.said.get(matter)
    const toast = show()
    this.said.set(matter, { ...life, toast })
    if (older) this.takeAway(older.toast)
    return toast
  }

  settle(...matters: readonly Matter[]): void {
    for (const matter of matters) {
      const said = this.said.get(matter)
      this.said.delete(matter)
      if (said) this.takeAway(said.toast)
    }
  }

  /** Something changed: what is settled by that goes. */
  refresh(): void {
    for (const [matter, said] of [...this.said]) if (said.isOver?.()) this.settle(matter)
  }

  /** Another game is open, or none. */
  gameChanged(): void {
    for (const [matter, said] of [...this.said]) if (!said.outlivesGame) this.settle(matter)
  }

  /** The toast went by itself. */
  closed(toast: T): void {
    for (const [matter, said] of [...this.said]) if (said.toast === toast) this.said.delete(matter)
  }
}
