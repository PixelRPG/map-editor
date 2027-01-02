import { type Drawing, drawingOf, emptyPicture, type Picture, pictureOf, sizeOf, withLaidOn } from '@pixelrpg/drawing'
import {
  type Facing,
  type FigurePoints,
  type Point,
  pointsOf,
  SET_POINTS,
  type SetPoint,
  setPointIn,
  type SheetPoints,
  withSetPoints,
} from '@pixelrpg/engine'

import { Asked } from './asked.ts'
import type { NamedPicture } from './picture-names.ts'

/** The field of every tool that takes such places. */
export const POINTS_FIELD = {
  type: 'object',
  description:
    'Of a figure: where it holds things and where the top of its head is, for a sword and a hat go there. By side, a pixel ' +
    'for the hand and the width of the head: {"down":{"hand":"row 11 column 3","head":"row 1 column 4-11"},"left":{…}}. ' +
    '"guess" gives one back to the game, which guesses all that nobody says.',
}

/** A figure from one side, with what the game guesses about it and what holds. */
export interface PointedSide {
  readonly facing: Facing
  readonly drawing: Drawing
  readonly guess: FigurePoints
  readonly now: FigurePoints
  /** Nobody drew it: it is the other side in a mirror. */
  readonly isMirrored: boolean
}

/** `down` of a figure, or `down-1` of its walk. */
const WAY = /(?:^|\/)(up|down|left|right)(?:-(\d))?$/

/** Whether that is a side of a figure, and no step of its walk. */
export const isStanding = (name: string): boolean => Number(WAY.exec(name)?.[2] ?? (WAY.test(name) ? 0 : 1)) === 0

/** `null` for what is no figure, or has nothing drawn. */
function pointedSide({ name, drawing, figure }: NamedPicture, points = figure?.points): PointedSide | null {
  const facing = WAY.exec(name)?.[1] as Facing | undefined
  if (!facing) return null
  const { data, width, height } = pictureOf(drawing)
  const guess = pointsOf({ words: new Uint32Array(data.buffer), width }, { x: 0, y: 0, width, height }, facing)
  if (!guess) return null
  const isMirrored = figure?.isMirrored === true
  return { facing, drawing, guess, isMirrored, now: withSetPoints(guess, points, { facing, width, isMirrored }) }
}

/** The figure standing, from every side that is there. */
export const sidesOf = (pictures: readonly NamedPicture[], points?: SheetPoints): PointedSide[] =>
  pictures.filter(({ name }) => isStanding(name)).flatMap((picture) => pointedSide(picture, points) ?? [])

/** Where the game sees head, hand and feet of a figure, and what of it somebody put right. */
export function pointWords(picture: NamedPicture, isUnderneath: boolean): string[] {
  const side = pointedSide(picture)
  // What was put right goes up and down with each step, and here is only the one.
  if (!side || (!isStanding(picture.name) && picture.figure?.points)) return []
  const { now } = side
  return [
    `As a figure${isUnderneath ? ' underneath' : ''}: head from ${toldPlace('head', side)}; ` +
      `hand at ${toldPlace('hand', side)}${now.isHandBehind ? ', behind the body' : ''}; feet on row ${now.feet.y - 1}.`,
  ]
}

/** `down: hand at row 11, column 3 (put right, the game guesses …); head from row 1, column 4-11 (the guess of the game)`. */
export const sideWords = (side: PointedSide): string =>
  `${side.facing}: hand at ${toldPlace('hand', side, GUESS)}; head from ${toldPlace('head', side, GUESS)}.`

const GUESS = ' (the guess of the game)'

/** `ifGuessed`: said behind a place nobody put right. Each step on a paper tells them, so those do without. */
function toldPlace(which: SetPoint, { facing, guess, now }: PointedSide, ifGuessed = ''): string {
  const [own, guessed] = [placeWords(which, now, facing), placeWords(which, guess, facing)]
  return own === guessed ? own + ifGuessed : `${own} (put right, the game guesses ${guessed})`
}

