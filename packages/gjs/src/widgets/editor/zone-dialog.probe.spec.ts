/**
 * The zone dialog against real widgets: which name it writes, and what it says
 * without sound. Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('zone dialog', async () => {
    const probe = isGjs ? await import('./zone-dialog.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the dialog writes the typed name')
      return
    }

    await it('writes a typed name when it closes', async () => {
      expect(probe.renamed({ typed: ' Lake ' }).names).toStrictEqual(['Lake'])
    })

    await it('writes nothing for an untouched or emptied name', async () => {
      expect(probe.renamed({}).names).toStrictEqual([])
      expect(probe.renamed({ typed: '' }).names).toStrictEqual([])
    })

    await it('shows a name from outside and does not write the old one over it', async () => {
      const result = probe.renamed({ later: { name: 'Lake', soundId: '', mood: '' } })
      expect(result.shown).toBe('Lake')
      expect(result.names).toStrictEqual([])
    })

    await it('keeps words being typed when a name comes from outside', async () => {
      const result = probe.renamed({ typed: 'Sea', later: { name: 'Lake', soundId: '', mood: '' } })
      expect(result.shown).toBe('Sea')
      expect(result.names).toStrictEqual(['Sea'])
    })

    await it('switches the music row off without sound', async () => {
      expect(probe.renamed({ soundOn: false }).musicSensitive).toBe(false)
      expect(probe.renamed({}).musicSensitive).toBe(true)
    })

    await it('leaves the focus on a row whose zone is renamed, so closing lands there', async () => {
      expect(probe.focusKeptThroughRename()).toBe(true)
    })
  })
}
