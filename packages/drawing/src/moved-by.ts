import { bobs } from './bobs.ts'
import type { Drawing } from './drawing.ts'
import { flickers } from './flickers.ts'
import { flows } from './flows.ts'
import { glitters } from './glitters.ts'
import { type Movement, type MovingStep, type MovingWay, NEIGHBOURS_OF } from './movement.ts'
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
