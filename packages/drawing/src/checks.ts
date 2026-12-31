import { type Colour, distanceBetween, lightnessOf } from './colour.ts'
import { CLEAR, checkSameSize, type Drawing, type Place, sizeOf } from './drawing.ts'

/** What may be wrong with a picture. */
export enum RemarkKind {
  /** A pixel nothing around it is like. */
  Lonely = 'lonely',
  /** The dark outline has a hole. */
  OpenOutline = 'open-outline',
  /** One pixel stands out of the left or the right edge, or is missing there. */
  Bump = 'bump',
  /** A colour that is nearly the one of what lies underneath. */
  HardToSee = 'hard-to-see',
  /** Two colours nobody can tell apart. */
  AlikeColours = 'alike-colours',
  ManyColours = 'many-colours',
  /** A tile that does not fit to itself. */
  Seam = 'seam',
  /** The feet are not on the same row in all pictures of a walk. */
  Feet = 'feet',
  /** A picture of a walk stands beside the others. */
  Jump = 'jump',
}

/** Something to look at once more, no fault for certain: a single white pixel may well be a glint. */
export interface Remark {
  readonly kind: RemarkKind
  /** Whole by itself, for whoever does not see the picture. */
  readonly text: string
  readonly places: readonly Place[]
}

/** More than these make a small picture noisy; the figures of our games have 6 to 10. */
const MANY_COLOURS = 16
/** Two colours nearer than this, in steps of 255, look like one. */
const ALIKE = 12
/** From this share of the edge on the dark pixels are an outline that somebody meant to close. */
const OUTLINE_SHARE = 0.75
/** The outline is this much darker than what it runs around, of 255. */
const OUTLINE_DEPTH = 40

/** A remark before it is told. */
interface Finding {
  readonly kind: RemarkKind
  /** `null` for one about the whole picture. */
  readonly places: readonly Place[] | null
  /** Gets the first of the places in words, and how many there are. */
  readonly say: (where: string, count: number) => string
}

/**
 * All that may be wrong with one picture for itself. With `before`, how it was
 * before the last change, only what that change brought.
 */
export function remarksOn(drawing: Drawing, before?: Drawing): Remark[] {
  const old = before ? findingsIn(before) : []
  return findingsIn(drawing).flatMap((finding) => {
    const { places } = finding
    const alike = old.filter(({ kind }) => kind === finding.kind)
    if (!places) return alike.some(({ say }) => say('', 0) === finding.say('', 0)) ? [] : told(finding)
    const known = new Set(alike.flatMap((one) => one.places ?? []).map(keyOf))
    return told({ ...finding, places: places.filter((place) => !known.has(keyOf(place))) })
  })
}

const keyOf = ({ row, column }: Place) => `${row} ${column}`

const findingsIn = (drawing: Drawing): Finding[] => [
  lonelyPixels(drawing),
  outlineHoles(drawing),
  bumps(drawing),
  ...tooManyColours(drawing),
]

function lonelyPixels(drawing: Drawing): Finding {
  const places = placesWhere(drawing, (place, letter) => {
    const around = AROUND.map(([down, right]) => letterAt(drawing, place.row + down, place.column + right) ?? CLEAR)
    return around.every((other) => other === around[0] && other !== letter)
  })
  // Two in one row are a pair of eyes, and three somewhere a pattern.
  const alone = places.filter(({ row, column }) => {
    const like = places.filter((other) => drawing.rows[other.row][other.column] === drawing.rows[row][column])
    return like.length < 3 && like.filter((other) => other.row === row).length === 1
  })
  const say = (where: string, count: number) =>
    `${count} pixel${count === 1 ? '' : 's'} all alone among others: ${where}.`
  return { kind: RemarkKind.Lonely, places: alone, say }
}

function outlineHoles(drawing: Drawing): Finding {
  const say = (where: string) => `The outline is open at ${where}.`
  const edge = placesWhere(drawing, (place) => isAtEdge(drawing, place, ALL_SIDES))
  const outline = outlineOf(drawing, edge)
  if (!outline) return { kind: RemarkKind.OpenOutline, places: [], say }
  const letterOf = ({ row, column }: Place) => drawing.rows[row][column]
  const isOfTheBody = (letter: string) => {
    const [inAll, atEdge] = [
      placesWhere(drawing, (_, other) => other === letter),
      edge.filter((at) => letterOf(at) === letter),
    ]
    return atEdge.length < inAll.length / 2
  }
  // Below, legs and hems are often left open. A leaf or a stick is all edge and has no outline of its own.
  const holes = edge.filter(
    (place) =>
      isAtEdge(drawing, place, NOT_BELOW) &&
      !outline.has(letterOf(place)) &&
      isOfTheBody(letterOf(place)) &&
      !isLoose(drawing, place),
  )
  return { kind: RemarkKind.OpenOutline, places: holes, say }
}

