/** "Goes to" of a teleport step on real rows. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a teleport step says where it goes', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./teleport-row.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the rows of the step')
      return
    }

    await it('names the map and the tile, and asks like a door does', async () => {
      const card = probe.teleportCard('cave')
      expect(card.titles()).toStrictEqual(['Goes to', 'Facing'])
      expect(card.says()).toBe('Cave · (4, 7)')
      card.tap()
      expect(card.asks[0].place).toStrictEqual({ path: [], action: 'go' })
      expect(card.asks[0].targetMapId).toBe('cave')
    })

    await it('says when nobody picked a map yet, or the map is gone', async () => {
      const fresh = probe.teleportCard('')
      expect(fresh.says()).toBe('Nowhere yet')
      fresh.tap()
      expect(fresh.asks[0].targetMapId).toBeNull()
      expect(probe.teleportCard('burnt').says()).toBe('Missing map “burnt”')
    })

    await it('shows the numbers of the tile in Full view only, once there is a map', async () => {
      expect(probe.teleportCard('cave', { fullView: true }).titles()).toStrictEqual([
        'Goes to',
        'Tile X',
        'Tile Y',
        'Facing',
      ])
      expect(probe.teleportCard('', { fullView: true }).titles()).toStrictEqual(['Goes to', 'Facing'])
    })

    await it('keeps the list of maps and the numbers where there is no map to tap on', async () => {
      expect(probe.teleportCard('cave', { canPick: false }).titles()).toStrictEqual([
        'Target map',
        'Tile X',
        'Tile Y',
        'Facing',
      ])
    })

    await it('opens the card again for whoever comes back', async () => {
      const card = probe.teleportCard('cave')
      expect(card.isOpen()).toBe(false)
      card.reveal()
      expect(card.isOpen()).toBe(true)
    })
  })
}
