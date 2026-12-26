/** A page of the app, down to what is open on it. */
export interface FindPlace {
  readonly view: string
  /** The map, or the thing of the library; absent where the page is all there is to say. */
  readonly id?: string
}

/** How deep one can search on from what was found. */
const MAX_WAYS = 20

interface Way<Origin> {
  readonly from: Origin
  readonly to: FindPlace
  /** The page is there. Until then the old one still shows, or a map loads. */
  hasArrived: boolean
}

/**
 * The way back from what "Find" led to. It holds as long as the person is
 * still there: whoever goes on by themselves came from somewhere else.
 */
export class FindReturn<Origin> {
  private readonly _ways: Way<Origin>[] = []

  constructor(private readonly _here: () => FindPlace | null) {}

  /** Call it before the page changes. */
  goes(from: Origin, to: FindPlace): void {
    this._ways.push({ from, to, hasArrived: false })
    if (this._ways.length > MAX_WAYS) this._ways.shift()
  }

  /** The page that is open changed. */
  moved(): void {
    const way = this._ways.at(-1)
    if (!way) return
    if (this._isAt(way.to)) way.hasArrived = true
    else if (way.hasArrived) this.forget()
  }

  /** Whether a back leads to where the person searched. */
  get isOpen(): boolean {
    this.moved()
    return this._ways.at(-1)?.hasArrived === true
  }

  /** Whether a way back is left, also while the page it begins on is still coming. */
  get hasWay(): boolean {
    this.moved()
    return this._ways.length > 0
  }

  /** Where the person searched, once; `null` when a back is only a back. */
  take(): Origin | null {
    if (!this.isOpen) return null
    const way = this._ways.pop()
    const next = this._ways.at(-1)
    // On the way there other pages may show for a moment.
    if (next) next.hasArrived = false
    return way?.from ?? null
  }

  forget(): void {
    this._ways.length = 0
  }

  private _isAt({ view, id }: FindPlace): boolean {
    const here = this._here()
    return here?.view === view && (id === undefined || here.id === id)
  }
}
