import Adw from '@girs/adw-1'

import { DrawingSizeRow, type SizedPicture } from './drawing-size-row.ts'
import { textureOf } from './drawing-picture.ts'

/** A picture of 16 px beside a hero of 21, first as nobody has chosen, then as it was cut anew after a choice. */
export function smallPicture() {
  Adw.init()
  const texture = textureOf({ data: new Uint8Array(16 * 16 * 4).fill(255), width: 16, height: 16 })
  const area = { x: 0, y: 0, width: 16, height: 16 }
  const picture = { texture, area, worldHeight: 16, drawnHeight: 16, hero: { texture, area, height: 21 } }
  const row = new DrawingSizeRow()
  row.setPicture(picture)
  const shown = [row.get_selected(), row.worldHeight]
  row.set_selected(2)
  row.setPicture(picture, true)
  return { shown, chosen: [row.get_selected(), row.worldHeight] }
}

/** Two sheets of a project, one of which has no size to ask for, and what the row makes of them. */
export async function askedSizes() {
  Adw.init()
  const texture = textureOf({ data: new Uint8Array(90 * 180 * 4).fill(255), width: 90, height: 180 })
  const area = { x: 0, y: 0, width: 90, height: 180 }
  const hero = { texture, area, height: 20 }
  const kept: Array<[string, number]> = []
  const read = async (id: string): Promise<SizedPicture | null> =>
    id === 'dragon' ? { texture, area, worldHeight: 40, hero } : null
  const sizes = { read, hero: async () => hero, choose: (id: string, tall: number) => void kept.push([id, tall]) }
  const row = new DrawingSizeRow()
  await row.showSheet(sizes, 'dragon')
  const shown = { visible: row.get_visible(), selected: row.get_selected(), kept: kept.length }
  row.set_selected(3)
  await row.showSheet(sizes, 'walker')
  return { shown, kept, visibleForWalker: row.get_visible() }
}
