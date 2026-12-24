import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, GameProjectData, ItemDefinition } from '@pixelrpg/engine'

import { followItemPicture, withChosenItemPicture } from './item-picture.ts'
import type { StarterPack } from './starter-packs.ts'

const BOTTLE = { spriteSetId: 'roguelike', spriteId: 682 }
const KEY = { spriteSetId: 'roguelike', spriteId: 266 }
const APPLE = { spriteSetId: 'roguelike', spriteId: 5 }
const packs = [{ id: 'roguelike', pictures: { item: [682] } }] as unknown as StarterPack[]
const item = (id: string, icon?: typeof KEY) => ({ id, name: id, kind: 'thing', icon }) as ItemDefinition
const items = [item('key', KEY), item('apple', APPLE), item('coin')]
const project = { spriteSets: [{ id: 'roguelike' }], items } as unknown as GameProjectData
const context = { project, packs }

const thing = (itemId: string, picture: object) =>
  ({
    id: 't',
    name: 't',
    components: [
      { type: 'visual', ...picture },
      { type: 'item', itemId, qty: 1 },
    ],
  }) as EntityDefinition

export default async () => {
  await describe('a thing to pick up looks like its item', async () => {
    /** The picture of a thing with `picture` once its item goes from `from` to `to`. */
    const chosen = (from: string, to: string, picture: object) =>
      withChosenItemPicture(thing(from, picture), thing(to, picture), context).components[0].spriteId

    await it('takes the picture of the item that is chosen, and of the next one', async () => {
      expect(chosen('', 'key', BOTTLE)).toBe(266)
      expect(chosen('key', 'apple', KEY)).toBe(5)
      expect(chosen('', 'key', { spriteSetId: '', spriteId: 0 })).toBe(266)
    })

    await it('keeps a picture somebody chose', async () => {
      expect(chosen('', 'key', { spriteSetId: 'roguelike', spriteId: 99 })).toBe(99)
      expect(chosen('', 'key', { ...BOTTLE, animationId: 'shine' })).toBe(682)
      const own = { spriteSetId: 'roguelike', spriteId: 99 }
      const both = withChosenItemPicture(thing('', BOTTLE), thing('key', own), context)
      expect(both.components[0].spriteId).toBe(99)
    })

    await it('does not go on looking like the last item when the new one has no picture', async () => {
      expect(chosen('key', 'coin', KEY)).toBe(682)
      expect(chosen('', 'coin', BOTTLE)).toBe(682)
    })

    await it('changes nothing in an edit that does not choose an item', async () => {
      const edited = thing('key', BOTTLE)
      expect(withChosenItemPicture(thing('key', BOTTLE), edited, context)).toBe(edited)
    })

    await it('follows when the item gets a picture later, everywhere it was not changed', async () => {
      const library = [thing('coin', BOTTLE), thing('coin', APPLE), thing('key', BOTTLE)]
      const changed = followItemPicture(library, item('coin'), item('coin', KEY), context)
      expect(changed.map(({ components }) => components[0].spriteId)).toStrictEqual([266])
    })
  })
}
