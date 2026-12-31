import {
  CLEAR,
  type Drawing,
  enlarged,
  legendLines,
  lightnessOf,
  type Picture,
  pictureOf,
  type Remark,
  remarksOn,
  remarksOnTop,
  scaledUp,
  seamRemarks,
  sideBySide,
  sizeOf,
  tiled,
  walkRemarks,
  withLaidOn,
  withRulers,
} from '@pixelrpg/drawing'

import { type Facing, pointsOf } from '@pixelrpg/engine'

import type { NamedPicture } from './picture-names.ts'
import type { Pictures } from './tool.ts'

/** The longest side of a picture for a model that wants small ones, and for one that takes all. */
const LONGEST = { none: 0, small: 512, full: 1024 } as const
/** With more views than these the letters of all would be longer than anybody reads. */
const MOST_IN_LETTERS = 4

/** How many hints one answer gives for a picture: more are read by nobody. */
const MOST_HINTS = 3

/** A view, and what lies underneath it, in the same letters. */
export interface Seen extends NamedPicture {
  readonly under?: Drawing
  /** How it was before the last change; `null` for a new one. Without it there was no change, and all hints are told. */
  readonly before?: Drawing | null
}

/** The letters of these pictures with their colours and hints; of many only what there is to say. */
export function inWords(views: readonly Seen[], hero: Drawing | null): string {
  if (views.length > MOST_IN_LETTERS) return views.map((view) => shortly(view)).join('\n')
  const isOneLegend = views.length > 1 && views.every(({ drawing }) => isPartOf(drawing, views[0].drawing))
  const told = views.map((view) => {
    const { name, drawing, under } = view
    const { width, height } = sizeOf(drawing)
    return [
      `${name}, ${width}x${height}${under ? ', to the right what lies underneath' : ''}`,
      withRulers(drawing, under),
      ...(isOneLegend ? [] : [legendWords([view])]),
      ...sizeWords(drawing, hero),
      ...pointWords(view),
      ...hintWords(view),
    ].join('\n')
  })
  return [...told, ...(isOneLegend ? [`The colours of all of them: ${legendWords(views)}`] : [])].join('\n\n')
}

/** Whether every letter means the same in both. */
const isPartOf = ({ colours }: Drawing, other: Drawing) =>
  Object.entries(colours).every(([letter, colour]) => other.colours[letter] === colour)

/** The colours these pictures use, and those that are only underneath. */
function legendWords(views: readonly Seen[]): string {
  const usedIn = (drawings: readonly Drawing[]) => {
    const colours = Object.assign({}, ...drawings.map((drawing) => drawing.colours))
    return legendLines({ rows: drawings.flatMap(({ rows }) => rows), colours }).filter((line) => !line.endsWith(' 0'))
  }
  const used = usedIn(views.map(({ drawing }) => drawing))
  const letters = new Set(used.map((line) => line[0]))
  const below = usedIn(views.flatMap(({ under }) => under ?? [])).filter((line) => !letters.has(line[0]))
  return [
    used.join(' · ') || 'nothing is drawn yet.',
    ...(below.length > 0 ? [`Only underneath: ${below.join(' · ')}`] : []),
  ].join('\n')
}

/** What may be wrong with it: after a change only what that one brought. */
function hintWords({ drawing, under, before }: Seen): string[] {
  const all = remarksOn(drawing)
  const top = under ? remarksOnTop(drawing, under) : []
  const known = before && under && isSameSize(before, under) ? remarksOnTop(before, under) : []
  const hints = [
    ...top.filter(({ text }) => !known.some((other) => other.text === text)),
    ...(before ? remarksOn(drawing, before) : all),
  ]
  const isMore = hints.length > MOST_HINTS || countOf([...top, ...all]) > countOf(hints)
  return [...hintsOf(hints.slice(0, MOST_HINTS)), ...(isMore ? ['look_at_pictures tells all hints there are.'] : [])]
}

/** How many things are said: one remark may name several places. */
const countOf = (remarks: readonly Remark[]) => remarks.reduce((sum, { places }) => sum + Math.max(1, places.length), 0)

const isSameSize = (one: Drawing, other: Drawing) =>
  sizeOf(one).width === sizeOf(other).width && sizeOf(one).height === sizeOf(other).height

