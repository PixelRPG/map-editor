import { describe, expect, it } from '@gjsify/unit'
import type { ActionData } from '@pixelrpg/engine'

import { OpenWalks, walkLineage } from './walk-preview.model.ts'

const walk = (id: string): ActionData => ({ id, type: 'move-route', target: 'this', steps: [] })

const LIST: ActionData[] = [
  walk('a'),
  { id: 'loop', type: 'repeat', times: 2, actions: [walk('b')] },
  walk('c'),
  { id: 'loop2', type: 'repeat', times: 2, actions: [walk('d'), walk('e')] },
]

const ids = (list: readonly ActionData[] | null) => list?.map((a) => a.id) ?? null

export default async () => {
  await describe('walkLineage', async () => {
    await it('takes the walks before it in its own list and around it', async () => {
      expect(ids(walkLineage(LIST, 'c'))).toStrictEqual(['a', 'c'])
      expect(ids(walkLineage(LIST, 'e'))).toStrictEqual(['a', 'c', 'd', 'e'])
      expect(ids(walkLineage(LIST, 'b'))).toStrictEqual(['a', 'b'])
    })

    await it('finds nothing for a removed walk or an action that is none', async () => {
      expect(walkLineage(LIST, 'gone')).toBeNull()
      expect(walkLineage(LIST, 'loop')).toBeNull()
    })
  })

  await describe('OpenWalks', async () => {
    const shown = (open: OpenWalks) => open.lineage(LIST)?.at(-1)?.id ?? null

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
