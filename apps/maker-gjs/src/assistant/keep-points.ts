import type { SheetPoints } from '@pixelrpg/engine'

import {
  isPointsStep,
  type NamedPoints,
  placesIn,
  pointsAt,
  type PointsStep,
  withNamed,
} from '../services/figure-points-step.ts'
import type { Asked } from './asked.ts'
import { doneForFigure, figureCalled } from './keep-for-figure.ts'
import { placeWords, pointHints, pointsAsked, sidesOf, sideRows, sideWords } from './hand-and-head.ts'
import { onGround, together } from './looks.ts'
import { type NamedPicture, picturesNamed } from './picture-names.ts'
import type { Answer } from './tool.ts'
import type { Workbench } from './workbench.ts'

/** Puts right where the figure `id` holds things and wears a hat, in the game at once. No pixel changes. */
export async function keptPoints(bench: Workbench, id: string, asked: Asked): Promise<Answer> {
  const { data } = await figureCalled(bench, id)
  const pictures = (await picturesNamed(bench, `${id}/standing`)).filter(({ figure }) => figure?.sheetId)
  const points = pointsAsked(asked, data.points, sidesOf(pictures))
  const named = namedIn(asked, points)
  const { said, step } = await doneForFigure(bench, `Hand and head of ${id}`, {
    do: 'points',
    spriteSetId: id,
    points: named,
  })
  const now = withNamed(data.points, named)
  const sides = sidesOf(
    pictures.map((picture): NamedPicture => ({ ...picture, figure: { ...picture.figure, points: now } })),
  )
  const text = [
    said,
    ...(step && isPointsStep(step) ? replacedWords(step, pictures) : []),
    ...sides.map(sideWords),
    ...pointHints(sides, named),
  ]
  const [hero, ground] = [await bench.hero(), await bench.ground()]
  const seen = onGround(sideRows(sides), { ground, hero }, bench.pictures)
  return { text: text.join('\n'), pictures: together(seen, bench.pictures) }
}

/** What the field names, as the sheet keeps it; `null` for "guess". */
function namedIn(asked: Asked, points: SheetPoints | undefined): NamedPoints {
  return pointsAt(points, (asked.record('points') ?? {}) as NamedPoints)
}

/** What somebody had put right there before. */
function replacedWords({ points }: PointsStep, pictures: readonly NamedPicture[]): string[] {
  const own = placesIn(points.before).filter(({ at }) => at !== null)
  if (own.length === 0) return []
  const sides = sidesOf(pictures)
  const words = own.flatMap(({ facing, which }) => {
    const side = sides.find((one) => one.facing === facing)
    return side ? [`${facing} ${which} (${placeWords(which, side.now, facing)})`] : []
  })
  return [`Somebody had put right before: ${words.join(', ')}. The undo brings that back.`]
}
