/** Which picture a piece of gear has on a figure. */

import { describe, expect, it } from '@gjsify/unit'
import type { Graphic } from 'excalibur'
import type { ItemDefinition } from '../types/data/index.ts'
import { gearPicture } from './gear-picture.ts'

const icon = { spriteSetId: 'things', spriteId: 3 }
const sword: ItemDefinition = { id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand', icon }

export default async () => {
  await describe('the picture of gear on a figure', async () => {
    const PICTURE = {} as Graphic
    const seen = (item: ItemDefinition, id = item.id) =>
      gearPicture({ items: [item], entityLibrary: [], sprite: () => PICTURE })(id)

    await it('is that of the item', async () => {
      expect(seen(sword) === PICTURE).toBe(true)
      expect(seen({ ...sword, look: {} }) === PICTURE).toBe(true)
    })

    await it('is none for an item nobody shall see, one without a picture and one that is gone', async () => {
      expect(seen({ ...sword, look: { isHidden: true } })).toBe(undefined)
      expect(seen({ ...sword, icon: undefined })).toBe(undefined)
      expect(seen(sword, 'spear')).toBe(undefined)
    })
  })
}
