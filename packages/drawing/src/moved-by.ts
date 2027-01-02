import { bobs } from './bobs.ts'
import { isOutline } from './colour-kinds.ts'
import type { Drawing } from './drawing.ts'
import { flickers } from './flickers.ts'
import { flows, hasWater } from './flows.ts'
import { glitters } from './glitters.ts'
import { type Movement, type MovingStep, MOVING_WAYS, type MovingWay, NEIGHBOURS_OF } from './movement.ts'
import { type Dot, dotsOf, letterAt } from './pixel-map.ts'
import { sways } from './sways.ts'

const WAYS: Readonly<Record<MovingWay, (drawing: Drawing) => Movement | null>> = {
  sways,
  flows,
  flickers,
  glitters,
  bobs,
}

/** The steps that let `drawing` move in a ready-made way, `null` where nothing in it can: no water flows in a stone. */
export function movedBy(drawing: Drawing, way: MovingWay): Movement | null {
  const movement = WAYS[way](drawing)
  if (!movement) return null
  const { pictures, steps } = withoutTwins(drawing, movement)
  if (pictures.length === 0) return null
  // The wind takes one step from cell to cell, so there each has to stay as long as the others.
  return { pictures, steps: NEIGHBOURS_OF[way] === 'wind' ? steps : joined(steps) }
}

/** A way a picture can move, and its steps. */
export interface WayToMove {
  readonly way: MovingWay
  readonly movement: Movement
}

/** Nearly everything can do these, so they say nothing about what a picture is. */
const FOR_EVERYTHING: readonly MovingWay[] = ['glitters', 'bobs']

/**
 * Whether somebody may choose `way` for it. Sand, bread and a red carpet have the colours of lava, and nothing in a
 * picture tells them apart: only who drew a ground of their own (`isOwnGround`) knows that it is some.
 */
export const mayMove = (drawing: Drawing, way: MovingWay, isOwnGround = false): boolean =>
  isOwnGround || way !== 'flows' || hasWater(drawing)

/** All ready-made ways `drawing` can move, the likeliest first: the one that moves most of it. What everything can do comes last. */
export function waysToMove(drawing: Drawing, isOwnGround = false): WayToMove[] {
  return MOVING_WAYS.flatMap((way) => {
    if (!mayMove(drawing, way, isOwnGround)) return []
    const movement = movedBy(drawing, way)
    if (!movement) return []
    const moving = FOR_EVERYTHING.includes(way) ? -1 - FOR_EVERYTHING.indexOf(way) : dotsThatMove(drawing, movement)
    return [{ way, movement, moving }]
  })
    .sort((one, other) => other.moving - one.moving)
    .map(({ way, movement }) => ({ way, movement }))
}

/** How many pixels of it are different in some step. Its edge is no part of what it is made of. */
function dotsThatMove(drawing: Drawing, { pictures }: Movement): number {
  const isElsewhere = ({ x, y, letter }: Dot) =>
    pictures.some((step) => step.colours[letterAt(step, x, y)] !== drawing.colours[letter])
  return dotsOf(drawing).filter((dot) => !isOutline(drawing.colours[dot.letter]) && isElsewhere(dot)).length
}

/** Each picture once, and none that looks as `drawing` does. */
function withoutTwins(drawing: Drawing, { pictures, steps }: Movement): Movement {
  const all = [drawing, ...pictures].map(looksOf)
  const firsts = all.map((looks) => all.indexOf(looks))
  const kept = [...new Set(firsts)]
  return {
    pictures: kept.slice(1).map((at) => pictures[at - 1]),
    steps: steps.map(({ picture, beats }) => ({ picture: kept.indexOf(firsts[picture]), beats })),
  }
}

/** A letter may have another colour in a step, and a step may know colours nothing in it has. */
const looksOf = ({ rows, colours }: Drawing): string =>
  rows.map((row) => [...row].map((letter) => colours[letter] ?? '').join()).join('\n')

/** The same picture twice in a row is one longer step. */
function joined(steps: readonly MovingStep[]): MovingStep[] {
  const all: MovingStep[] = []
  for (const { picture, beats } of steps) {
    const last = all.at(-1)
    if (last?.picture === picture) all[all.length - 1] = { picture, beats: last.beats + beats }
    else all.push({ picture, beats })
  }
  return all
}