/** A head may lie so far below the highest pixel, as a share of the picture, before one asks about it. */
const IN_THE_HAIR_AT_MOST = 1 / 8

/** What may be wrong with the places that are `named`. It is no fault: a hand may be hidden, and hair be high. */
export function pointHints(
  sides: readonly PointedSide[],
  named: Readonly<Partial<Record<Facing, Readonly<Partial<Record<SetPoint, unknown>>>>>>,
): string[] {
  return sides.flatMap(({ facing, drawing, guess, now }) => {
    const { data, width, height } = pictureOf(drawing)
    const at = Math.floor(now.hand.y) * width + now.hand.x - beyond(facing)
    const isOnNothing = named[facing]?.hand && data[at * 4 + 3] === 0
    const low = now.head.y - guess.head.y
    const isLow = named[facing]?.head && low > height * IN_THE_HAIR_AT_MOST
    return [
      ...(isOnNothing ? [`Look again: on ${facing} nothing is drawn where the hand is now.`] : []),
      ...(isLow
        ? [`Look again: on ${facing} the head is ${low} rows below the top of the hair, so a hat sits low.`]
        : []),
    ]
  })
}

/** The points lie on the edges between pixels; a hand on the right ends where the next pixel begins. */
const beyond = (facing: Facing): number => (facing === 'up' || facing === 'right' ? 1 : 0)

export function placeWords(which: SetPoint, { head, hand, headWidth }: FigurePoints, facing: Facing): string {
  if (which === 'hand') return `row ${Math.floor(hand.y)}, column ${hand.x - beyond(facing)}`
  return `row ${head.y}, column ${head.x - headWidth / 2}-${head.x + headWidth / 2 - 1}`
}

/** `points` with what is asked for in the field "points". */
export function pointsAsked(
  asked: Asked,
  points: SheetPoints | undefined,
  sides: readonly PointedSide[],
): SheetPoints | undefined {
  if (sides.length === 0) asked.refuse('points', 'is for a figure: a picture with the name down, up, left or right')
  let next = points
  for (const [name, fields] of Object.entries(asked.record('points') ?? {})) {
    const side = sides.find(({ facing }) => facing === name)
    if (!side) {
      return asked.refuse('points', `has "${name}". There are: ${sides.map(({ facing }) => facing).join(', ')}`)
    }
    // What holds for the side that is drawn holds for this one, and the maker asks a person about that one only.
    const drawn = side.isMirrored && sides.find((other) => !other.isMirrored && OTHER_SIDE[other.facing] === name)
    if (drawn) asked.refuse('points', `has "${name}", which is ${drawn.facing} in a mirror. Say it of ${drawn.facing}`)
    const own = new Asked(fields, SET_POINTS, `points.${name}`)
    if (!SET_POINTS.some((which) => own.has(which))) asked.refuse(`points.${name}`, 'has to name hand or head')
    for (const which of SET_POINTS) {
      const text = own.text(which)
      if (text !== undefined)
        next = setPointIn(next, side.facing, which, text === 'guess' ? null : placeIn(own, which, side))
    }
  }
  return next
}

const OTHER_SIDE: Partial<Record<Facing, Facing>> = { left: 'right', right: 'left' }

const PLACE = /^\s*row (\d+),? columns? (\d+)(?:-(\d+))?\s*$/
const LIKE = { hand: '"row 11 column 3"', head: '"row 1 column 4-11"' } as const

/** As the sheet keeps it: from the middle of the picture and from its upper edge. */
function placeIn(asked: Asked, which: SetPoint, { facing, drawing, guess }: PointedSide): Point {
  const { width, height } = sizeOf(drawing)
  const [, ...numbers] = PLACE.exec(asked.text(which) ?? '') ?? []
  if (numbers.length === 0) {
    asked.refuse(which, `has to be ${LIKE[which]} or "guess", not ${JSON.stringify(asked.text(which))}`)
  }
  const [row, from, to = from] = numbers.filter(Boolean).map(Number)
  if (row >= height || from > to || to >= width) {
    asked.refuse(which, `is outside of the picture: it has the rows 0-${height - 1} and the columns 0-${width - 1}`)
  }
  if (which === 'head') return { x: likeGuess((from + to + 1) / 2, guess.head.x) - width / 2, y: row }
  if (from !== to) asked.refuse(which, `has to be one pixel, as ${LIKE.hand}`)
  return { x: from + beyond(facing) - width / 2, y: row + 0.5 }
}

