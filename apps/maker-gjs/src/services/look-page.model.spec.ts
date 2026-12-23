import { describe, expect, it } from '@gjsify/unit'
import { BUILT_IN_SKIN_IDS, type UiSkin, uiSkinErrors } from '@pixelrpg/engine'

import {
  LOOK_TINTS,
  lookChoices,
  usableSkin,
  withDefaultColours,
  withPicture,
  withSkin,
  withTint,
} from './look-page.model.ts'

const image = { id: 'sheet', path: 'ui/sheet.png', type: 'image' as const }

export default async () => {
  await describe('what the Look page marks', async () => {
    await it('is what a game without a look is drawn with', async () => {
      expect(lookChoices(undefined)).toStrictEqual({
        base: { kind: 'built-in', id: 'plain' },
        tint: { kind: 'none', colour: null },
        cut: null,
        ownTextColours: false,
      })
    })

    await it('is each skin and each colour it offers', async () => {
      for (const id of BUILT_IN_SKIN_IDS) expect(lookChoices({ base: id }).base).toStrictEqual({ kind: 'built-in', id })
      for (const { id, colour } of LOOK_TINTS) {
        expect(lookChoices({ base: 'plain', tint: colour.toUpperCase() }).tint).toStrictEqual({
          kind: 'offered',
          id,
          colour,
        })
      }
    })

    await it('says so when the project has something the page does not offer', async () => {
      expect(lookChoices({ base: 'paper', tint: '#123456' }).tint).toStrictEqual({ kind: 'own', colour: '#123456' })
      expect(lookChoices({ base: 'paper', image }).base).toStrictEqual({ kind: 'own-picture' })
      expect(lookChoices({ base: 'of-tomorrow' }).base).toStrictEqual({ kind: 'unknown' })
      expect(lookChoices({ base: 'paper', palette: { text: '#000000' } }).ownTextColours).toBe(true)
    })
  })

  await describe('a tap on the Look page', async () => {
    const everything = {
      base: 'of-tomorrow',
      tint: '#123456',
      insets: 6,
      edges: 'stretch',
      palette: { text: '#000000' },
      sparkle: 3,
    } as UiSkin

    await it('changes that one thing and keeps the rest', async () => {
      expect(withSkin(everything, 'wood')).toStrictEqual({ ...everything, base: 'wood' })
      expect(withTint(everything, '#3584e4')).toStrictEqual({ ...everything, tint: '#3584e4' })
      const { tint: _tint, ...noTint } = everything
      expect(withTint(everything, null)).toStrictEqual(noTint)
      const { palette: _palette, ...noPalette } = everything
      expect(withDefaultColours(everything)).toStrictEqual(noPalette)
    })

    await it('starts an own picture without a colour and says how it is cut up', async () => {
      const { tint: _tint, ...noTint } = everything
      const own = withPicture(everything, image)
      expect(own).toStrictEqual({ ...noTint, image })
      expect(lookChoices(own).cut).toStrictEqual({ insets: 6, edges: 'stretch' })
      expect(lookChoices(withPicture({ base: 'plain' }, image)).cut).toStrictEqual({ insets: 8, edges: 'tile' })
      expect(lookChoices(everything).cut).toBeNull()
    })

    await it('puts a skin in the place of an own picture and what belonged to it', async () => {
      expect(withSkin({ ...everything, image }, 'wood')).toStrictEqual({
        base: 'wood',
        tint: '#123456',
        sparkle: 3,
      } as never)
    })

    await it('is not refused because of a broken value in the file', async () => {
      const broken = { ...everything, tint: 'red', insets: 99, palette: { text: 'ink', dim: '#111111' } }
      expect(uiSkinErrors(broken).length).toBe(3)
      expect(usableSkin(broken)).toStrictEqual({
        base: 'of-tomorrow',
        edges: 'stretch',
        sparkle: 3,
        palette: { dim: '#111111' },
      } as never)
      for (const nonsense of [null, 7, [], {}, { base: 4, palette: 'x' }]) {
        expect(usableSkin(nonsense as never)).toStrictEqual({ base: 'plain' })
      }
    })
  })
}
