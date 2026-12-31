/** Which picture a piece of gear has on a figure. */

import { describe, expect, it } from '@gjsify/unit'
import type { Graphic } from 'excalibur'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { ItemDefinition } from '../types/data/index.ts'
import { gearPictures } from './gear-picture.ts'

const icon = { spriteSetId: 'things', spriteId: 3 }
const sword: ItemDefinition = { id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand', icon }

export default async () => {
  await describe('the picture of gear on a figure', async () => {
    const PICTURE = {} as Graphic
    const seen = (item: ItemDefinition, id = item.id) =>
      gearPictures({ items: [item], entityLibrary: [], sprite: () => PICTURE }).icon(id)

    await it('is that of the item', async () => {
      expect(seen(sword) === PICTURE).toBe(true)
      expect(seen({ ...sword, look: {} }) === PICTURE).toBe(true)
    })

    await it('is none for an item nobody shall see, one without a picture and one that is gone', async () => {
      expect(seen({ ...sword, look: { isHidden: true } })).toBe(undefined)
      expect(seen({ ...sword, icon: undefined })).toBe(undefined)
      expect(seen(sword, 'spear')).toBe(undefined)
    })

    await it('is the sheet drawn for that figure, none for another one, and still to come while it is not loaded', async () => {
      const apron: ItemDefinition = {
        ...{ id: 'apron', name: 'Apron', kind: 'gear', slot: 'body' },
        look: { sheets: [{ figure: 'child', spriteSetId: 'child-apron' }] },
      }
      const SHEET = {} as SpriteSetResource
      const sheetOf = (item: ItemDefinition, figure: string, isThere = true) =>
        gearPictures({
          items: [item],
          entityLibrary: [],
          sheet: (id) => (isThere && id === 'child-apron' ? SHEET : undefined),
        }).sheet('apron', figure)
      expect(sheetOf(apron, 'child') === SHEET).toBe(true)
      expect(sheetOf(apron, 'granny')).toBe(null)
      expect(sheetOf(apron, 'child', false)).toBe(undefined)
      expect(sheetOf({ ...apron, look: { ...apron.look, isHidden: true } }, 'child')).toBe(null)
    })
  })
}
