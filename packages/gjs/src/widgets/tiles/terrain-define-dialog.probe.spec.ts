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
      expect(run.draft?.surface).toStrictEqual({ spriteIds: [1, 2, 3], value: 'sand' })
    })

    await it('writes nothing when the dialog is closed instead', async () => {
      expect(probe.runBrushDialog(water, { pick: 'Sand', save: false }).draft).toBeNull()
    })
  })
}
