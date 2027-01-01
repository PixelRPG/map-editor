import {
  changeAlong,
  changeBetween,
  emptyPicture,
  packedChange,
  type Picture,
  type PixelChange,
  withChange,
} from '@pixelrpg/drawing'

import { type FigurePicture, figureWays } from '../services/figure-ways.ts'
import type { ProposedPicture } from '../services/proposals.ts'
import { viewsOnSheet } from './figure-views.ts'
import type { Paper } from './papers.ts'
import { Refusal } from './tool.ts'
import type { SheetOfGame, Workbench } from './workbench.ts'

/** What `paper` changes in a whole figure, and whether a step had no room for all of it. */
export interface FigureChange {
  readonly pictures: readonly ProposedPicture[]
  readonly isCut: boolean
}

/**
 * What the views of `paper` change in the figure. A side that stands goes along
 * into its steps and into whatever else the figure does, just as a stroke of the
 * person does; a step that is on the paper itself is as it was drawn there.
 */
export function figureChange(bench: Workbench, paper: Paper, { id, data }: SheetOfGame): FigureChange {
  const pictures = new Map<number, Picture | null>()
  const read = (spriteId: number) => {
    if (!pictures.has(spriteId)) pictures.set(spriteId, bench.store.pictures.read({ spriteSetId: id, spriteId }))
    return pictures.get(spriteId) ?? null
  }
  const changes = new Map<number, PixelChange>()
  const asDrawn = new Set<number>()
  for (const { view, spriteId, isStep, picture } of viewsOnSheet(paper, id, data)) {
    const now = read(spriteId)
    const change = now ? changeBetween(now, picture) : { cells: [] }
    if (isStep) asDrawn.add(spriteId)
    // Left and right are one picture in many figures, and whoever took all four sides may have changed one of them.
    if (change.cells.length === 0) continue
    const other = changes.get(spriteId)
    if (other && now && JSON.stringify(other) !== JSON.stringify(change)) {
      throw new Refusal(
        `"${paper.name}/${view}" is another view in a mirror, and the two differ. Leave one of them out.`,
      )
    }
    changes.set(spriteId, change)
    asDrawn.add(spriteId)
  }
  const ways = figureWays(data.characterAnimations ?? [], read)
  let isCut = false
  const goAlong = ({ spriteId, along }: FigurePicture) => {
    const [change, standing] = [changes.get(spriteId), read(spriteId)]
    if (!asDrawn.has(spriteId) || !standing) return
    for (const { spriteId: to, how } of along) {
      const there = read(to)
      if (!there || asDrawn.has(to)) continue
      asDrawn.add(to)
      const gone = changeAlong(change ?? { cells: [] }, how, standing, there)
      isCut ||= gone.isCut
      if (gone.change.cells.length > 0) changes.set(to, gone.change)
    }
  }
  // First the steps: they say more about the same step of the other side than a side that stands.
  for (const {
    pictures: [, ...steps],
  } of ways)
    steps.forEach(goAlong)
  for (const {
    pictures: [standing],
  } of ways)
    goAlong(standing)
  // In the order the person sees them.
  const order = [
    ...new Set([...ways.flatMap((way) => way.pictures.map(({ spriteId }) => spriteId)), ...changes.keys()]),
  ]
  return {
    isCut,
    pictures: order.flatMap((spriteId) => {
      const [change, now] = [changes.get(spriteId), read(spriteId)]
      if (!change || !now) return []
      const whole = changeBetween(emptyPicture(now), withChange(now, change))
      return [{ place: { spriteSetId: id, spriteId }, change: packedChange(change), whole: packedChange(whole) }]
    }),
  }
}
