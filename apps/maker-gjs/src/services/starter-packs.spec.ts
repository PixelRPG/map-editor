import { describe, expect, it } from '@gjsify/unit'
import type { CreditEntry, SpriteSetData, SpriteSetReference } from '@pixelrpg/engine'

import {
  attachSpriteSetReference,
  cellOfPicture,
  coverOf,
  mapReferenceForSpriteSet,
  mergePackCredit,
  parseStarterPacks,
  shelfModel,
  type StarterPack,
} from './starter-packs.ts'

const credit: CreditEntry = { id: 'roguelike-pack', role: 'art', name: 'Pack by Someone', license: 'CC0' }
const pack: StarterPack = {
  id: 'roguelike',
  name: 'Roguelike',
  spriteSet: 'a/b.json',
  license: 'CC0',
  credit,
  pictures: {},
}

export default async () => {
  await describe('parseStarterPacks', async () => {
    await it('reads a complete entry', async () => {
      expect(parseStarterPacks({ packs: [pack] })).toStrictEqual([pack])
    })

    await it('knows a figure from ground to paint with', async () => {
      const read = (figure: unknown) => parseStarterPacks({ packs: [{ ...pack, figure }] })[0].figure
      expect(read(true)).toBe(true)
      expect(read('yes')).toBe(undefined)
    })

    await it('keeps the pictures that name one or two sprites and drops the rest', async () => {
      const pictures = { chest: [3, 4], sign: [5], door: [], inn: [1, 2, 3], shop: [-1], item: 'x' }
      const [parsed] = parseStarterPacks({ packs: [{ ...pack, pictures }] })
      expect(parsed.pictures).toStrictEqual({ chest: [3, 4], sign: [5] })
    })

    await it('keeps a cover that is a block of tiles', async () => {
      const read = (cover: unknown) => parseStarterPacks({ packs: [{ ...pack, cover }] })[0].cover
      expect(read({ col: 1, row: 0, columns: 2, rows: 1 })).toStrictEqual({ col: 1, row: 0, columns: 2, rows: 1 })
      expect(read({ col: 1, row: 0, columns: 0, rows: 1 })).toBe(undefined)
      expect(read({ col: 1, row: 0 })).toBe(undefined)
      expect(read('house')).toBe(undefined)
    })

    await it('drops entries that are half-made, escape games/ or repeat an id', async () => {
      const broken = [
        { ...pack, id: 'Bad Id' },
        { ...pack, id: 'no-credit', credit: undefined },
        { ...pack, id: 'no-name', name: ' ' },
        { ...pack, id: 'up', spriteSet: '../x.json' },
        { ...pack, id: 'abs', spriteSet: '/etc/x.json' },
        { ...pack, id: 'bad-role', credit: { ...credit, role: 'wizard' } },
        pack,
        { ...pack, name: 'Second' },
      ]
      expect(parseStarterPacks({ packs: broken })).toStrictEqual([pack])
    })

    await it('survives a file that is not a catalogue', async () => {
      expect(parseStarterPacks(null)).toStrictEqual([])
      expect(parseStarterPacks({ packs: 'x' })).toStrictEqual([])
    })

    await it('keeps only an http(s) credit link', async () => {
      const [parsed] = parseStarterPacks({ packs: [{ ...pack, credit: { ...credit, url: 'javascript:alert(1)' } }] })
      expect(parsed.credit.url).toBe(undefined)
    })
  })

  await describe('a pack that only comes along', async () => {
    await it('says so', async () => {
      const [plain, companion] = parseStarterPacks({ packs: [pack, { ...pack, id: 'gold-key', companion: true }] })
      expect([plain.companion, companion.companion]).toStrictEqual([undefined, true])
    })
  })

  await describe('shelfModel', async () => {
    await it('tells new, attach and added apart', async () => {
      const none = new Set<string>()
      const has = new Set(['roguelike'])
      expect(shelfModel([pack], none, none)[0].state).toBe('new')
      expect(shelfModel([pack], has, none)[0].state).toBe('attach')
      expect(shelfModel([pack], has, has)[0].state).toBe('added')
    })

    await it('says who is a figure', async () => {
      const [ground, somebody] = shelfModel([pack, { ...pack, id: 'owl', figure: true }], new Set(), null)
      expect([ground.figure, somebody.figure]).toStrictEqual([undefined, true])
    })

    await it('answers from the project alone when no map is open', async () => {
      expect(shelfModel([pack], new Set(['roguelike']), null)[0].state).toBe('added')
      expect(shelfModel([pack], new Set(), null)[0].state).toBe('new')
    })
  })

  await describe('coverOf', async () => {
    const sheet = {
      columns: 4,
      rows: 3,
      spriteWidth: 16,
      spriteHeight: 16,
      spacing: 1,
      sprites: [{ id: 3, col: 3, row: 0 }],
    } as unknown as SpriteSetData

    await it('is the block of tiles with the gaps between them, and nothing off the sheet', async () => {
      const cover = { col: 1, row: 1, columns: 3, rows: 2 }
      expect(coverOf({ cover, pictures: {} }, sheet)).toStrictEqual({ x: 17, y: 17, width: 50, height: 33 })
      expect(coverOf({ cover: { ...cover, columns: 4 }, pictures: {} }, sheet)).toBe(undefined)
    })

    await it('is a figure that looks at you, and the whole sheet for others', async () => {
      const at = coverOf({ figure: true, pictures: { npc: [3] } }, sheet)
      expect([at?.x, at?.y, at?.width]).toStrictEqual([51, 0, 16])
      expect(coverOf({ pictures: { sign: [3] } }, sheet)).toBe(undefined)
    })
  })

  await describe('mergePackCredit', async () => {
    await it('appends the credit once', async () => {
      const once = mergePackCredit([], credit)
      expect(once).toStrictEqual([credit])
      expect(mergePackCredit(once, credit)).toBe(once)
    })

    await it('does not repeat a credit typed in by hand', async () => {
      const typed: CreditEntry[] = [{ id: 'credit-abc123', role: 'art', name: 'pack by someone' }]
      expect(mergePackCredit(typed, credit)).toBe(typed)
    })

    await it("keeps other people's credits", async () => {
      const other: CreditEntry = { id: 'x', role: 'music', name: 'Someone Else' }
      expect(mergePackCredit([other], credit)).toStrictEqual([other, credit])
    })
  })

  await describe('attachSpriteSetReference', async () => {
    await it('adds the set to a map once', async () => {
      const ref = mapReferenceForSpriteSet('roguelike', 1768)
      expect(ref.path).toBe('../spritesets/roguelike.json')
      const once = attachSpriteSetReference([], ref)
      expect(once).toStrictEqual([ref])
      expect(attachSpriteSetReference(once, ref)).toBe(once)
    })

    await it('keeps the sets the map already has', async () => {
      const other: SpriteSetReference = {
        id: 'water',
        path: '../spritesets/water.json',
        type: 'spriteset',
        firstGid: 1,
      }
      const ref = mapReferenceForSpriteSet('roguelike', 1025)
      expect(attachSpriteSetReference([other], ref)).toStrictEqual([other, ref])
    })
  })

  await describe('cellOfPicture', async () => {
    await it('steps over the gaps between the tiles and the border around them', async () => {
      const sheet = {
        columns: 3,
        rows: 2,
        spriteWidth: 16,
        spriteHeight: 16,
        sprites: [{ id: 5, col: 2, row: 1 }],
      } as unknown as SpriteSetData
      const at = (gaps: Partial<SpriteSetData>) => {
        const cell = cellOfPicture({ ...sheet, ...gaps }, 5)
        return [cell?.x, cell?.y]
      }
      expect(at({})).toStrictEqual([32, 16])
      expect(at({ spacing: 1, margin: 2 })).toStrictEqual([36, 19])
      expect(cellOfPicture(sheet, 4)).toBe(undefined)
    })
  })
}
