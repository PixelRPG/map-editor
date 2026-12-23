/**
 * "What is it?" on the real brush dialog. Needs GTK and a display, so it
 * skips (counted as ignored) under the node target and headless runners.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('brush dialog: what is it?', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    const probe = isGjs ? await import('./terrain-define-dialog.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the row')
      return
    }
    const water = { 1: 'water', 2: 'water', 3: 'water' }

    await it('marks the one surface the tiles have, and saving without a pick says nothing about it', async () => {
      const run = probe.runBrushDialog(water)
      expect(run.marked).toBe('Water')
      expect(run.entries).toHaveLength(8)
      expect(run.draft?.surface).toBeUndefined()
    })

    await it('shows "Different" for tiles that disagree and leaves them alone', async () => {
      const run = probe.runBrushDialog({ 1: 'water' })
      expect(run.marked).toBe('Different')
      expect(run.entries).toHaveLength(9)
      expect(run.subtitle).toBe('Pick one for all tiles')
      expect(run.draft !== null).toBe(true)
      expect(run.draft?.surface).toBeUndefined()
    })

    await it('answers for every tile of the brush, those that only count as it too', async () => {
      const run = probe.runBrushDialog({ 1: 'water' }, { pick: 'Sand' })
      expect(run.draft?.surface).toBe('sand')
      expect(run.draft?.spriteIds).toStrictEqual([1, 2, 3])
    })

    await it('says that some tiles are walls, and writes none while the switch is not moved', async () => {
      const run = probe.runBrushDialog(water, { walls: [3] })
      expect(run.walkOn).toBe(false)
      expect(run.walkSubtitle).toBe('Some tiles are walls')
      expect(run.draft !== null).toBe(true)
      expect(run.draft?.walkable).toBeUndefined()
    })

    await it('writes a moved switch for every tile, those that only count as it too', async () => {
      const run = probe.runBrushDialog(water, { walls: [1, 2, 3], walk: [true] })
      expect(run.walkSubtitle).toBe('')
      expect(run.draft?.walkable).toBe(true)
      expect(run.draft?.spriteIds).toStrictEqual([1, 2, 3])
    })

    await it('takes a switch moved there and back as the answer', async () => {
      expect(probe.runBrushDialog(water, { walls: [3], walk: [true, false] }).draft?.walkable).toBe(false)
    })

    await it('keeps what the tiles of a new brush agree on, and settles those that do not', async () => {
      expect(probe.runBrushDialog(water, { isNew: true, walls: [1, 2] }).draft?.walkable).toBeUndefined()
      const mixed = probe.runBrushDialog(water, { isNew: true, walls: [2] })
      expect(mixed.walkSubtitle).toBe('Also changes tiles of the brush Water\nAll tiles become walls')
      expect(mixed.draft?.walkable).toBe(false)
    })

    await it('writes nothing when the dialog is closed instead', async () => {
      expect(probe.runBrushDialog(water, { pick: 'Sand', save: false }).draft).toBeNull()
    })
  })
}
