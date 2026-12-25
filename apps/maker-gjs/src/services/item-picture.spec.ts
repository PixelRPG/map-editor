import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, GameProjectData, ItemDefinition } from '@pixelrpg/engine'

import { followItemPicture, itemLikeThing, withChosenItemPicture } from './item-picture.ts'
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

  await describe('an item in the bag looks like its thing', async () => {
    const NEW = { spriteSetId: 'roguelike', spriteId: 77 }
    /** The picture of the item once its thing goes from the picture `from` to `to`. */
    const inTheBag = (itemId: string, from: object, to: object, library: EntityDefinition[] = []) =>
      itemLikeThing(thing(itemId, from), thing(itemId, to), library, context)?.icon?.spriteId ?? null

    await it('gets the new picture of the thing', async () => {
      expect(inTheBag('key', KEY, NEW)).toBe(77)
      expect(inTheBag('coin', BOTTLE, NEW)).toBe(77)
    })

    await it('keeps the picture somebody chose for the bag', async () => {
      expect(inTheBag('apple', KEY, NEW)).toBe(null)
    })

    await it('stays while another thing that gives it looks as before', async () => {
      expect(inTheBag('key', KEY, NEW, [{ ...thing('key', KEY), id: 'other' }])).toBe(null)
      expect(inTheBag('key', KEY, NEW, [{ ...thing('apple', KEY), id: 'other' }])).toBe(77)
    })

    await it('stays when something else of the thing changed, or its item', async () => {
      expect(inTheBag('key', KEY, KEY)).toBe(null)
      expect(itemLikeThing(thing('apple', KEY), thing('key', NEW), [], context)).toBe(null)
    })
  })
}
