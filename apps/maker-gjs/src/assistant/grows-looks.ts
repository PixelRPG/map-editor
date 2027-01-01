import { type ColourRamp, cutOut, type Drawing, nameOf, type Size, sizeOf, withColours } from '@pixelrpg/drawing'
import type { BuildingPlan, SheetBuildingColours } from '@pixelrpg/engine'

import type { Grows, TilesOfPicture } from '../services/growing-picture.ts'
import { looksBeside } from '../services/looks-beside.ts'
import type { Asked } from './asked.ts'
import { shown } from './building/faults.ts'
import { coloursNamed } from './drawing-steps.ts'
import { growsFields, partAsked } from './grows.ts'

/** A tile of a building that its paper does not show: a window, or one in another colour. */
export interface MoreTile {
  /** What it is for, the same for the next paper under that name: a map that shows it keeps its tile. */
  readonly key: string
  /** The tile of the paper it stands for, `null` for a window, which lies on one. */
  readonly like: number | null
  readonly drawing: Drawing
}

/** Windows and colours, in tiles numbered as on the paper; those of `more` go on behind them. */
export interface Looks extends Pick<BuildingPlan, 'windows'> {
  readonly colours?: readonly SheetBuildingColours[]
  readonly more: readonly MoreTile[]
}

/** What a field of `"grows"` may name: a paper with a window, and shades as "blue 3". */
export interface Around {
  readonly paper: (name: string) => Drawing | undefined
  readonly ramps: readonly ColourRamp[]
}

/** `"windows"` and `"colours"` of a building that is drawn on `paper`. */
export function looksAsked(call: Asked, paper: Drawing, size: TilesOfPicture, grows: Grows, around: Around): Looks {
  const asked = growsFields(call)
  const tile = { width: sizeOf(paper).width / size.columns, height: sizeOf(paper).height / size.rows }
  const first = size.columns * size.rows
  const pane = asked.has('windows') ? windowsAsked(asked, size, tile, grows, around) : undefined
  const begin = pane ? [{ key: 'window', like: null, drawing: pane.drawing }] : []
  const parts = asked.has('colours') ? partsAsked(asked, paper, size, tile, around) : []
  const more: MoreTile[] = [...begin]
  const colours = parts.map(({ id, name, drawn, tiles, others }) => {
    const names = [drawn, ...others.map((one) => one.name)]
    const beside = looksBeside({ id, name, names }, tiles, first + more.length)
    for (const { look, like } of beside.more) {
      const other = others[look]
      const key = `${id}/${other.name.toLowerCase()}/${like}`
      more.push({ key, like, drawing: tileOn(other.drawing, like, size, tile) })
    }
    return beside.colours
  })
  return {
    ...(pane && { windows: { tiles: [first], rows: pane.rows, ...(pane.among && { among: pane.among }) } }),
    ...(colours.length > 0 && { colours }),
    more,
  }
}

const tileOn = (paper: Drawing, at: number, { columns }: TilesOfPicture, { width, height }: Size): Drawing =>
  cutOut(paper, { column: (at % columns) * width, row: Math.floor(at / columns) * height, width, height })

function windowsAsked(asked: Asked, size: TilesOfPicture, tile: Size, { door }: Grows, { paper }: Around) {
  const windows = asked.within('windows', ['paper', 'row', 'column'])
  const name = windows.neededText('paper')
  const drawing = paper(name) ?? windows.refuse('paper', `is "${name}", and there is no such paper with one picture`)
  const { width, height } = sizeOf(drawing)
  if (width !== tile.width || height !== tile.height) {
    const wanted = `${tile.width}x${tile.height}`
    windows.refuse(
      'paper',
      `is "${name}" with ${width}x${height}. One window is one tile of ${wanted}, clear around it`,
    )
  }
  const rows = partAsked(windows, 'row', 'row', size.rows) ?? windows.refuse('row', 'is missing, as "row 2"')
  const columns = partAsked(windows, 'column', 'column', size.columns)
  // A window in the door would hide it.
  const isBesideDoor = door && rows.includes(door.y)
  const all = columns ?? Array.from({ length: size.columns }, (_, x) => x)
  const among = isBesideDoor ? all.filter((x) => x !== door.x) : columns
  if (among?.length === 0) windows.refuse('column', 'has only the door in it')
  return { drawing, rows, among }
}

