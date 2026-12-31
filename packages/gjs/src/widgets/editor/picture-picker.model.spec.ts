import type { ComponentSpec } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import {
  cellOfSprite,
  cellsCalled,
  cellsFound,
  groundsCalled,
  hasWord,
  meantOf,
  type PictureSetData,
  pictureFieldOf,
  shownSpriteId,
  spriteIdAtCell,
  withPicture,
} from './picture-picker.model.ts'

const tiles: PictureSetData = {
  columns: 3,
  sprites: [
    { id: 0, col: 0, row: 0 },
    { id: 4, col: 1, row: 1 },
  ],
}

const people: PictureSetData = {
  columns: 20,
  sprites: [],
  characterAnimations: [
    { id: 'idle-down', frames: [{ spriteId: 5 }] },
    { id: 'walk-down', frames: [{ spriteId: 6 }, { spriteId: 7 }] },
  ],
}

const spec = (fields: ComponentSpec['fields']) => ({ fields })

export default async () => {
  await describe('picture picker model', async () => {
    await it('takes a set field and a sprite number together', async () => {
      const set = { key: 'spriteSetId', label: 'Appearance', input: 'appearance-ref' as const }
      const number = { key: 'spriteId', label: 'Sprite index', input: 'int' as const }
      expect(pictureFieldOf(spec([set, number]))).toBe('spriteSetId')
      expect(pictureFieldOf(spec([{ ...set, input: 'sprite-ref' }, number]))).toBe('spriteSetId')
      expect(pictureFieldOf(spec([set]))).toBeNull()
      expect(pictureFieldOf(spec([number]))).toBeNull()
    })

    await it('finds an umlaut also as people type it without one', async () => {
      for (const typed of ['Brücke', 'Bruecke', 'brucke', 'Brue']) expect(hasWord('Alte Brücke', typed)).toBe(true)
      expect(hasWord('Alte Brücke', 'Bruecke', true)).toBe(true)
      expect(hasWord('Alte Brücke', 'Brue', true)).toBe(false)
      expect(hasWord('Stein', 'Ei')).toBe(false)
    })

    await it('shows the first frame of an animation, else the number', async () => {
      expect(shownSpriteId({ type: 'visual', spriteId: 0, animationId: 'idle-down' }, people)).toBe(5)
      expect(shownSpriteId({ type: 'visual', spriteId: 3, animationId: 'gone' }, people)).toBe(3)
      expect(shownSpriteId({ type: 'visual' }, tiles)).toBe(0)
    })

    await it('writes set and sprite in one step and keeps the rest', async () => {
      const data = { type: 'visual', spriteSetId: 'old', spriteId: 19, depth: 'behind' }
      expect(JSON.stringify(withPicture(data, 'spriteSetId', { spriteSetId: 'tiles', spriteId: 4 }, tiles))).toBe(
        JSON.stringify({ type: 'visual', spriteSetId: 'tiles', spriteId: 4, depth: 'behind' }),
      )
    })

    await it('changes nothing for the picture already shown', async () => {
      const data = { type: 'visual', spriteSetId: 'people', spriteId: 0, animationId: 'idle-down' }
      expect(withPicture(data, 'spriteSetId', { spriteSetId: 'people', spriteId: 5 }, people)).toBeNull()
    })

    await it('drops an animation that does not start with the picture', async () => {
      const data = { type: 'visual', spriteSetId: 'people', spriteId: 0, animationId: 'idle-down' }
      for (const spriteId of [0, 6, 7]) {
        const next = withPicture(data, 'spriteSetId', { spriteSetId: 'people', spriteId }, people)
        expect(next?.animationId).toBeUndefined()
        expect(next?.spriteId).toBe(spriteId)
      }
      const other = withPicture(data, 'spriteSetId', { spriteSetId: 'tiles', spriteId: 4 }, tiles)
      expect(other?.animationId).toBeUndefined()
    })

    await it('keeps an animation another set starts with the same picture', async () => {
      const data = { type: 'visual', spriteSetId: 'people', spriteId: 0, animationId: 'idle-down' }
      const next = withPicture(data, 'spriteSetId', { spriteSetId: 'twins', spriteId: 5 }, people)
      expect(next?.animationId).toBe('idle-down')
    })

    await it('maps cells and sprite numbers both ways', async () => {
      expect(spriteIdAtCell(tiles, 4)).toBe(4)
      expect(spriteIdAtCell(tiles, 1)).toBeNull()
      expect(cellOfSprite(tiles, 4)).toBe(4)
      expect(cellOfSprite(tiles, 9)).toBeNull()
    })

    await it('finds pictures by name, by tag and by the words for a tag', async () => {
      const sheet: PictureSetData = {
        columns: 3,
        sprites: [
          { id: 0, col: 0, row: 0, name: 'Tree', tags: ['nature', 'tree'] },
          { id: 1, col: 1, row: 0 },
          { id: 4, col: 1, row: 1, name: 'Red flower bed', tags: ['bed-red'] },
        ],
      }
      const german = (tag: string) => ({ tree: 'Baum Tanne', 'bed-red': 'Blumen Tannengrün rot' })[tag] ?? ''
      const found = (typed: string) => [...cellsCalled(sheet, typed, german)]
      expect(found('tree')).toStrictEqual([0])
      expect(found(' TANNE ')).toStrictEqual([0])
      expect(found('blume')).toStrictEqual([4])
      // The whole word is meant before a longer one.
      expect(found('tann')).toStrictEqual([0, 4])
      expect(found('dragon')).toStrictEqual([])
      // In the middle of "Tanne" and of "Tree": a word is found from its start.
      expect(found('anne')).toStrictEqual([])
      expect(found('ree')).toStrictEqual([])
      expect(found('flower bed')).toStrictEqual([4])
      expect(found('rot blumen')).toStrictEqual([4])
      expect(found('rot baum')).toStrictEqual([])
      expect(found(' ')).toStrictEqual([])
      expect(found('-')).toStrictEqual([])
    })

    await it('finds a picture by what its name is in another language', async () => {
      const sheet: PictureSetData = {
        columns: 2,
        sprites: [
          { id: 0, col: 0, row: 0, name: 'Bare tree' },
          { id: 1, col: 1, row: 0, name: 'House' },
        ],
      }
      const german = (text: string) => ({ 'Bare tree': 'Kahler Baum' })[text] ?? ''
      expect([...cellsCalled(sheet, 'kahler baum', german)]).toStrictEqual([0])
      expect([
        ...cellsFound(
          { id: 's', label: 'S', data: sheet },
          meantOf('Khaler', [{ id: 's', label: 'S', data: sheet }], [], german) ?? '',
          german,
        ),
      ]).toStrictEqual([0])
    })

    await it('finds a whole sheet by its name only where none of its pictures is called so', async () => {
      const data: PictureSetData = {
        columns: 2,
        sprites: [
          { id: 0, col: 0, row: 0, tags: ['tree'] },
          { id: 1, col: 1, row: 0 },
        ],
      }
      const words = (tag: string) => (tag === 'child' ? 'Kind Mädchen' : '')
      const found = (id: string, label: string, typed: string) => [...cellsFound({ id, label, data }, typed, words)]
      expect(found('wood', 'Tree house', 'tree')).toStrictEqual([0])
      expect(found('wood', 'Tree house', 'house')).toStrictEqual([0, 1])
      expect(found('people-child', 'Mia', 'mädchen')).toStrictEqual([])
      expect(found('child', 'Mia', 'mädchen')).toStrictEqual([0, 1])
      // One letter of a name is no word of it.
      expect(found('wood', 'Tree house', 'e')).toStrictEqual([])
    })

    await it('knows what was meant by a word with a slip in it', async () => {
      const data: PictureSetData = {
        columns: 2,
        sprites: [
          { id: 0, col: 0, row: 0, tags: ['tree'] },
          { id: 1, col: 1, row: 0, tags: ['house'] },
        ],
      }
      const sheet = { id: 'wood', label: 'Wood', data }
      const water = { id: 'water', name: 'Water' }
      const words = (tag: string) => ({ tree: 'Baum Bäume', house: 'Haus', water: 'Wasser' })[tag] ?? ''
      const meant = (typed: string) => meantOf(typed, [sheet], [water], words)
      expect([...cellsFound(sheet, meant('Huas') ?? '', words)]).toStrictEqual([1])
      expect([...cellsFound(sheet, meant('Baumm') ?? '', words)]).toStrictEqual([0])
      expect(groundsCalled([water], meant('Waser') ?? '', words)).toStrictEqual([water])
      expect(meant('Drache')).toBe(null)
    })

    await it('finds ground brushes by name and by the words for their id', async () => {
      const grounds = [
        { id: 'water', name: 'Wasser' },
        { id: 'pool', name: 'Becken' },
        { id: 'custom', name: 'Wasserfall' },
      ]
      const words = (tag: string) => ({ water: 'Wasser See', pool: 'Becken Wasser' })[tag] ?? ''
      const found = (typed: string) => groundsCalled(grounds, typed, words).map(({ id }) => id)
      expect(found('wasser')).toStrictEqual(['water', 'pool'])
      expect(found('wass')).toStrictEqual(['water', 'pool', 'custom'])
      expect(found('see')).toStrictEqual(['water'])
      expect(found('sand')).toStrictEqual([])
    })

    await it('leaves out ground that only begins like the word where a picture is called just so', async () => {
      const grounds = [
        { id: 'mat', name: 'Türkise Matte' },
        { id: 'sill', name: 'Tür Schwelle' },
      ]
      const door = { columns: 1, sprites: [{ id: 0, col: 0, row: 0, tags: ['door'] }] }
      const wordsOf = (tag: string) => (tag === 'door' ? 'Tür' : '')
      const found = (typed: string, own = grounds) => groundsCalled(own, typed, wordsOf, door).map(({ id }) => id)
      expect(found('Tür')).toStrictEqual(['sill'])
      expect(found('Tür', grounds.slice(0, 1))).toStrictEqual([])
      expect(found('Türk')).toStrictEqual(['mat'])
    })
  })
}
