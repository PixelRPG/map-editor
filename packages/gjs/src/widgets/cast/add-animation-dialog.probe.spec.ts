/**
 * The animation editor on its real controls. Needs GTK and a display, so
 * it skips (counted as ignored) under the node target and headless runners.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('animation editor', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    const probe = isGjs ? await import('./add-animation-dialog.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the dialog')
      return
    }
    const walk = () => ({ id: 'walk-down', frames: [6, 7, 8].map((spriteId) => ({ spriteId, duration: 200 })) })
    const sprites = (run: { saved: { frames: { spriteId: number }[] } | null }) =>
      run.saved?.frames.map((frame) => frame.spriteId) ?? null

    await it('hands out nothing after taps on pictures alone', async () => {
      expect(probe.runDialog(walk(), [{ tap: 1 }, { tap: 1 }, { tap: 2 }]).saved).toBeNull()
    })

    await it('takes a drawing from a file, as tall as the figure, and hands it out with the walk', async () => {
      expect(probe.takeDrawing([])).toStrictEqual({ frames: [0, 1], pictures: [{ id: 1, size: [45, 60] }] })
      // Taken out again it is no picture of the figure, and nothing has changed.
      expect(probe.takeDrawing(['undo'])).toBeNull()
      expect(probe.takeDrawing(['remove', 'longer'])).toStrictEqual({ frames: [0], pictures: [] })
    })

    await it('does what each button says to the selected picture', async () => {
      expect(sprites(probe.runDialog(walk(), [{ tap: 1 }, 'remove']))).toStrictEqual([6, 8])
      expect(sprites(probe.runDialog(walk(), [{ tap: 1 }, 'copy']))).toStrictEqual([6, 7, 7, 8])
      expect(sprites(probe.runDialog(walk(), [{ tap: 1 }, 'earlier']))).toStrictEqual([7, 6, 8])
      expect(sprites(probe.runDialog(walk(), [{ tap: 1 }, 'later']))).toStrictEqual([6, 8, 7])
      const timed = probe.runDialog(walk(), [{ tap: 1 }, 'longer', { tap: 2 }, 'shorter'])
      expect(timed.saved?.frames.map((frame) => frame.duration)).toStrictEqual([200, 250, 150])
    })

    await it('says so when the last picture is taken out, but not of one that never had any', async () => {
      expect(sprites(probe.runDialog(walk(), ['remove', 'remove', 'remove']))).toStrictEqual([])
      expect(probe.runDialog({ id: 'walk-up', frames: [] }, []).saved).toBeNull()
      expect(probe.runDialog(undefined, []).saved).toBeNull()
    })

    await it('asks for no name where the game knows one, and gives that name to no other', async () => {
      const carrying = probe.runDialog({ id: 'carry-down', frames: [] }, [{ pick: 3, as: 'add' }])
      expect([carrying.title, carrying.nameShown, carrying.saved?.id]).toStrictEqual([
        'Carry down',
        false,
        'carry-down',
      ])
      const own = probe.runDialog(undefined, [{ pick: 3, as: 'add' }], { name: 'carry-down' })
      expect([own.nameShown, own.saved?.id]).toStrictEqual([true, 'carry-down 2'])
    })

    await it('takes everything back with Undo', async () => {
      expect(probe.runDialog(walk(), ['remove', 'copy', 'later', 'undo', 'undo', 'undo']).saved).toBeNull()
    })

    await it('adds at the end, swaps in place, and closes the sheet after one pick', async () => {
      const added = probe.runDialog(walk(), [{ pick: 9, as: 'add' }])
      expect(sprites(added)).toStrictEqual([6, 7, 8, 9])
      expect(added.sheetOpen).toBe(false)
      expect(sprites(probe.runDialog(walk(), [{ tap: 1 }, { pick: 9, as: 'swap' }]))).toStrictEqual([6, 9, 8])
      const both = [
        { pick: 9, as: 'swap' as const },
        { pick: 5, as: 'add' as const },
      ]
      expect(sprites(probe.runDialog(walk(), both))).toStrictEqual([9, 7, 8, 5])
    })

    await it('fills an empty role without asking for a name', async () => {
      const run = probe.runDialog({ id: 'walk-up', frames: [] }, [{ pick: 1, as: 'add' }])
      expect(run.title).toBe('Walk up')
      expect(run.nameShown).toBe(false)
      expect(run.saved).toStrictEqual({ id: 'walk-up', frames: [{ spriteId: 1, duration: 200 }] })
    })

    await it('has a name for a new animation, typed or not', async () => {
      const named = (options: { name?: string; known?: string[] }) => {
        const run = probe.runDialog(undefined, [{ pick: 1, as: 'add' }], options)
        return [run.nameShown, run.saved?.id]
      }
      expect(named({})).toStrictEqual([true, 'New animation'])
      expect(named({ known: ['New animation'] })).toStrictEqual([true, 'New animation 2'])
      expect(named({ name: '' })).toStrictEqual([true, 'New animation'])
      expect(named({ name: 'walk-up' })).toStrictEqual([true, 'walk-up 2'])
      expect(named({ name: 'Jump' })).toStrictEqual([true, 'Jump'])
    })

    await it('fits the row for the selected picture on a phone in German', async () => {
      const row = probe.germanActionRow()
      expect(row.words).toContain('Entfernen')
      expect(row.width).toBeLessThan(329)
      expect(row.lowest).toBeGreaterThan(47)
    })
  })
}
