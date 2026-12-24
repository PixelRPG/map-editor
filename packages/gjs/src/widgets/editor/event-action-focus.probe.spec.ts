/**
 * An edit that arrives while somebody types in an action list (a peer
 * renaming a routine, say) redraws the rows. The focus and the cursor must
 * stay where they were. Needs GTK and a display, like the other probes.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('EventActionListEditor — focus across an outside edit', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./event-action-focus.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the typed-in row keeps focus and cursor')
      return
    }

    await it('keeps the focus and the cursor when the routine names change', async () => {
      const result = probe.focusAcrossRename()
      expect(result.redrawn).toBe(true)
      expect(result.focusedText).toBe('Hello there')
      expect(result.cursor).toBe(3)
    })

    await it('renames a looked-at thing on its row and keeps the cursor', async () => {
      const result = probe.focusAcrossThingRename()
      expect(result.title).toBe('Look at Chest')
      expect(result.focusedText).toBe('Hello there')
      expect(result.cursor).toBe(3)
    })

    await it('closes the step rows when a step is inserted elsewhere and keeps the focus on the page', async () => {
      const result = probe.focusAcrossStepInsert()
      expect(result.wasOpen).toBe(1)
      expect(result.open).toBe(0)
      expect(result.focusInList).toBe(true)
    })

    await it('shows an action of a newer version and leaves it as it was', async () => {
      const { title, skipped, info, stored } = probe.openNewerAction()
      expect([title, skipped, info]).toStrictEqual(['From a newer version', true, 'This app does not know this action'])
      expect(stored).toStrictEqual([
        { id: 'f', type: 'fly', height: 3 },
        { id: 'w', type: 'wait', ms: 700 },
      ])
    })

    await it('keeps the open card when the project changes but its components do not', async () => {
      expect(probe.cardAcrossProjectChange('flag')).toStrictEqual({ kept: true, open: true })
    })

    await it('shows the words of a sign first and keeps the order they are stored in', async () => {
      const { first, stored } = probe.editFirstCardOfSign()
      expect(first).toBe('Dialogue')
      expect(stored).toStrictEqual([
        { type: 'collision' },
        { type: 'trigger', on: 'action-button' },
        { type: 'dialogue', lines: ['New'] },
      ])
    })

    await it('rebuilds when a component is switched off', async () => {
      expect(probe.cardAcrossProjectChange('system-off').kept).toBe(false)
    })
  })

  await describe('EventActionListEditor — the end of the game', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./event-action-focus.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the card of the end')
      return
    }
    const LATE = 'Nothing after this happens. Move this step to the bottom.'

    await it('leads to the credits', async () => {
      const { rows, went } = probe.endingCard({ stepBehind: false })
      expect(rows.includes('Text at the end (optional)')).toBe(true)
      expect(rows.includes(LATE)).toBe(false)
      expect(went).toStrictEqual(['mode game', 'game-section about'])
    })

    await it('says that a step behind it never runs, and marks that step', async () => {
      const { rows, skippedSteps } = probe.endingCard({ stepBehind: true })
      expect(rows.includes(LATE)).toBe(true)
      expect(skippedSteps).toBe(1)
    })

    await it('offers no way out of a dialog with an unsaved draft', async () => {
      const { rows, went } = probe.endingCard({ stepBehind: false, mayLeave: false })
      expect(rows.includes('Edit credits')).toBe(false)
      expect(went).toStrictEqual([])
    })
  })

  await describe('ComponentInspector — what one edit writes', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./event-action-focus.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the untouched fields stay unset')
      return
    }

    await it('writes the edited field and leaves the untouched ones unset', async () => {
      expect(probe.dataAfterEditingOneField()).toStrictEqual({ type: 'demo', speed: 7 })
    })
  })
}
