import {
  changeBetween,
  type ChangedPixel,
  colourAt,
  DRAWN_WAYS,
  type DrawnFigure,
  type DrawnSide,
  type DrawnWay,
  emptyPicture,
  figurePictures,
  inOneChange,
  isClear,
  partOf,
  type Picture,
  type PictureInGame,
  type PixelChange,
  sidePictures,
  type Size,
  STEPS,
  WAYS,
  withChange,
  withLaidOn,
} from '@pixelrpg/drawing'

import { LARGEST_DRAWING } from './drawing-sizes.ts'

const NOTHING: PixelChange = { cells: [] }
/** What marks a pixel somebody drew or wiped on a step. */
const MARK = '#000000'
/** Below each other for each side: standing, and for each step what was drawn and where. */
const ROWS = 5

/** What somebody can take back on one picture. */
interface Versions<T> {
  readonly before: T[]
  now: T
  readonly after: T[]
}

interface Side {
  readonly standing: Versions<Picture>
  readonly own: readonly [Versions<PixelChange>, Versions<PixelChange>]
}

/**
 * A figure on its way into the game, as the drawing page works on it: each
 * picture has steps of its own to take back, and the two of a walk follow the
 * one that stands.
 */
export class FigureDraft {
  private readonly sides: Readonly<Record<DrawnWay, Side>>
  private readonly listeners = new Set<() => void>()

  constructor(
    readonly size: Size,
    saved?: DrawnFigure,
  ) {
    const sideOf = (way: DrawnWay): Side => {
      const { standing = emptyPicture(size), own = [NOTHING, NOTHING] } = saved?.[way] ?? {}
      return { standing: versions(standing), own: [versions(orNothing(own[0])), versions(orNothing(own[1]))] }
    }
    this.sides = { down: sideOf('down'), left: sideOf('left'), up: sideOf('up') }
  }

  get figure(): DrawnFigure {
    const { down, left, up } = this.sides
    return { down: drawnOf(down), left: drawnOf(left), up: drawnOf(up) }
  }

  /** The twelve pictures of its sheet, `null` while nothing is drawn. */
  get pictures(): Picture[] | null {
    return figurePictures(this.figure)
  }

  /** The three pictures of this side as the game will show them; none while nothing is drawn. */
  shown(way: DrawnWay): readonly Picture[] {
    const first = WAYS.indexOf(way) * STEPS
    return this.pictures?.slice(first, first + STEPS) ?? []
  }

  /** One picture for the page: `at` is 0 for standing, then the steps. */
  paper(way: DrawnWay, at: number): PictureInGame {
    const { standing, own } = this.sides[way]
    const read = () => sidePictures(drawnOf(this.sides[way]))[at]
    if (at === 0) return this.game(standing, read, (now, change) => withChange(now, change))
    return this.game(own[at - 1], read, (now, change) => {
      // Whoever empties a step gets the one that is made for them, not a hole in the walk.
      return isClear(withChange(read(), change)) ? NOTHING : inOneChange(now, change)
    })
  }

  /** Tells of each stroke, also one that was taken back, until the answer is called. */
  follow(changed: () => void): () => void {
    this.listeners.add(changed)
    return () => this.listeners.delete(changed)
  }

  private game<T>(kept: Versions<T>, read: () => Picture, after: (now: T, change: PixelChange) => T): PictureInGame {
    const go = (from: T[], to: T[]) => {
      if (from.length === 0) return false
      to.push(kept.now)
      kept.now = from.pop() as T
      this.tell()
      return true
    }
    return {
      read,
      change: (change) => {
        const next = after(kept.now, change)
        if (next === kept.now) return false
        kept.before.push(kept.now)
        kept.after.length = 0
        kept.now = next
        this.tell()
        return true
      },
      undo: () => go(kept.before, kept.after),
      redo: () => go(kept.after, kept.before),
      get canUndo() {
        return kept.before.length > 0
      },
      get canRedo() {
        return kept.after.length > 0
      },
    }
  }

  private tell(): void {
    for (const changed of [...this.listeners]) changed()
  }
}

const orNothing = (change: PixelChange): PixelChange => (change.cells.length > 0 ? change : NOTHING)
const versions = <T>(now: T): Versions<T> => ({ before: [], now, after: [] })
const drawnOf = ({ standing, own }: Side): DrawnSide => ({ standing: standing.now, own: [own[0].now, own[1].now] })

/** All that was drawn as one picture, to be kept as a file. A step says apart what was drawn on it and where, for a wiped pixel has no colour. */
export function pageOfFigure(figure: DrawnFigure): Picture {
  const size = figure.down.standing
  const { width, height } = size
  const laid = DRAWN_WAYS.flatMap((way, column) => {
    const { standing, own = [NOTHING, NOTHING] } = figure[way]
    const steps = own.flatMap(({ cells }) => [
      withChange(emptyPicture(size), { cells }),
      withChange(emptyPicture(size), { cells: cells.map(([x, y]): ChangedPixel => [x, y, MARK]) }),
    ])
    return [standing, ...steps].map((picture, row) => ({
      picture,
      place: { row: row * height, column: column * width },
    }))
  })
  return withLaidOn(emptyPicture({ width: DRAWN_WAYS.length * width, height: ROWS * height }), laid)
}

/** The way back; `null` for a picture that is no such page. */
export function figureOfPage(page: Picture): DrawnFigure | null {
  const [width, height] = [page.width / DRAWN_WAYS.length, page.height / ROWS]
  if (!Number.isInteger(width) || !Number.isInteger(height) || Math.max(width, height) > LARGEST_DRAWING) return null
  const sideOf = (way: DrawnWay): DrawnSide => {
    const part = (row: number) => {
      const place = { row: row * height, column: DRAWN_WAYS.indexOf(way) * width }
      return partOf(page, place, { width, height })
    }
    const ownOf = (row: number): PixelChange => {
      const [drawn, marks] = [part(row), part(row + 1)]
      const touched = changeBetween(emptyPicture({ width, height }), marks).cells
      return { cells: touched.map(([x, y]) => [x, y, colourAt(drawn, x, y)]) }
    }
    return { standing: withChange(part(0), NOTHING), own: [ownOf(1), ownOf(3)] }
  }
  return { down: sideOf('down'), left: sideOf('left'), up: sideOf('up') }
}
