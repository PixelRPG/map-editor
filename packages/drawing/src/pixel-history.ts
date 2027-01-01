import type { ChangedPixel, PixelChange } from './change.ts'
import type { Colour } from './colour.ts'
import { packedChange, type PackedChange, type PixelBox, unpackedChange } from './packed-change.ts'

/** So many edits of one person in one picture can be undone; what is older stays for good. */
export const MOST_UNDO = 200

/** How many pixels all edits of a copy may name together. Eight people with full pictures of 64x64 stay below. */
const MOST_PIXELS = 8_000_000

/** One edit of a picture. */
export interface PixelEdit {
  /** Its name, the same for everybody. What stands before the last `-` says whose it is. */
  readonly edit: string
  /** One more than the highest its maker knew of in this picture, see {@link PixelHistory.nextTurn}. */
  readonly turn: number
  readonly change: PixelChange
}

interface Place {
  readonly edit: string
  readonly turn: number
}

interface KnownEdit extends Place {
  isOn: boolean
  readonly colours: ReadonlyMap<string, Colour | null>
}

/** What shows where every edit is undone. */
interface Ground extends Place {
  readonly colour: Colour | null
}

interface Pixel {
  readonly x: number
  readonly y: number
  ground: Ground
  /** Lowest first, all above the ground. */
  readonly edits: KnownEdit[]
}

/** The history of one picture as it travels to somebody who joins. */
export interface PixelHistoryCopy {
  readonly ground: readonly (Place & { readonly pixels: PackedChange })[]
  readonly edits: readonly (Place & { readonly isOn: boolean; readonly pixels: PackedChange })[]
}

/** Below every edit: what the picture was before anybody changed it here. */
const FIRST: Place = { edit: '', turn: -1 }

const isAbove = (one: Place, other: Place): boolean =>
  one.turn === other.turn ? one.edit > other.edit : one.turn > other.turn

const authorOf = (edit: string): string => edit.slice(0, edit.lastIndexOf('-'))

/**
 * Who gave which pixel of one picture which colour. A pixel shows the highest
 * edit that is not undone, or what was there first. So two people who draw on
 * one picture both keep their pixels, and an undo takes back only one's own.
 *
 * The edits are in an order everybody works out alone: by `turn`, and by name
 * for two made in the same moment. All therefore end with the same picture,
 * whatever came first over the line.
 *
 * The columns may count from anywhere as long as everybody does the same: a
 * host whose pictures can get wider counts from the middle.
 */
export class PixelHistory {
  private readonly pixels = new Map<string, Pixel>()
  private readonly edits = new Map<string, KnownEdit>()
  private next = 0

  /** The turn of an edit made now. */
  get nextTurn(): number {
    return this.next
  }

  /** Whether the edit can still be undone or done again. */
  has(edit: string): boolean {
    return this.edits.has(edit)
  }

  /**
   * Take in an edit. `under` says what the picture shows where nobody has drawn
   * yet. Answers what is another colour now. The same edit twice counts once.
   */
  record({ edit, turn, change }: PixelEdit, under: (x: number, y: number) => Colour | null): PixelChange {
    if (this.edits.has(edit)) return { cells: [] }
    const known: KnownEdit = {
      edit,
      turn,
      isOn: true,
      colours: new Map(change.cells.map(([x, y, colour]) => [keyOf(x, y), colour])),
    }
    const touched = change.cells.map(([x, y]) => this.pixelAt(x, y, under))
    const changed = this.changedBy(change.cells, () => {
      this.edits.set(edit, known)
      for (const pixel of new Set(touched)) this.lay(known, pixel)
    })
    this.next = Math.max(this.next, turn + 1)
    this.settle(authorOf(edit))
    return changed
  }

  /** Undo an edit, or do it again. Answers what is another colour now. */
  switch(edit: string, isOn: boolean): PixelChange {
    const known = this.edits.get(edit)
    if (!known || known.isOn === isOn) return { cells: [] }
    return this.changedBy(this.cellsOf(known), () => {
      known.isOn = isOn
    })
  }

  /** Forget an edit that could not be stored, as if it had never been. */
  forget(edit: string): void {
    const known = this.edits.get(edit)
    if (!known) return
    this.edits.delete(edit)
    for (const [x, y] of this.cellsOf(known)) {
      const pixel = this.pixels.get(keyOf(x, y))
      pixel?.edits.splice(pixel.edits.indexOf(known), 1)
    }
  }

  /** The colour of every pixel somebody has changed. */
  shown(): PixelChange {
    return { cells: [...this.pixels.values()].map((pixel) => [pixel.x, pixel.y, shownBy(pixel)]) }
  }

