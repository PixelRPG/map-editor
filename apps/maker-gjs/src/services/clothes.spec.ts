/** Who can wear a thing in the form of an item, and which clothes there are for them. */

import type { EntityDefinition, SpriteSetData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { clothesUse, type Wardrobe, wardrobeOf, wearerLines, wornBy } from './clothes.ts'

const person = (id: string, name: string, spriteSetId: string): EntityDefinition => ({
  id,
  name,
  components: [{ type: 'visual', spriteSetId, spriteId: 0 }],
  editorData: { template: 'character' },
})

const sheet = (id: string, kind: SpriteSetData['kind'], spriteHeight = 16, worldHeight?: number) =>
  [id, { data: { id, name: id, kind, spriteWidth: 16, spriteHeight, worldHeight } as SpriteSetData }] as const

const game = {
  data: {
    entityLibrary: [
      person('granny', 'Granny', 'granny'),
      person('nia', 'Nia', 'child'),
      person('tall', 'Tall', 'tall'),
      person('tom', 'Tom', 'child'),
      person('ghost', 'Ghost', 'gone'),
      person('ada', 'Ada', 'curls'),
    ],
    playerActorId: 'nia',
    moreHeroes: ['ada'],
  },
  spriteSets: new Map([
    sheet('granny', 'character'),
    sheet('child', 'character'),
    sheet('curls', 'character'),
    sheet('tall', 'character', 32),
    sheet('garden', 'tileset'),
    sheet('apron', 'clothes'),
    sheet('cape', 'clothes'),
    sheet('gown', 'clothes', 32),
  ]),
}

export default async () => {
  await describe('clothes in the form of an item', async () => {
    const wardrobe = wardrobeOf(game, 'en')

    await it('names each look once, the heroes first, and nobody whose sheet is missing', async () => {
      expect(wardrobe.wearers).toStrictEqual([
        { figure: 'child', name: 'Nia, Tom', isHero: true, outfit: [] },
        { figure: 'curls', name: 'Ada', isHero: true, outfit: [] },
        { figure: 'granny', name: 'Granny', isHero: false, outfit: [] },
        { figure: 'tall', name: 'Tall', isHero: false, outfit: [] },
      ])
      expect(wardrobeOf({ data: null, spriteSets: new Map() }, 'en').wearers).toStrictEqual([])
    })

    await it('offers clothes as large as the figure stands in the game, and no other sheet', async () => {
      const fitting = (figure: string) => wardrobe.fitting(figure).map(({ id }) => id)
      expect(fitting('child')).toStrictEqual(['apron', 'cape'])
      expect(fitting('tall')).toStrictEqual(['gown'])
      expect(fitting('gone')).toStrictEqual([])
      const shrunk = new Map([...game.spriteSets, sheet('small', 'character', 32, 16)])
      expect(wardrobeOf({ ...game, spriteSets: shrunk }, 'en').fitting('small')).toStrictEqual([])
    })

    await it('shows the heroes at once, and offers the item to others only once it has a picture that fits', async () => {
      const bare = wearerLines(wardrobe, [])
      expect(bare.own.map(({ name, spriteSetId, canChoose }) => [name, spriteSetId, canChoose])).toStrictEqual([
        ['Nia, Tom', null, true],
        ['Ada', null, true],
      ])
      expect(bare.alsoFor).toStrictEqual([])

      const worn = wearerLines(wardrobe, [{ figure: 'child', spriteSetId: 'apron' }])
      expect(worn.own.map(({ spriteSetId }) => spriteSetId)).toStrictEqual(['apron', null])
      const onlyThat: Wardrobe = { ...wardrobe, fitting: () => [{ id: 'apron', name: 'Apron' }] }
      const [nia, ada] = wearerLines(onlyThat, [{ figure: 'child', spriteSetId: 'apron' }]).own
      expect([nia.canChoose, ada.canChoose]).toStrictEqual([false, true])
      expect(worn.alsoFor).toStrictEqual([
        { figure: 'granny', name: 'Granny', isHero: false, outfit: [], spriteSetId: 'apron' },
      ])
    })

    await it('asks first for whoever has the item on, before there is a picture of it', async () => {
      const outfit = { type: 'outfit', body: 'apron-item', hand: 'spoon' }
      const [granny, ...others] = game.data.entityLibrary
      const dressed = { ...granny, states: [{ id: 'feast', when: { type: 'all', of: [] }, components: [outfit] }] }
      const data = { ...game.data, entityLibrary: [dressed as EntityDefinition, ...others] }
      const asked = (itemId?: string) =>
        wearerLines(wardrobeOf({ ...game, data }, 'en'), [], itemId).own.map(({ name }) => name)
      expect(asked('apron-item')).toStrictEqual(['Nia, Tom', 'Ada', 'Granny'])
      expect([asked('hat'), asked()]).toStrictEqual([
        ['Nia, Tom', 'Ada'],
        ['Nia, Tom', 'Ada'],
      ])
    })

    await it('lets one draw for a figure, and go on with clothes that only stand', async () => {
      const frame = { spriteId: 0, duration: 100 }
      const [, { data }] = sheet('apron', 'clothes')
      const moving = (id: string, role: string, frames: (typeof frame)[]) =>
        [id, { data: { ...data, characterAnimations: [{ id: role, frames }] } as SpriteSetData }] as const
      const more = [
        sheet('large', 'character', 96),
        moving('still', 'idle-down', [frame]),
        moving('walking', 'walk-down', [frame]),
        moving('breathing', 'idle-down', [frame, frame]),
      ]
      const { canDraw } = wardrobeOf({ ...game, spriteSets: new Map([...game.spriteSets, ...more]) }, 'en')
      const can = [canDraw('child', null), canDraw('child', 'still'), canDraw('tall', null)]
      expect(can).toStrictEqual([true, true, true])
      // Steps somebody drew elsewhere would be lost, and there is nobody to draw for.
      const cannot = [canDraw('child', 'walking'), canDraw('child', 'breathing'), canDraw('large', null)]
      expect([...cannot, canDraw('gone', null)]).toStrictEqual([false, false, false, false])
    })

    await it('shows somebody else among them once they wear it', async () => {
      const sheets = wornBy([{ figure: 'child', spriteSetId: 'apron' }], 'granny', 'apron')
      const { own, alsoFor } = wearerLines(wardrobe, sheets)
      expect(own.map(({ figure }) => figure)).toStrictEqual(['child', 'curls', 'granny'])
      expect(alsoFor).toStrictEqual([])
    })

    await it('puts one on, changes it and takes it off, and leaves the others alone', async () => {
      const other = { figure: 'granny', spriteSetId: 'cape' }
      const on = wornBy([other], 'child', 'apron')
      expect(on).toStrictEqual([other, { figure: 'child', spriteSetId: 'apron' }])
      expect(wornBy(on, 'granny', 'apron')[0]).toStrictEqual({ figure: 'granny', spriteSetId: 'apron' })
      expect(wornBy(on, 'child', null)).toStrictEqual([other])
      expect(wornBy([other], 'child', null)).toStrictEqual([other])
    })

    await it('says who else would look different', async () => {
      const apron = (figure: string) => ({ figure, spriteSetId: 'apron' })
      const items = [
        { id: 'work', look: { sheets: [apron('granny')] } },
        { id: 'feast', look: { sheets: [apron('child'), { figure: 'granny', spriteSetId: 'cape' }] } },
        { id: 'bread' },
      ]
      const use = (itemId: string, ...sheets: { figure: string; spriteSetId: string }[]) =>
        clothesUse('apron', { itemId, sheets }, items)
      // What the form holds counts, not what its item was saved with.
      expect(use('work', apron('child'))).toStrictEqual({ items: 2, figures: ['child'], isShared: true })
      expect(clothesUse('apron', { itemId: 'feast', sheets: [apron('child')] }, items.slice(1))).toStrictEqual({
        items: 1,
        figures: ['child'],
        isShared: false,
      })
      expect(clothesUse('apron', { itemId: 'new', sheets: [apron('child'), apron('curls')] }, [])).toStrictEqual({
        items: 1,
        figures: ['child', 'curls'],
        isShared: true,
      })
    })
  })
}
