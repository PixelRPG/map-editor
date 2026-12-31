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
  return { facing, drawing, guess, now: withSetPoints(guess, points, { facing, width, isMirrored }) }
}

/** The figure standing, from every side that is there. */
export const sidesOf = (pictures: readonly NamedPicture[], points?: SheetPoints): PointedSide[] =>
  pictures.filter(({ name }) => isStanding(name)).flatMap((picture) => pointedSide(picture, points) ?? [])

/** Where the game sees head, hand and feet of a figure, and what of it somebody put right. */
export function pointWords(picture: NamedPicture, isUnderneath: boolean): string[] {
  const side = pointedSide(picture)
  // What was put right goes up and down with each step, and here is only the one.
  if (!side || (!isStanding(picture.name) && picture.figure?.points)) return []
  const { facing, guess, now } = side
  const words = (which: SetPoint) => {
    const [own, guessed] = [placeWords(which, now, facing), placeWords(which, guess, facing)]
    return own === guessed ? own : `${own} (put right, the game guesses ${guessed})`
  }
  return [
    `As a figure${isUnderneath ? ' underneath' : ''}: head from ${words('head')}; ` +
      `hand at ${words('hand')}${now.isHandBehind ? ', behind the body' : ''}; feet on row ${now.feet.y - 1}.`,
  ]
}

/** The points lie on the edges between pixels; a hand on the right ends where the next pixel begins. */
const beyond = (facing: Facing): number => (facing === 'up' || facing === 'right' ? 1 : 0)

function placeWords(which: SetPoint, { head, hand, headWidth }: FigurePoints, facing: Facing): string {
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

const SIDE_NAMES = { down: 'front', up: 'back', left: 'left side', right: 'right side' } as const

/** What a person does in the maker to get from `before` to `after`. */
export function wayThere(before: readonly PointedSide[], after: readonly PointedSide[]): string {
  const moves = after.flatMap((side, i) =>
    SET_POINTS.flatMap((which) => {
      const [from, to] = [before[i].now[which], side.now[which]]
      const steps = [
        ...stepsOf(to.x - from.x, ['to the left', 'to the right']),
        ...stepsOf(to.y - from.y, ['up', 'down']),
      ]
      return steps.length > 0 ? [`${SIDE_NAMES[side.facing]}, ${which}: ${steps.join(' and ')}`] : []
    }),
  )
  if (moves.length === 0) return 'That is where they are already.'
  return (
    'Only tried, nothing was changed: a figure that is in the game waits for the yes of a person. They set it in the ' +
    `maker, on the page of a hero who looks like this, at Looks, “Hand and head”, with the arrow keys: ${moves.join('; ')}.`
  )
}

const stepsOf = (by: number, [less, more]: readonly [string, string]): string[] =>
  by === 0 ? [] : [`${Math.abs(by)} ${by < 0 ? less : more}`]

const [HAT, BRIM, STICK] = ['#e0359a', '#8a1f66', '#ffd94a']
/** So long is the stick, and so much room it needs around the figure. */
const LONG = 8
/** As the game puts them on: `hat-picture.ts` of the engine. */
const [HAT_WIDTH, IN_THE_HAIR] = [0.8, 0.27]

/** The figure with a stick in the hand, behind the body as in the game, and a hat on the head. */
export function withThings({ facing, drawing, now: { hand, head, headWidth } }: PointedSide): Drawing {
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
