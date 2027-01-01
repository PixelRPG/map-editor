import {
  type Area,
  CLEAR,
  type Colour,
  type ColourRamp,
  type Colours,
  clearDrawing,
  cutOut,
  type Drawing,
  drawing,
  type Material,
  materialOf,
  mirrored,
  type Place,
  placesOf,
  shifted,
  type Size,
  sizeOf,
  turned,
  withBlock,
  withBody,
  withClumps,
  withColours,
  withDots,
  withLetters,
  withMirroredHalf,
  withPicture,
  withRows,
  withShadow,
} from '@pixelrpg/drawing'

import { Asked } from './asked.ts'
import { Refusal } from './tool.ts'
import { rowsAsWritten } from './written-rows.ts'

/** What the steps need to know of the game. */
export interface StepsAround {
  readonly ramps: readonly ColourRamp[]
  /** How large a new picture is when nothing says it. */
  readonly size: Size
  /** The picture somebody names, to copy from. */
  readonly pictureOf: (name: string) => Promise<Drawing>
}

/** Done in this order, whatever the order in the call: first the letters, then what is painted with them, then turns. */
export const STEP_KEYS = [
  'size',
  'rows',
  'left_half',
  'shapes',
  'block',
  'set_rows',
  'dots',
  'swap',
  'copy',
  'mirror',
  'turn',
  'move',
] as const

const PLACE = '"row 3 column 4"'
const AT = /^row (\d+) column (\d+)$/
const AREA = /^row (\d+)(?:-(\d+))? column (\d+)(?:-(\d+))?$/

/** One view after these steps; `last` is how it was, `null` for a new one. `colours` are the letters all views have. */
export async function afterSteps(
  last: Drawing | null,
  steps: Asked,
  colours: Colours,
  around: StepsAround,
): Promise<Drawing> {
  let now = withNewRows(last, colours, steps, around.size)
  for (const [i, shape] of (steps.list('shapes') ?? []).entries()) {
    now = withShape(now, shape, `${steps.nameOf('shapes')}[${i}]`, around.ramps)
  }
  if (steps.has('block')) {
    const block = new Asked(steps.value('block'), ['rows', 'at', 'clear'], steps.nameOf('block'))
    const rows = rowsAsWritten(block.texts('rows') ?? block.refuse('rows', 'is missing'))
    now = withBlock(now, placeAt(block, 'at'), rows, block.oneOf('clear', ['wipes', 'keeps']))
  }
  const rows = Object.entries(steps.table('set_rows') ?? {})
  if (rows.length > 0) {
    now = withRows(now, Object.fromEntries(rows.map(([row, text]) => [row, rowsAsWritten([text], Number(row))[0]])))
  }
  for (const [letter, places] of Object.entries((steps.value('dots') as object | undefined) ?? {})) {
    now = withDotsOf(now, letter, places, steps.nameOf(`dots.${letter}`))
  }
  if (steps.has('swap')) now = withLetters(now, steps.table('swap') ?? {})
  if (steps.has('copy')) {
    const copy = new Asked(steps.value('copy'), ['from', 'area', 'at'], steps.nameOf('copy'))
    const other = await around.pictureOf(copy.neededText('from'))
    now = withPicture(now, placeAt(copy, 'at'), copy.has('area') ? cutOut(other, areaIn(copy, 'area')) : other)
  }
  const way = steps.oneOf('mirror', ['sideways', 'upside-down'])
  if (way) now = mirrored(now, way)
  if (steps.has('turn')) now = turned(now, steps.number('turn'))
  if (steps.has('move')) {
    const move = new Asked(steps.value('move'), ['right', 'down', 'wraps'], steps.nameOf('move'))
    now = shifted(now, { right: move.number('right'), down: move.number('down'), wraps: move.flag('wraps') })
  }
  return now
}

const LARGEST = 128

/** The size somebody asks for, `null` for none. */
export function sizeIn(asked: Asked): Size | null {
  const text = asked.text('size')
  if (text === undefined) return null
  const [width, height] = (/^(\d+)x(\d+)$/.exec(text) ?? []).slice(1).map(Number)
  const isMeant = width > 0 && height > 0 && width <= LARGEST && height <= LARGEST
  return isMeant ? { width, height } : asked.refuse('size', `has to be "16x16" up to "${LARGEST}x${LARGEST}"`)
}

function withNewRows(last: Drawing | null, colours: Colours, steps: Asked, usual: Size): Drawing {
  const [rows, half] = [steps.texts('rows'), steps.texts('left_half')]
  if (rows && half) steps.refuse('left_half', 'cannot stand beside rows: send one of them')
  const known = { ...last?.colours, ...colours }
  const asked = sizeIn(steps)
  const size = last ? sizeOf(last) : (asked ?? (rows && sizeOfWholeTiles(rows, usual)) ?? usual)
  if (asked && (asked.width !== size.width || asked.height !== size.height)) {
    steps.refuse('size', `is for a new picture; this one is ${size.width}x${size.height}`)
  }
  if (rows) return drawing(rowsAsWritten(rows), known, size)
  if (half) return withMirroredHalf(drawing(rowsAsWritten(half), known, { ...size, width: size.width / 2 }))
  return last ? withColours(last, colours) : clearDrawing(size, colours)
}

