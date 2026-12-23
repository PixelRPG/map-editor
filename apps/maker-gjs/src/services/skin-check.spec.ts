import { describe, expect, it } from '@gjsify/unit'
import {
  BUILT_IN_SKIN_IDS,
  type GameProjectData,
  paintBaseSkin,
  resolveUiSkin,
  SKIN_SHEET_SIZE,
  type UiSkin,
} from '@pixelrpg/engine'

import { withLetters } from './look-page.model.ts'
import { hardToReadOn, lettersOn, SkinCheck } from './skin-check.ts'

const hard = (skin: UiSkin) => hardToReadOn(paintBaseSkin(resolveUiSkin(skin)), skin)
const resource = (skin: UiSkin) => ({
  data: { ui: { skin } } as GameProjectData,
  resolvePath: (path: string) => `file:///nowhere/${path}`,
})
const image = { id: 'sheet', path: 'ui/sheet.png', type: 'image' as const }

export default async () => {
  await describe('hardToReadOn', async () => {
    await it('looks at each colour the project chose', async () => {
      expect(hard({ base: 'plain' })).toBe(false)
      expect(hard({ base: 'plain', palette: { text: '#ffffff', dim: '#aaaaaa', accent: '#ffcc66' } })).toBe(false)
      for (const key of ['text', 'dim', 'accent']) {
        expect(hard({ base: 'plain', palette: { [key]: '#303850' } })).toBe(true)
      }
    })

    await it('measures on the window the skin draws', async () => {
      expect(hard({ base: 'night', palette: { text: '#ffffff' } })).toBe(false)
      expect(hard({ base: 'paper', palette: { text: '#ffffff' } })).toBe(true)
      expect(hard({ base: 'paper', palette: { text: '#000000' } })).toBe(false)
    })

    await it('leaves out a colour that is not drawn', async () => {
      expect(hard({ base: 'plain', palette: { text: 'nonsense' } })).toBe(false)
      expect(hard({ base: 'plain', palette: { shadow: '#15192b' } })).toBe(false)
    })
  })

  await describe('lettersOn', async () => {
    const on = (sheet: string, skin: UiSkin) =>
      lettersOn({ skin: resolveUiSkin(skin), picture: paintBaseSkin(resolveUiSkin({ base: sheet })) })

    await it('finds nothing wrong with a skin and its own letters', async () => {
      for (const base of BUILT_IN_SKIN_IDS) expect(on(base, { base })).toStrictEqual({ hard: false, offer: null })
    })

    await it('offers the set that can be read on the picture', async () => {
      expect(on('paper', { base: 'plain' })).toStrictEqual({ hard: true, offer: 'dark' })
      expect(on('wood', { base: 'paper' })).toStrictEqual({ hard: true, offer: 'light' })
      for (const [sheet, letters] of [
        ['paper', 'dark'],
        ['wood', 'light'],
      ] as const) {
        expect(on(sheet, withLetters({ base: 'night' }, letters)).hard).toBe(false)
      }
    })

    await it('offers nothing when neither set can be read', async () => {
      const { width, height } = SKIN_SHEET_SIZE
      const picture = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(128) }
      expect(lettersOn({ skin: resolveUiSkin(undefined), picture })).toStrictEqual({ hard: true, offer: null })
    })
  })

  await describe('SkinCheck', async () => {
    await it('answers at once for a built-in picture', async () => {
      const check = new SkinCheck(() => {})
      expect(check.hardToRead(resource({ base: 'paper' }))).toBe(false)
      expect(check.hardToRead(resource({ base: 'paper', palette: { text: '#ffffff' } }))).toBe(true)
    })

    await it('says nothing while an own picture loads, and takes the base picture when it cannot be used', async () => {
      const skin: UiSkin = { base: 'paper', image, palette: { text: '#ffffff' } }
      let check: SkinCheck | null = null
      await new Promise<void>((loaded) => {
        check = new SkinCheck(loaded)
        expect(check.hardToRead(resource(skin))).toBe(false)
      })
      expect((check as unknown as SkinCheck).hardToRead(resource(skin))).toBe(true)
    })

    await it('hands out one drawn skin until the look changes', async () => {
      const check = new SkinCheck(() => {})
      const paper = check.drawnSkin(resource({ base: 'paper' }))
      expect(paper.skin.base).toBe('paper')
      expect(check.drawnSkin(resource({ base: 'paper' }))).toBe(paper)
      expect(check.drawnSkin(resource({ base: 'paper', tint: '#3584e4' })) === paper).toBe(false)
    })
  })
}