/** Whether it fits to itself. */
export function seamWords({ name, drawing }: NamedPicture): string {
  return hintsOf(seamRemarks(drawing))[0] ?? `${name} side by side with itself shows no seam.`
}

const shortly = ({ name, drawing }: Seen) =>
  [`${name}: ${boxWords(drawing) ?? 'empty'}`, ...remarksOn(drawing).map(({ text }) => `  ${text}`)].join('\n')

export function hintsOf(remarks: readonly Remark[]): string[] {
  return remarks.length > 0
    ? [`Maybe look again, if it is not meant so: ${remarks.map(({ text }) => text).join(' ')}`]
    : []
}

function sizeWords(drawing: Drawing, hero: Drawing | null): string[] {
  const [own, of] = [boxWords(drawing), hero && boxWords(hero)]
  return own && of ? [`What is drawn is ${own}. To compare, the hero of the game: ${of}.`] : []
}

/** `down` of a figure, or `down-1` of its walk. */
const WAY = /(?:^|\/)(up|down|left|right)(?:-\d)?$/

/**
 * Where the engine sees head, hand and feet of a figure, for a sword and a hat
 * go there. It asks the picture each time, so whoever finds the hand in a wrong
 * place draws the arm more clearly.
 */
function pointWords({ name, drawing, under }: Seen): string[] {
  const facing = WAY.exec(name)?.[1] as Facing | undefined
  if (!facing) return []
  const { data, width, height } = pictureOf(under ?? drawing)
  const points = pointsOf({ words: new Uint32Array(data.buffer), width }, { x: 0, y: 0, width, height }, facing)
  if (!points) return []
  const { head, hand, feet, headWidth, isHandBehind } = points
  const [from, to] = [head.x - headWidth / 2, head.x + headWidth / 2 - 1]
  // The points lie on the edges between pixels; a hand on the right ends where the next pixel begins.
  const column = facing === 'up' || facing === 'right' ? hand.x - 1 : hand.x
  return [
    `As a figure${under ? ' underneath' : ''}: head from row ${head.y}, column ${from}-${to}; ` +
      `hand at row ${Math.floor(hand.y)}, column ${column}${isHandBehind ? ', behind the body' : ''}; feet on row ${feet.y - 1}.`,
  ]
}

/** How much of the picture is used. */
function boxWords({ rows }: Drawing): string | null {
  const drawn = rows.flatMap((row, y) => [...row].flatMap((letter, x) => (letter === CLEAR ? [] : [{ x, y }])))
  if (drawn.length === 0) return null
  const [xs, ys] = [drawn.map(({ x }) => x), drawn.map(({ y }) => y)]
  return `${Math.max(...xs) - Math.min(...xs) + 1} wide, ${Math.max(...ys) - Math.min(...ys) + 1} high`
}

/** How well a picture is seen on the ground, for whoever cannot look. */
export function contrastWords(drawing: Drawing, ground: Drawing): string {
  const lightness = (of: Drawing) => {
    const letters = [...of.rows.join('')].filter((letter) => letter !== CLEAR)
    return letters.reduce((sum, letter) => sum + lightnessOf(of.colours[letter]), 0) / Math.max(1, letters.length)
  }
  const by = Math.round(lightness(drawing) - lightness(ground))
  if (Math.abs(by) < 15)
    return `On the ground of the game it is hard to see: about as light (${by} of 255), so only colour and outline tell it apart.`
  return `On the ground of the game it is easy to see: ${by > 0 ? 'lighter' : 'darker'} by ${Math.abs(by)} of 255.`
}

/** So many pixels the body of a figure goes up and down or aside from one step to the next. */
const SHIFTS = [0, -1, 1, -2, 2].flatMap((down) => [0, -1, 1].map((right) => ({ down, right })))

