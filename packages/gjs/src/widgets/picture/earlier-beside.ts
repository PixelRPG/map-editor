import { type Area, changeBetween, type Picture, withChange } from '@pixelrpg/drawing'

import { signalsOf } from '../../utils/discard.ts'
import type { EarlierRow } from './earlier-row.ts'
import type { PageHost } from './proposal-beside.ts'

/** How the pictures on the page used to be at one time. */
export interface EarlierVersion {
  readonly id: string
  /** When that was, in the words of the person: "Yesterday". */
  readonly name: string
  /** One for each of them, in their order. */
  readonly pictures: readonly Picture[]
}

/** Where the earlier versions of the pictures come from. */
export interface EarlierSource {
  /** Whether it is worth asking. Asked often, so it has to be cheap. */
  isThere(): boolean
  /** Those that differ from each other, the newest first. */
  read(): readonly EarlierVersion[]
  /** The pictures are as in that version again, in one step, also those that belong to them and are not on the page. Answers how they were a moment ago, `null` when it could not be done. */
  take(id: string): EarlierVersion | null
}

/** What the earlier versions need of the page. */
export interface EarlierHost extends PageHost {
  /** Another one of the pictures is to be seen. */
  goTo(at: number): void
  /** The button for them is there from now on. */
  offer(): void
  /** They are beside the picture now, or not any more. */
  opened(isOpen: boolean): void
}

const isSame = (one: Picture, other: Picture): boolean => changeBetween(one, other).cells.length === 0

/** What a picture used to look like, beside the one somebody draws on: lays one on the paper, and takes all of it or a part. */
export class EarlierBeside {
  private versions: readonly EarlierVersion[] = []
  private chosen: EarlierVersion | null = null
  private isOpen = false
  private isOffered = false
  /** The pictures change by what is taken just now, which is no step somebody did. */
  private isTaking = false

  constructor(
    private readonly row: EarlierRow,
    private readonly source: EarlierSource,
    private readonly host: EarlierHost,
  ) {
    const signals = signalsOf(row)
    signals.connect(row, 'chosen', (_row: EarlierRow, id: string) => this.choose(id))
    signals.connect(row, 'take', () => this.take())
    signals.connect(row, 'close', () => this.close())
    this.offer()
  }

  /** How the picture would look with the chosen one in it, `null` while none lies on the paper. */
  get seen(): Picture | null {
    const then = this.chosen?.pictures[this.host.at()]
    if (!then) return null
    const part = this.host.part()
    return part ? this.withPart(then, part) : then
  }

  open(): void {
    if (this.isOpen) return
    this.host.finishStroke()
    this.versions = this.source.read()
    this.isOpen = true
    this.host.opened(true)
    this.row.set_visible(true)
    this.show()
    this.row.focusCard()
  }

  /** Answers whether they were there. */
  close(): boolean {
    if (!this.isOpen) return false
    this.putAway()
    this.isOpen = false
    this.versions = []
    this.row.set_visible(false)
    this.host.opened(false)
    return true
  }

  /** The person's own picture is on the paper again. Answers whether it was not. */
  putAway(): boolean {
    if (!this.chosen) return false
    this.chosen = null
    this.row.setChosen(null)
    this.host.showPicture()
    return true
  }

  /** The picture is another one, by a stroke, an undo or a friend, or another one of them is on the page. */
  pictureChanged(): void {
    if (this.isTaking) return
    this.offer()
    this.putAway()
    if (this.isOpen) this.show()
  }

  /** A part was marked, or is not any more. */
  partChanged(): void {
    if (!this.isOpen) return
    const { seen, host } = this
    const isPart = host.part() !== null
    const canTake = !!this.chosen && !!seen && (!isPart || !isSame(seen, this.picture))
    this.row.setTake({ isPart, canTake })
  }

  private get picture(): Picture {
    return this.host.pictures()[this.host.at()]
  }

  private offer(): void {
    if (this.isOffered || !this.source.isThere()) return
    this.isOffered = true
    this.host.offer()
  }

  /** Without those that look as the pictures do now. */
  private show(): void {
    const { host } = this
    const pictures = host.pictures()
    const at = host.at()
    const below = host.below()
    const others = this.versions.filter((version) => version.pictures.some((then, one) => !isSame(pictures[one], then)))
    this.row.setCards(others.map(({ id, name, pictures: then }) => ({ id, name, picture: then[at], below })))
    this.partChanged()
  }

  private choose(id: string): void {
    const { host } = this
    const version = this.versions.find((one) => one.id === id) ?? null
    const pictures = host.pictures()
    const differs = (at: number) => !!version && !isSame(pictures[at], version.pictures[at])
    // Of a figure only the back may have been different, and here one would see nothing.
    if (version && !host.part() && !differs(host.at())) {
      host.goTo([...pictures.keys()].find(differs) ?? host.at())
      this.row.setChosen(id)
      this.row.focusCard()
    }
    this.chosen = version
    host.showPicture()
  }

  private take(): void {
    const { host, chosen, seen } = this
    if (!chosen || !seen) return
    const isPart = host.part() !== null
    const { isInHand } = this.row
    this.isTaking = true
    host.finish()
    const left = isPart ? null : this.source.take(chosen.id)
    const isDone = isPart ? host.put(seen) : left !== null
    if (isDone) host.readAgain()
    this.isTaking = false
    if (!isDone) return
    if (left) this.versions = [left, ...this.versions.filter(({ id }) => id !== left.id)]
    this.chosen = null
    host.stepDone()
    // By keys one goes on to the next of them.
    if (isInHand) this.row.focusCard()
  }

  private withPart(then: Picture, { row, column, width, height }: Area): Picture {
    const isInside = (x: number, y: number) => x >= column && y >= row && x < column + width && y < row + height
    const { cells } = changeBetween(this.picture, then)
    return withChange(this.picture, { cells: cells.filter(([x, y]) => isInside(x, y)) })
  }
}