/**
 * The size of a new picture nobody said the size of, by its rows. Only whole
 * tiles: a picture of 16x17 is one of 16x16 with a row too many.
 */
function sizeOfWholeTiles(rows: readonly string[], tile: Size): Size | undefined {
  const lengths = Map.groupBy(rowsAsWritten(rows), (row) => row.replaceAll(/\s/g, '').length)
  // The commonest: one row that is too short is told as such.
  const [[width] = [0]] = [...lengths].toSorted(([, a], [, b]) => b.length - a.length)
  const isWhole = (length: number, of: number) => length > 0 && length % of === 0 && length <= LARGEST
  return isWhole(width, tile.width) && isWhole(rows.length, tile.height) ? { width, height: rows.length } : undefined
}

const SHAPE_KEYS = ['material', 'body', 'clumps', 'flat', 'shadow', 'colour', 'fill']

function withShape(onto: Drawing, value: unknown, where: string, ramps: readonly ColourRamp[]): Drawing {
  const shape = new Asked(value, SHAPE_KEYS, where)
  const placesIn = (key: string) => (shape.texts(key) ?? []).map(placesOf)
  if (shape.has('shadow')) return withShadow(onto, placesIn('shadow').flat())
  if (shape.has('fill')) {
    const colour = colourNamed(shape.neededText('colour'), onto.colours, ramps)
    return withDots(onto, placesIn('fill').flat(), colour ?? shape.refuse('colour', NO_COLOUR))
  }
  const material = materialNamed(shape, ramps)
  if (shape.has('clumps')) return withClumps(onto, placesIn('clumps'), material)
  if (shape.has('flat')) return withBody(onto, placesIn('flat').flat(), material, true)
  if (shape.has('body')) return withBody(onto, placesIn('body').flat(), material)
  throw new Refusal(`${where} needs one of: body, clumps, flat, fill, shadow.`)
}

function materialNamed(shape: Asked, ramps: readonly ColourRamp[]): Material {
  const shades = shape.texts('material') ?? shape.refuse('material', 'is missing')
  if (shades.length > 1) return materialOf(shades)
  const ramp = ramps.find(({ name }) => name === shades[0])
  if (ramp) return materialOf(ramp.colours)
  const names = ramps.map(({ name }) => name).join(', ')
  return shape.refuse('material', `is "${shades[0]}". Take one of ${names}, or a list of 4 colours from dark to light`)
}

function withDotsOf(onto: Drawing, letter: string, places: unknown, where: string): Drawing {
  const texts = (typeof places === 'string' ? [places] : places) as unknown
  if (!Array.isArray(texts) || !texts.every((text) => typeof text === 'string')) {
    throw new Refusal(`${where} has to be places, as "row 5 column 3-6 9" or a list of them.`)
  }
  if (letter !== CLEAR && !Object.hasOwn(onto.colours, letter)) {
    throw new Refusal(
      `No colour belongs to "${letter}" in ${where}. There are: ${Object.keys(onto.colours).join(' ')}.`,
    )
  }
  const at = texts.flatMap((text) => placesOf(text.startsWith('dots') ? text : `dots ${text}`))
  // With the letter itself and not with its colour: two letters may have the same one.
  return at.reduce((now, place) => withBlock(now, place, [letter]), onto)
}

const NO_COLOUR = 'is no colour: write "#e0484f", a letter of the picture, or a shade of the game as "red 3"'
const SHADE = /^([a-z]+) ([1-5])$/

function colourNamed(text: string, letters: Colours, ramps: readonly ColourRamp[]): Colour | null {
  if (text.startsWith('#') && text.length > 1) return text
  if (Object.hasOwn(letters, text)) return letters[text]
  const [, name, step] = SHADE.exec(text) ?? []
  return ramps.find((ramp) => ramp.name === name)?.colours[Number(step) - 1] ?? null
}

/** The letters somebody gives a colour, in the field `key`. */
export function coloursNamed(asked: Asked, ramps: readonly ColourRamp[], key = 'colours'): Colours {
  return Object.fromEntries(
    Object.entries(asked.table(key) ?? {}).map(([letter, text]) => [
      letter,
      colourNamed(text, {}, ramps) ?? asked.refuse(`${key}.${letter}`, NO_COLOUR),
    ]),
  )
}

function placeAt(asked: Asked, key: string): Place {
  const [, row, column] = AT.exec(asked.neededText(key)) ?? []
  if (row === undefined) return asked.refuse(key, `has to be a place, as ${PLACE}`)
  return { row: Number(row), column: Number(column) }
}

function areaIn(asked: Asked, key: string): Area {
  const [, top, bottom = top, left, right = left] = AREA.exec(asked.neededText(key)) ?? []
  if (top === undefined) return asked.refuse(key, 'has to be an area, as "row 0-7 column 4-11"')
  const [row, column] = [Number(top), Number(left)]
  return { row, column, width: Number(right) - column + 1, height: Number(bottom) - row + 1 }
}