/** Where two pictures of one size differ, and whether one is mostly the other one moved. */
export function differenceWords(one: NamedPicture, other: NamedPicture): string {
  const colourAt = ({ rows, colours }: Drawing, row: number, column: number) => colours[rows[row]?.[column]] ?? ''
  const differing = ({ down, right }: { down: number; right: number }) =>
    other.drawing.rows.map((line, row) =>
      [...line].flatMap((_, column) =>
        colourAt(one.drawing, row - down, column - right) === colourAt(other.drawing, row, column) ? [] : [column],
      ),
    )
  const count = (rows: readonly number[][]) => rows.reduce((sum, { length }) => sum + length, 0)
  const all = SHIFTS.map((shift) => ({ shift, rows: differing(shift) }))
  const best = all.reduce((least, next) => (count(next.rows) < count(least.rows) ? next : least))
  // Only a clear case: a small change is told as one, even where a shift would explain it, too.
  const { shift, rows } = count(best.rows) <= count(all[0].rows) / 2 ? best : all[0]
  const moved = [
    ...(shift.down ? [`${Math.abs(shift.down)} ${shift.down < 0 ? 'up' : 'down'}`] : []),
    ...(shift.right ? [`${Math.abs(shift.right)} ${shift.right < 0 ? 'left' : 'right'}`] : []),
  ].join(' and ')
  const where = rows.flatMap((columns, row) =>
    columns.length > 0 ? [`row ${row} column ${Math.min(...columns)}-${Math.max(...columns)}`] : [],
  )
  if (where.length === 0) return `${other.name} is the same as ${one.name}${moved && `, moved ${moved}`}.`
  const begin = moved
    ? `${other.name} is ${one.name} moved ${moved}, and then differs`
    : `${other.name} differs from ${one.name}`
  return `${begin} in ${count(rows)} pixels: ${where.join(', ')}.`
}

/** What the steps of a walk do, each beside the standing picture before it, and what jumps in them. */
export function walkWords(steps: readonly NamedPicture[]): string {
  const [standing, ...others] = steps
  const hints = hintsOf(walkRemarks(steps.map(({ drawing }) => drawing)))
  return [...others.map((step) => differenceWords(standing, step)), ...hints].join('\n')
}

/** The pictures large enough to count their pixels, side by side. */
export function withGrid(views: readonly Seen[], pictures: Pictures): Picture[] {
  if (pictures === 'none' || views.length === 0 || views.length > MOST_IN_LETTERS) return []
  const longest = LONGEST[pictures]
  const widest = Math.max(...views.map(({ drawing }) => Math.max(sizeOf(drawing).width, sizeOf(drawing).height)))
  const perRow = views.length > 1 ? 2 : 1
  const scale = Math.max(1, Math.min(24, Math.floor((longest / perRow - 40) / widest)))
  return [
    sideBySide(
      views.map(({ drawing, under }) => enlarged(drawing, { scale, under })),
      longest,
    ),
  ]
}

/** How the pictures look in the game: on its ground, beside its hero, all as large as they are to each other. */
export function onGround(
  rows: readonly (readonly Drawing[])[],
  { ground, hero }: { readonly ground: Picture; readonly hero: Drawing | null },
  pictures: Pictures,
): Picture[] {
  if (pictures === 'none' || rows.length === 0) return []
  const GAP = 4
  let bottom = GAP
  const laid = rows.flatMap((row) => {
    const all = hero ? [hero, ...row] : row
    const top = bottom
    const high = Math.max(...all.map((one) => sizeOf(one).height))
    bottom += high + GAP
    let left = GAP
    return all.map((one) => {
      const { width, height } = sizeOf(one)
      const place = { row: top + high - height, column: left }
      left += width + GAP
      return { place, picture: pictureOf(one), right: left }
    })
  })
  const size = { width: Math.max(...laid.map(({ right }) => right)), height: bottom }
  return [scaledUp(withLaidOn(tiled(ground, size), laid), scaleFor(size, pictures))]
}

/** A tile three times three, to see its seams. */
export function repeated(tile: Drawing, pictures: Pictures): Picture[] {
  if (pictures === 'none') return []
  const { width, height } = sizeOf(tile)
  const size = { width: 3 * width, height: 3 * height }
  return [scaledUp(tiled(pictureOf(tile), size), scaleFor(size, pictures))]
}

const scaleFor = ({ width, height }: { width: number; height: number }, pictures: Exclude<Pictures, 'none'>) =>
  Math.max(1, Math.min(6, Math.floor(LONGEST[pictures] / Math.max(width, height))))

/** All of it in one picture for a model that wants small ones. */
export function together(pictures: readonly Picture[], how: Pictures): readonly Picture[] {
  return how === 'small' && pictures.length > 1 ? [sideBySide(pictures, LONGEST.small)] : pictures
}