interface PartOfPaper {
  readonly id: string
  readonly name: string
  /** What the colour on the paper is called. */
  readonly drawn: string
  /** Those of the paper that change with it. */
  readonly tiles: readonly number[]
  readonly others: readonly { readonly name: string; readonly drawing: Drawing }[]
}

const FORM = 'as {"roof": {"blue": {"r": "blue 2"}}}: letters of the paper and what they are then'

function partsAsked(asked: Asked, paper: Drawing, size: TilesOfPicture, tile: Size, { ramps }: Around): PartOfPaper[] {
  const wanted = asked.record('colours') ?? {}
  const colours = asked.within('colours', Object.keys(wanted))
  const seen = Array.from({ length: size.columns * size.rows }, (_, at) => lettersOf(tileOn(paper, at, size, tile)))
  const parts = colours.written().map((part): PartOfPaper => {
    const id = part.trim().toLowerCase()
    if (!/^[\p{L}\p{N}]+$/u.test(id)) colours.refuse(part, 'has to be one word, as "roof"')
    const looks = colours.within(part, Object.keys(colours.record(part) ?? {}))
    const all = looks.written().map((colour) => {
      const letters = coloursNamed(looks, ramps, colour)
      const strange = Object.keys(letters).find((letter) => !seen.some((some) => some.has(letter)))
      if (strange !== undefined) looks.refuse(colour, `changes ${shown(strange)}, and the paper has no such letter`)
      return { name: titled(colour), letters }
    })
    const others = all.filter(({ letters }) => Object.keys(letters).length > 0)
    if (others.length === 0) colours.refuse(part, `needs a colour, ${FORM}`)
    const changed = new Set(others.flatMap(({ letters }) => Object.keys(letters)))
    const drawn = all.find((one) => !others.includes(one))?.name ?? drawnName(paper, changed, others)
    return {
      ...{ id, name: titled(id), drawn },
      tiles: seen.flatMap((some, at) => ([...changed].some((letter) => some.has(letter)) ? [at] : [])),
      others: others.map(({ name, letters }) => ({ name, drawing: withColours(paper, letters) })),
    }
  })
  if (parts.length === 0) asked.refuse('colours', `is empty. Write it ${FORM}`)
  checkApart(asked, parts, size)
  return parts
}

/** Each part changes by itself, so a tile with two of them would need one for every pair. */
function checkApart(asked: Asked, parts: readonly PartOfPaper[], { columns }: TilesOfPicture): void {
  for (const [i, one] of parts.entries()) {
    for (const other of parts.slice(i + 1)) {
      const at = one.tiles.find((tile) => other.tiles.includes(tile))
      if (at === undefined) continue
      const where = `the tile at column ${at % columns} row ${Math.floor(at / columns)}`
      const why = `has ${one.id} and ${other.id} on ${where}. Let one end where the next tile begins, use other letters there, or make them one part`
      asked.refuse('colours', why)
    }
  }
}

const lettersOf = ({ rows }: Drawing): ReadonlySet<string> => new Set(rows.join(''))

const titled = (word: string) => word.trim().charAt(0).toUpperCase() + word.trim().slice(1).toLowerCase()

/** What most of the part looks like on the paper, where no other colour is called that. */
function drawnName(paper: Drawing, letters: ReadonlySet<string>, others: readonly { readonly name: string }[]): string {
  const counts = Map.groupBy(
    [...paper.rows.join('')].filter((letter) => letters.has(letter)),
    (letter) => nameOf(paper.colours[letter]),
  )
  const [[name]] = [...counts].toSorted(([, a], [, b]) => b.length - a.length)
  return others.some((one) => one.name === titled(name)) ? 'Drawn' : titled(name)
}
