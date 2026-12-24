/** The first-steps card in a real scene editor. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('first-steps card', async () => {
    const probe = isGjs ? await import('./first-steps-card.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the card keeps clear of the buttons')
      return
    }

    await it('covers no button and needs two lines at most', async () => {
      for (const [layout, width, height] of [
        ['phone', 360, 640],
        ['wide', 1280, 720],
      ] as const) {
        const rig = new probe.FirstStepsRig(layout, width, height)
        expect(rig.shown).toBe(true)
        expect(rig.covered()).toStrictEqual([])
        expect(rig.lines).toBeLessThanOrEqual(2)
        expect(rig.cut).toBe(false)
        rig.close()
      }
    })

    await it('is away in a run, in a pick and while the sheet is up', async () => {
      const rig = new probe.FirstStepsRig('phone', 360, 640)
      const { editor } = rig
      editor.setPlaying(true)
      expect(rig.shown).toBe(false)
      editor.setPlaying(false)
      expect(rig.shown).toBe(true)
      editor.setPicking('arrival')
      expect(rig.shown).toBe(false)
      editor.setPicking(null)
      editor.openSheet()
      expect(rig.shown).toBe(false)
      editor.collapseSheet()
      expect(rig.shown).toBe(true)
      rig.show(null)
      expect(rig.shown).toBe(false)
      rig.close()
    })

    await it('has the tab of the Selected page to point at', async () => {
      const words = probe.selectedTabWords()
      expect(words.includes('Selected')).toBe(true)
      expect(words.includes('Layers')).toBe(false)
    })

    await it('folds and unfolds by keyboard, and the focus stays on it', async () => {
      const rig = new probe.FirstStepsRig('phone', 360, 640)
      rig.focusCard()
      rig.press()
      rig.tab()
      rig.press()
      rig.press()
      rig.press()
      expect(rig.heard).toStrictEqual(['help', 'fold', 'unfold', 'help'])
      rig.close()
    })
  })
}