  /** All that is known, as it is now. `null` when nobody has drawn. */
  copy(): PixelHistoryCopy | null {
    if (this.pixels.size === 0) return null
    const grounds = new Map<string, Place & { cells: ChangedPixel[] }>()
    for (const { x, y, ground } of this.pixels.values()) {
      const { edit, turn } = ground
      const alike = grounds.get(edit) ?? { edit, turn, cells: [] }
      grounds.set(edit, alike)
      alike.cells.push([x, y, ground.colour])
    }
    return {
      ground: [...grounds.values()].map(({ cells, ...place }) => ({ ...place, pixels: packedChange({ cells }) })),
      edits: [...this.edits.values()].map((known) => ({
        edit: known.edit,
        turn: known.turn,
        isOn: known.isOn,
        pixels: packedChange({ cells: this.cellsOf(known) }),
      })),
    }
  }

  /**
   * The history in a copy. It comes from somebody else: `null` when it is none, or not one of a picture in `box`.
   * `word` as in {@link unpackedChange}.
   */
  static of(copy: unknown, box: PixelBox, word?: string): PixelHistory | null {
    const { ground, edits } = (copy ?? {}) as { [K in keyof PixelHistoryCopy]?: unknown }
    if (!Array.isArray(ground) || !Array.isArray(edits)) return null
    const history = new PixelHistory()
    let room = MOST_PIXELS
    const read = (entry: unknown): (Place & { cells: readonly ChangedPixel[] }) | null => {
      const { edit, turn, pixels } = (entry ?? {}) as { [key: string]: unknown }
      const cells = unpackedChange(pixels, box, word)?.cells
      if (typeof edit !== 'string' || !Number.isSafeInteger(turn) || !cells) return null
      room -= cells.length
      return room < 0 ? null : { edit, turn: turn as number, cells }
    }
    for (const entry of ground) {
      const known = read(entry)
      if (!known) return null
      const { edit, turn, cells } = known
      for (const [x, y, colour] of cells) {
        history.pixels.set(keyOf(x, y), { x, y, ground: { edit, turn, colour }, edits: [] })
      }
      history.next = Math.max(history.next, turn + 1)
    }
    for (const entry of edits) {
      const known = read(entry)
      const isOn = (entry as { isOn?: unknown } | null)?.isOn
      if (!known || typeof isOn !== 'boolean') return null
      if (!known.cells.every(([x, y]) => history.pixels.has(keyOf(x, y)))) return null
      history.record({ edit: known.edit, turn: known.turn, change: { cells: known.cells } }, () => null)
      history.switch(known.edit, isOn)
    }
    return history
  }

  /** What `change` makes of the colours at `cells`. */
  private changedBy(cells: readonly ChangedPixel[], change: () => void): PixelChange {
    const colourAt = ([x, y]: ChangedPixel) => {
      return shownBy(this.pixels.get(keyOf(x, y)) as Pixel)
    }
    const before = cells.map(colourAt)
    change()
    return {
      cells: cells.flatMap((cell, at): ChangedPixel[] => {
        const now = colourAt(cell)
        return now === before[at] ? [] : [[cell[0], cell[1], now]]
      }),
    }
  }

  private pixelAt(x: number, y: number, under: (x: number, y: number) => Colour | null): Pixel {
    const key = keyOf(x, y)
    const pixel = this.pixels.get(key) ?? { x, y, ground: { ...FIRST, colour: under(x, y) }, edits: [] }
    this.pixels.set(key, pixel)
    return pixel
  }

  private lay(edit: KnownEdit, { ground, edits }: Pixel): void {
    if (!isAbove(edit, ground)) return
    const above = edits.findIndex((other) => isAbove(other, edit))
    edits.splice(above < 0 ? edits.length : above, 0, edit)
  }

  /** Where the edit still counts or can count again. */
  private cellsOf(edit: KnownEdit): ChangedPixel[] {
    return [...edit.colours].flatMap(([key, colour]): ChangedPixel[] => {
      const pixel = this.pixels.get(key)
      return pixel?.edits.includes(edit) ? [[pixel.x, pixel.y, colour]] : []
    })
  }

  /**
   * The oldest edits of one person stay for good. Everybody gets the edits and
   * undos of one person in the order they were made, so all settle the same
   * ones, and nobody undoes one that a friend has settled.
   */
  private settle(author: string): void {
    const own = [...this.edits.values()].filter(({ edit }) => authorOf(edit) === author)
    for (const old of own.slice(0, Math.max(0, own.length - MOST_UNDO))) {
      this.edits.delete(old.edit)
      for (const [x, y, colour] of this.cellsOf(old)) {
        const pixel = this.pixels.get(keyOf(x, y)) as Pixel
        const at = pixel.edits.indexOf(old)
        // What lies below can never be seen again.
        pixel.edits.splice(old.isOn ? 0 : at, old.isOn ? at + 1 : 1)
        if (old.isOn) pixel.ground = { edit: old.edit, turn: old.turn, colour }
      }
    }
  }
}

function shownBy({ x, y, ground, edits }: Pixel): Colour | null {
  const top = edits.findLast(({ isOn }) => isOn)
  return top ? (top.colours.get(keyOf(x, y)) ?? null) : ground.colour
}

const keyOf = (x: number, y: number): string => `${x},${y}`
