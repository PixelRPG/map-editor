/** The editor of a thing hands back all of it, not only what it has rows for. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition } from '@pixelrpg/engine'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const carlo = {
  id: 'carlo',
  name: 'Cook Carlo',
  names: { de: 'Koch Carlo' },
  fromNewer: { a: 1 },
  editorData: { template: 'npc', category: 'npc', fromNewer: true },
  components: [
    { type: 'visual', spriteSetId: 'people', spriteId: 3, fromNewer: 1 },
    { type: 'dialogue', lines: [{ en: 'Hello', de: 'Hallo' }], fromNewer: 1 },
    { type: 'shop', stock: [], fromNewer: 1 },
    { type: 'actions', actions: [], fromNewer: 1 },
  ],
} as unknown as EntityDefinition

export default async () => {
  await describe('The editor of a thing keeps all of it', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./thing-keeps-all.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: an edit keeps the rest')
      return
    }

    await it('its words in other languages and what a newer app wrote, whichever ability is edited', async () => {
      const stored = probe.editEachAbility(carlo)
      expect([...stored.keys()]).toStrictEqual(carlo.components.map(({ type }) => type))
      for (const [type, thing] of stored) {
        const components = carlo.components.map((c) => (c.type === type ? { ...c, touched: true } : c))
        expect(thing).toStrictEqual({ ...carlo, components })
      }
    })

    await it('and a list of actions what stands beside its steps', async () => {
      const component = { type: 'actions', actions: [], fromNewer: 1 }
      expect(probe.addStep(component)).toStrictEqual({ ...component, actions: [{ id: 'stop-1', type: 'stop' }] })
    })
  })
}