/** The letters of a dark outline, `null` where the picture has none. */
function outlineOf(drawing: Drawing, edge: readonly Place[]): ReadonlySet<string> | null {
  const all = placesWhere(drawing, () => true)
  if (all.length === edge.length) return null
  const mean = all.reduce((sum, place) => sum + lightnessOf(colourOn(drawing, place)), 0) / all.length
  const dark = Object.keys(drawing.colours).filter(
    (letter) => lightnessOf(drawing.colours[letter]) < mean - OUTLINE_DEPTH,
  )
  const outlined = edge.filter(({ row, column }) => dark.includes(drawing.rows[row][column]))
  return outlined.length >= edge.length * OUTLINE_SHARE ? new Set(dark) : null
}

/** Of the left and the right edge. One that has its like on the other side was meant, as an ear or a shoulder. */
function bumps(drawing: Drawing): Finding {
  const left = drawing.rows.map((row) => [...row].findIndex((letter) => letter !== CLEAR))
  const right = drawing.rows.map((row) => [...row].findLastIndex((letter) => letter !== CLEAR))
  const [onLeft, onRight] = [outOfLine(left), outOfLine(right)]
  const places = [
    ...onLeft.filter((row) => !onRight.includes(row)).map((row) => ({ row, column: left[row] })),
    ...onRight.filter((row) => !onLeft.includes(row)).map((row) => ({ row, column: right[row] })),
  ]
  return { kind: RemarkKind.Bump, places, say: (where) => `The edge has a bump of one pixel at ${where}.` }
}

/** So many rows before and after a bump the edge has to run evenly, or it is one form among others. */
const EVEN = 3

/** The rows in which an edge goes out or in by one pixel and back at once, while else it runs one way. */
function outOfLine(edge: readonly number[]): number[] {
  return edge.flatMap((at, row) => {
    const line = edge[row - 1]
    if (row < EVEN || row >= edge.length - EVEN || edge[row + 1] !== line || Math.abs(at - line) !== 1) return []
    const around = [...edge.slice(row - EVEN, row), ...edge.slice(row + 1, row + 1 + EVEN)]
    const steps = around.slice(1).map((next, i) => next - around[i])
    const isEven = steps.every((step) => step >= 0 && step <= 1) || steps.every((step) => step <= 0 && step >= -1)
    return isEven && !around.includes(-1) ? [row] : []
  })
}

function tooManyColours(drawing: Drawing): Finding[] {
  const letters = [...new Set(drawing.rows.join(''))].filter((letter) => letter !== CLEAR)
  const pairs = letters.flatMap((one, i) =>
    letters
      .slice(i + 1)
      .filter((other) => distanceBetween(drawing.colours[one], drawing.colours[other]) < ALIKE)
      .map((other) => [one, other]),
  )
  const alike = pairs.map(([one, other]) => ({
    kind: RemarkKind.AlikeColours,
    say: () => `${one} and ${other} look like one colour: ${drawing.colours[one]} and ${drawing.colours[other]}.`,
    places: null,
  }))
  if (letters.length <= MANY_COLOURS) return alike
  const say = () => `The picture has ${letters.length} colours. Up to ${MANY_COLOURS} look calm.`
  return [...alike, { kind: RemarkKind.ManyColours, say, places: null }]
}

/** Two colours nearer than this are hard to tell apart where one lies on the other. */
const HARD_TO_SEE = 40

/**
 * Colours of a picture that nearly vanish on what lies underneath, as a red
 * ribbon on a red dress. Only where the two meet: inside of the picture nobody
 * sees what is below.
 */
export function remarksOnTop(drawing: Drawing, under: Drawing): Remark[] {
  checkSameSize(sizeOf(drawing), sizeOf(under))
  const below = ({ row, column }: Place) =>
    letterAt(drawing, row, column) === CLEAR ? under.colours[under.rows[row][column]] : undefined
  const meetings = placesWhere(drawing, () => true).flatMap((place) => {
    const around = ALL_SIDES.flatMap(([down, right]) => {
      return below({ row: place.row + down, column: place.column + right }) ?? []
    })
    if (around.length === 0) return []
    const isHard = around.every((colour) => distanceBetween(colour, colourOn(drawing, place)) < HARD_TO_SEE)
    return [{ place, letter: drawing.rows[place.row][place.column], isHard }]
  })
  return [...Map.groupBy(meetings, ({ letter }) => letter)].flatMap(([letter, all]) => {
    const hard = all.filter(({ isHard }) => isHard).map(({ place }) => place)
    // A few pixels of a long edge may well run into what is below.
    if (hard.length <= all.length / 2) return []
    const say = (where: string) => `${letter} is hard to see on what lies underneath: ${where}.`
    return told({ kind: RemarkKind.HardToSee, places: hard, say })
  })
}

