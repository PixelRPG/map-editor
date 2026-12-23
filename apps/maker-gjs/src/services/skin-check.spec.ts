import { describe, expect, it } from '@gjsify/unit'
import { type GameProjectData, paintBaseSkin, resolveUiSkin, type UiSkin } from '@pixelrpg/engine'

import { hardToReadOn, SkinCheck, useDefaultColours } from './skin-check.ts'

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
  })

  await describe('useDefaultColours', async () => {
    await it('drops only the colours, and Undo brings them back', async () => {
      const before: UiSkin = { base: 'wood', tint: '#336699', palette: { text: '#000000' } }
      const data = { ui: { skin: before } } as GameProjectData
      const edits: unknown[] = []
      let undo = () => {}
      const store = {
        data,
        setUi: (edit: { section: 'skin'; value: UiSkin | null }) => {
          edits.push(edit)
          return true
        },
      }
      useDefaultColours(store, { reportDefaultColours: (run) => (undo = run) })
      expect(edits).toStrictEqual([{ section: 'skin', value: { base: 'wood', tint: '#336699' } }])
      undo()
      expect(edits[1]).toStrictEqual({ section: 'skin', value: before })
    })
  })
}
