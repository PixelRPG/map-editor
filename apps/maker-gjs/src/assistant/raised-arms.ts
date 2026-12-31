import {
  CLEAR,
  type Drawing,
  drawingOf,
  inOneLegend,
  mirrored,
  onOwnLegs,
  type OwnWalk,
  sizeOf,
  WAYS,
} from '@pixelrpg/drawing'
import { type AnimationFrame, drawnSide, type Facing, pictureKey, type SpriteSetData } from '@pixelrpg/engine'

import type { Paper, Views } from './papers.ts'
import { Refusal } from './tool.ts'
import { cellOf, type SheetOfGame } from './workbench.ts'

/** The names somebody may give the sides of a figure. */
export const SIDES = { up: ['up', 'back'], down: ['down', 'front'], left: ['left', 'side'], right: ['right'] } as const

/** The pictures of a figure with something in the hands, by the names `keep_picture` takes, and what to know of them. */
export interface RaisedArms {
  readonly views: Views
  readonly notes: readonly string[]
}

/** How a figure usually looks from one side, standing or walking. */
export function usualFrames(
  { characterAnimations = [] }: SpriteSetData,
  facing: Facing,
  isWalking: boolean,
): readonly AnimationFrame[] {
  return drawnSide(characterAnimations, facing, isWalking, (way, walks) => `${walks ? 'walk' : 'idle'}-${way}`) ?? []
}

/** The pictures of the walk besides the standing one, each once, in the order they come. */
export function usualSteps(data: SpriteSetData, facing: Facing): readonly AnimationFrame[] {
  const [standing] = usualFrames(data, facing, false)
  const steps = new Map(usualFrames(data, facing, true).map((frame) => [pictureKey(frame), frame]))
  if (standing) steps.delete(pictureKey(standing))
  return [...steps.values()]
}

/** The sides of `paper` that were drawn with the arms raised, each with its steps on the legs the figure walks on. */
export function raisedArmsOf(paper: Paper, sheet: SheetOfGame, legs?: number): RaisedArms {
  const drawn = WAYS.flatMap((way) => {
    const name = [`carry-${way}`, ...SIDES[way]].find((one) => Object.hasOwn(paper.views, one))
    if (name === undefined) return []
    const own = ownWalk(sheet, way) ?? noSuchSide(sheet, way)
    const standing = paper.views[name]
    // Whoever took the whole figure as it is and changed one side means only that one.
    return looksLike(standing, own.standing) ? [] : [{ way, drawings: [standing, ...onOwnLegs(standing, own, legs)] }]
  })
  if (drawn.length === 0) throw nothingRaised(paper, sheet)
  const [left, right] = (['left', 'right'] as const).map((way) => drawn.find((side) => side.way === way)?.drawings)
  const isTwice = left !== undefined && right !== undefined && isMirror(left, right)
  const sides = isTwice ? drawn.filter(({ way }) => way !== 'right') : drawn
  const named = sides.flatMap(({ way, drawings }) =>
    drawings.map((drawing, step) => ({ name: step === 0 ? `carry-${way}` : `carry-walk-${way}-${step}`, drawing })),
  )
  const lettered = inOneLegend(named.map(({ drawing }) => drawing))
  return {
    views: Object.fromEntries(named.map(({ name }, i) => [name, lettered[i]])),
    notes: [
      ...(isTwice
        ? ['The right side is the left one in a mirror. The game does that by itself, so it is left out.']
        : []),
      ...sideNotes(sheet, new Set(sides.map(({ way }) => way))),
      ...sides.flatMap(({ way, drawings: [standing] }) => heightNote(standing, ownWalk(sheet, way), way)),
      ...sides.flatMap(({ way, drawings }) =>
        drawings.length === 1 ? [`From ${way} the figure has no steps, so it glides with raised arms, too.`] : [],
      ),
    ],
  }
}

/** What the game shows from the sides nobody drew. */
export function sideNotes(sheet: SheetOfGame, drawn: ReadonlySet<Facing>): string[] {
  const missing = (['up', 'down'] as const).filter((way) => !drawn.has(way))
  const [hasLeft, hasRight] = [drawn.has('left'), drawn.has('right')]
  const usually = [...missing, ...(hasLeft || hasRight ? [] : (['left', 'right'] as const))]
  const notes =
    usually.length > 0 ? [`Not drawn: ${usually.join(', ')}. From there it carries with its usual pictures.`] : []
  if (hasLeft === hasRight) return notes
  const [there, other] = hasLeft ? ['left', 'right'] : ['right', 'left']
  const [left, right] = [ownWalk(sheet, 'left'), ownWalk(sheet, 'right')]
  if (!left || !right || looksLike(mirrored(left.standing), right.standing)) return notes
  return [
    ...notes,
    `Look at the ${other} side: this figure has something on one side only, as a bag or a feather, for its usual ${other} ` +
      `picture is not the ${there} one in a mirror. With raised arms the game mirrors the ${there} one, and it changes ` +
      `sides. Draw "${other}", too, if that matters.`,
  ]
}

/** The game takes the highest thing drawn for the head, and puts the thing there. */
function heightNote(raised: Drawing, own: OwnWalk | null, way: Facing): string[] {
  const top = ({ rows }: Drawing) => rows.findIndex((row) => row !== CLEAR.repeat(row.length))
  const higher = own ? top(own.standing) - top(raised) : 0
  if (higher <= 0) return []
  return [
    `carry-${way} begins ${higher} higher than the usual picture. The highest pixel counts as the head, so the thing would ` +
      'hang in the air above the hair: draw the arms no higher than the head. The game itself puts two small hands to the thing.',
  ]
}

function ownWalk(sheet: SheetOfGame, facing: Facing): OwnWalk | null {
  const [standing] = usualFrames(sheet.data, facing, false)
  if (!standing) return null
  const seen = (frame: AnimationFrame) => {
    const drawing = drawingOf(cellOf(sheet, frame.spriteId))
    return frame.mirrored ? mirrored(drawing) : drawing
  }
  return { standing: seen(standing), steps: usualSteps(sheet.data, facing).map(seen) }
}

function looksLike(one: Drawing, other: Drawing): boolean {
  const [a, b] = inOneLegend([one, other])
  return a.rows.length === b.rows.length && a.rows.every((row, y) => row === b.rows[y])
}

const isMirror = (left: readonly Drawing[], right: readonly Drawing[]) =>
  left.length === right.length && left.every((drawing, i) => looksLike(mirrored(drawing), right[i]))

function noSuchSide({ id }: SheetOfGame, way: Facing): never {
  throw new Refusal(`"${id}" has no usual picture from ${way}, so there are no legs to take.`)
}

function nothingRaised({ name, views }: Paper, { id, data }: SheetOfGame): Refusal {
  const size = `${data.spriteWidth}x${data.spriteHeight}`
  const names = Object.entries(views).map(([view, drawing]) => {
    const { width, height } = sizeOf(drawing)
    return `${view} (${width}x${height})`
  })
  return new Refusal(
    `"${name}" shows nobody with raised arms: it has ${names.join(', ')}. Take the figure with draw, "from": ` +
      `"${id}/standing", and draw the arms up in down, up and left, each ${size}. A side that looks as always is left out.`,
  )
}
