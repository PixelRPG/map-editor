import { describe, expect, it } from '@gjsify/unit'
import type { ActionData } from '@pixelrpg/engine'

import { OpenWalks, type WalkLineage, walkLineage } from './walk-preview.model.ts'

const walk = (id: string): ActionData => ({ id, type: 'move-route', target: 'this', steps: [] })

const LIST: ActionData[] = [
  walk('a'),
  { id: 'loop', type: 'repeat', times: 2, actions: [walk('b')] },
  walk('c'),
  { id: 'loop2', type: 'repeat', times: 2, actions: [walk('d'), walk('e')] },
]

const set = (flag: string, value = true): ActionData => ({ id: `set-${flag}`, type: 'set-flag', flag, value })

const ids = (lineage: WalkLineage | null) => lineage?.walks.map((a) => a.id) ?? null

export default async () => {
  await describe('walkLineage', async () => {
    await it('takes the walks before it in its own list and around it', async () => {
      expect(ids(walkLineage(LIST, 'c'))).toStrictEqual(['a', 'b', 'b', 'c'])
      expect(ids(walkLineage(LIST, 'e'))).toStrictEqual(['a', 'b', 'b', 'c', 'd', 'e'])
      expect(ids(walkLineage(LIST, 'b'))).toStrictEqual(['a', 'b'])
    })

    await it('knows what was set by then, and leaves out what may not happen', async () => {
      const yes: ActionData = {
        id: 'if',
        type: 'if',
        condition: { type: 'flag-is', flag: 'met' },
        // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
        then: [walk('x'), set('maybe'), walk('y')],
      }
      const list = [set('gate'), set('lamp'), yes, set('lamp', false), walk('z'), set('later')]
      expect(walkLineage(list, 'z')?.flags).toStrictEqual({ gate: true, lamp: false })
      expect(ids(walkLineage(list, 'z'))).toStrictEqual(['z'])
      expect(walkLineage(list, 'y')?.flags).toStrictEqual({ gate: true, lamp: true, maybe: true })
      const often: ActionData = { id: 'r', type: 'repeat', times: 99, actions: [walk('b')] }
      const more: ActionData = { id: 'q', type: 'repeat', times: 99, actions: [often] }
      expect((ids(walkLineage([more, walk('z')], 'z'))?.length ?? 0) < 1000).toBe(true)
    })

    await it('finds nothing for a removed walk or an action that is none', async () => {
      expect(walkLineage(LIST, 'gone')).toBeNull()
      expect(walkLineage(LIST, 'loop')).toBeNull()
    })
  })

  await describe('OpenWalks', async () => {
    const shown = (open: OpenWalks) => open.lineage(LIST)?.walks.at(-1)?.id ?? null

    await it('shows the one opened last and falls back when it closes', async () => {
      const open = new OpenWalks()
      expect(shown(open)).toBeNull()
      open.open('card', 'a')
      open.open('card', 'c')
      expect(shown(open)).toBe('c')
      // Drawn again: no jump to the front.
      open.open('card', 'a')
      expect(shown(open)).toBe('c')
      open.close('card', 'c')
      expect(shown(open)).toBe('a')
      open.close('card', 'a')
      expect(shown(open)).toBeNull()
    })

    await it('counts an edit as opening, and a steps page apart from its card', async () => {
      const open = new OpenWalks()
      open.open('card', 'a')
      open.open('card', 'c')
      open.touch('a')
      expect(shown(open)).toBe('a')
      open.open('page', 'c')
      expect(shown(open)).toBe('c')
      open.close('page', 'c')
      expect(shown(open)).toBe('a')
    })

    await it('passes over a walk the list no longer holds', async () => {
      const open = new OpenWalks()
      open.open('card', 'a')
      open.open('card', 'gone')
      expect(shown(open)).toBe('a')
    })
  })
}