/** On the same half pixel as the guess, or a hat would sit between two pixels. */
function likeGuess(value: number, guess: number): number {
  const part = guess - Math.floor(guess)
  return Math.round(value - part) + part
}

/** How what was only tried gets into the game. */
export function wayThere(asked: Asked, figure: string, before: readonly PointedSide[], after: readonly PointedSide[]) {
  const isThere = after.every(({ facing, now }, i) =>
    SET_POINTS.every((which) => placeWords(which, now, facing) === placeWords(which, before[i].now, facing)),
  )
  if (isThere) return 'That is where they are already.'
  const call = JSON.stringify({ figure, points: asked.record('points') })
  return `Only tried, nothing was changed. keep_picture ${call} puts it into the game.`
}

const [HAT, BRIM, STICK] = ['#e0359a', '#8a1f66', '#ffd94a']
/** So long is the stick, and so much room it needs around the figure. */
const LONG = 8
/** As the game puts them on: `hat-picture.ts` of the engine. */
const [HAT_WIDTH, IN_THE_HAIR] = [0.8, 0.27]

/** How the sides are shown: with the places marked, and with things on them. */
export const sideRows = (sides: readonly PointedSide[]): Drawing[][] =>
  sides.length > 0 ? [sides.map(withMarks), sides.map(withThings)] : []

/** The figure with the pixel of its hand in the colour of the stick, and the top of its head in that of the hat. */
function withMarks({ facing, drawing, now: { hand, head, headWidth } }: PointedSide): Drawing {
  const { width, height } = sizeOf(drawing)
  const marks = [
    ...Array.from({ length: Math.round(headWidth) }, (_, i) => ({
      x: Math.round(head.x - headWidth / 2) + i,
      y: head.y,
      in: HAT,
    })),
    { x: hand.x - beyond(facing), y: Math.floor(hand.y), in: STICK },
  ].filter(({ x, y }) => x >= 0 && x < width && y >= 0 && y < height)
  return drawingOf(
    withLaidOn(
      pictureOf(drawing),
      marks.map(({ x, y, in: colour }) => dot(y, x, colour)),
    ),
  )
}

/** The figure with a stick in the hand, behind the body as in the game, and a hat on the head. */
function withThings({ facing, drawing, now: { hand, head, headWidth } }: PointedSide): Drawing {
  const { width, height } = sizeOf(drawing)
  const outward = beyond(facing) ? 1 : -1
  const at = { row: Math.floor(hand.y) + LONG, column: hand.x - beyond(facing) + LONG }
  const stick = Array.from({ length: LONG }, (_, i) =>
    [0, 1].map((thick) => dot(at.row - i - thick, at.column + outward * i, STICK)),
  )
  const across = Math.max(2, Math.round(headWidth * HAT_WIDTH))
  const high = Math.max(2, Math.round(across / 2))
  const top = head.y + Math.max(1, Math.round(high * IN_THE_HAIR)) - high + LONG
  const left = Math.round(head.x - across / 2) + LONG
  const hat = Array.from({ length: high * across }, (_, i) => {
    const row = Math.floor(i / across)
    return dot(top + row, left + (i % across), row === high - 1 ? BRIM : HAT)
  })
  const figure = { place: { row: LONG, column: LONG }, picture: pictureOf(drawing) }
  const room = emptyPicture({ width: width + 2 * LONG, height: height + LONG })
  return drawingOf(withLaidOn(room, [...stick.flat(), figure, ...hat]))
}

const dot = (
  row: number,
  column: number,
  colour: string,
): { place: { row: number; column: number }; picture: Picture } => ({
  place: { row, column },
  picture: pictureOf({ rows: ['x'], colours: { x: colour } }),
})
