import { changeBetween, emptyPicture, packedChange, pictureOf } from '@pixelrpg/drawing'
import type { ItemDefinition } from '@pixelrpg/engine'

import { clothesNow, isWorn } from '../services/clothes-now.ts'
import { CLOTHES_SIDES } from '../services/clothes-drawing.ts'
import { type Proposal, type ProposedPicture, sideOfClothes } from '../services/proposals.ts'
import { checkSize, plainName } from './figure-views.ts'
import type { Paper } from './papers.ts'
import { Refusal } from './tool.ts'
import type { Workbench } from './workbench.ts'

export interface ClothesChange extends Pick<Proposal, 'called' | 'clothes' | 'width' | 'height'> {
  readonly pictures: readonly ProposedPicture[]
}

/** What `paper`, which lies on a figure, changes in what `item` looks like on everybody with that look. */
export function clothesChange({ store }: Workbench, paper: Paper, item: ItemDefinition): ClothesChange {
  if (!isWorn(item)) {
    throw new Refusal(
      `One does not wear "${item.id}": its slot is ${item.slot ?? 'none'}. What one holds is its icon, a picture like any other.`,
    )
  }
  const figure = (paper.under ?? '').split('/')[0]
  const look = store.resource?.spriteSets.get(figure)?.data
  if (look?.kind !== 'character') {
    throw new Refusal(
      `"${paper.name}" lies on no figure, so nobody knows whom it is for. Draw it with "under": "people-child".`,
    )
  }
  const clothes = { item: item.id, figure }
  const called = `${item.id} on ${figure}`
  const now = clothesNow(store, clothes)
  if (!now) throw new Refusal(`Nobody can draw "${called}": it has steps of its own, or the pictures are too large.`)
  const views = Object.entries(paper.views).map(([view, drawing]) => {
    const side = (CLOTHES_SIDES as readonly string[]).indexOf(plainName(view))
    if (side < 0) {
      throw new Refusal(
        `"${paper.name}" has the view "${view}". Clothes have ${CLOTHES_SIDES.join(', ')}: ` +
          'the game shows the other side in a mirror and moves them along with the steps.',
      )
    }
    checkSize(`${paper.name}/${view}`, drawing, figure, look)
    return { side, picture: pictureOf(drawing) }
  })
  const pictures = views
    .sort((one, other) => one.side - other.side)
    .flatMap(({ side, picture }) => {
      const change = changeBetween(now.sides[side], picture)
      const whole = packedChange(changeBetween(emptyPicture(picture), picture))
      return change.cells.length > 0 ? [{ place: sideOfClothes(side), change: packedChange(change), whole }] : []
    })
  return { called, clothes, ...now.size, pictures }
}