/** Whether a tile fits to itself: at its edges the colours change no more than inside of it. */
export function seamRemarks(tile: Drawing): Remark[] {
  const { width, height } = sizeOf(tile)
  const colour = (row: number, column: number) => tile.colours[tile.rows[row][column]] ?? '#00000000'
  const across = (column: number) =>
    mean(height, (row) => distanceBetween(colour(row, column), colour(row, (column + 1) % width)))
  const down = (row: number) =>
    mean(width, (column) => distanceBetween(colour(row, column), colour((row + 1) % height, column)))
  return [
    { steps: Array.from({ length: width }, (_, column) => across(column)), sides: 'left and right' },
    { steps: Array.from({ length: height }, (_, row) => down(row)), sides: 'top and bottom' },
  ].flatMap(({ steps, sides }) => {
    const [seam, most] = [steps[steps.length - 1], Math.max(...steps.slice(0, -1))]
    if (seam <= most + 1) return []
    const text = `A seam shows where ${sides} meet: the colours change by ${Math.round(seam)} there, inside by ${Math.round(most)} at most.`
    return [{ kind: RemarkKind.Seam, text, places: [] }]
  })
}

/** What jumps in the pictures of one way of a walk: standing, one foot, the other foot. */
export function walkRemarks(steps: readonly Drawing[]): Remark[] {
  const boxes = steps.map((step) => {
    const places = placesWhere(step, () => true)
    const columns = places.map(({ column }) => column)
    return {
      ground: Math.max(...places.map(({ row }) => row)),
      middle: (Math.min(...columns) + Math.max(...columns)) / 2,
    }
  })
  const [standing] = boxes
  return boxes.flatMap(({ ground, middle }, i) => {
    const feet = `The feet of picture ${i} are on row ${ground}, those of picture 0 on row ${standing.ground}.`
    const aside = Math.abs(middle - standing.middle)
    const side = middle < standing.middle ? 'left' : 'right'
    const jump = `Picture ${i} stands ${aside} pixels farther ${side} than picture 0.`
    return [
      ...(ground === standing.ground ? [] : [{ kind: RemarkKind.Feet, text: feet, places: [] }]),
      ...(aside <= 1 ? [] : [{ kind: RemarkKind.Jump, text: jump, places: [] }]),
    ]
  })
}

const AROUND = [-1, 0, 1]
  .flatMap((down) => [-1, 0, 1].map((right) => [down, right] as const))
  .filter(([a, b]) => a || b)

const letterAt = ({ rows }: Drawing, row: number, column: number): string | undefined => rows[row]?.[column]

const colourOn = (drawing: Drawing, { row, column }: Place): Colour => drawing.colours[drawing.rows[row][column]]

function placesWhere(drawing: Drawing, isMeant: (place: Place, letter: string) => boolean): Place[] {
  return drawing.rows.flatMap((line, row) =>
    [...line].flatMap((letter, column) =>
      letter !== CLEAR && isMeant({ row, column }, letter) ? [{ row, column }] : [],
    ),
  )
}

type Side = readonly [down: number, right: number]
const NOT_BELOW: readonly Side[] = [
  [-1, 0],
  [0, -1],
  [0, 1],
]
const ALL_SIDES: readonly Side[] = [...NOT_BELOW, [1, 0]]

/** Next to nothing on one of these sides. At the edge of the picture itself a thing may go on in the next tile. */
const isAtEdge = (drawing: Drawing, { row, column }: Place, sides: readonly Side[]) =>
  sides.some(([down, right]) => letterAt(drawing, row + down, column + right) === CLEAR)

/** With nothing on any side: a petal, a spark. */
const isLoose = (drawing: Drawing, { row, column }: Place) =>
  ALL_SIDES.every(([down, right]) => (letterAt(drawing, row + down, column + right) ?? CLEAR) === CLEAR)

/** At most so many places are named. */
const NAMED = 6

function told({ kind, places, say }: Finding): Remark[] {
  if (!places) return [{ kind, text: say('', 0), places: [] }]
  if (places.length === 0) return []
  const named = places.slice(0, NAMED).map(({ row, column }) => `row ${row}, column ${column}`)
  const rest = places.length > NAMED ? [`and ${places.length - NAMED} more`] : []
  return [{ kind, text: say([...named, ...rest].join('; '), places.length), places }]
}

const mean = (count: number, of: (i: number) => number) =>
  Array.from({ length: count }, (_, i) => of(i)).reduce((sum, value) => sum + value, 0) / count
