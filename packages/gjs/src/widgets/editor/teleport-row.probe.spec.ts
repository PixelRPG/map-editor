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

    await it('names the map, and asks like a door does', async () => {
      const card = probe.teleportCard('cave')
      expect(card.titles()).toStrictEqual(['Goes to', 'Arrive facing'])
      expect(card.says()).toBe('Cave')
      card.tap()
      expect(card.asks[0].place).toStrictEqual({ path: [], action: 'go' })
      expect(card.asks[0].question).toStrictEqual({ kind: 'arrival', targetMapId: 'cave' })
    })

    await it('says when nobody picked a map yet, or the map is gone', async () => {
      const fresh = probe.teleportCard('')
      expect(fresh.says()).toBe('Nowhere yet')
      fresh.tap()
      expect(fresh.asks[0].question).toStrictEqual({ kind: 'arrival', targetMapId: null })
      expect(probe.teleportCard('burnt').says()).toBe('Missing map “burnt”')
    })

    await it('shows the numbers of the tile in Full view only, once there is a map', async () => {
      expect(probe.teleportCard('cave', { fullView: true }).titles()).toStrictEqual([
        'Goes to',
        'Tiles from the left',
        'Tiles from the top',
        'Arrive facing',
      ])
      expect(probe.teleportCard('', { fullView: true }).titles()).toStrictEqual(['Goes to', 'Arrive facing'])
    })

    await it('keeps the list of maps and the numbers where there is no map to tap on', async () => {
      expect(probe.teleportCard('cave', { canPick: false }).titles()).toStrictEqual([
        'Goes to',
        'Tiles from the left',
        'Tiles from the top',
        'Arrive facing',
      ])
    })

    await it('asks for a place to look at and for the way of a walk by the same road', async () => {
      const look = probe.stepCard({ type: 'camera-look-at', target: 'tile', tileX: 3, tileY: 4 }, 'Where on the map')
      expect(look.titles()).not.toContain('Tiles from the left')
      expect(look.says()).toBe('3 from the left, 4 from the top')
      look.tap()
      expect(look.asks[0].question).toStrictEqual({ kind: 'look' })

      const route = { type: 'move-route', target: 'this', steps: [{ kind: 'walk', dir: 'up', tiles: 2 }] }
      const walk = probe.stepCard(route, 'The way')
      expect(walk.titles()).toContain('Step by step')
      expect(walk.says()).toBe('↑ 2 up')
      walk.tap()
      expect(JSON.stringify(walk.asks[0].question)).toBe(
        JSON.stringify({ kind: 'way', walks: [{ id: 'go', ...route }], flags: {}, who: 'Tom' }),
      )
      expect(probe.stepCard(route, 'The way', { canPick: false }).titles()).not.toContain('Step by step')
    })

    await it('asks the same way for a thing that is a way itself', async () => {
      const way = probe.wayCard('cave')
      expect(way.titles()).toStrictEqual(['Goes to'])
      expect(way.says()).toBe('Cave')
      way.tap()
      expect(way.asks[0].place).toBe(null)
      expect(way.asks[0].question).toStrictEqual({ kind: 'arrival', targetMapId: 'cave' })
      way.point('')
      expect(way.says()).toBe('Nowhere yet')
      way.tap()
      expect(way.asks[1].question).toStrictEqual({ kind: 'arrival', targetMapId: null })
      expect(way.changes).toStrictEqual([])
      expect(probe.wayCard('burnt').says()).toBe('Missing map “burnt”')
    })

    await it('keeps the numbers of such a way for Full view and where there is no map to tap on', async () => {
      for (const options of [{ fullView: true }, { canPick: false }]) {
        const titles = probe.wayCard('cave', options).titles()
        expect(titles.slice(0, 3)).toStrictEqual(['Goes to', 'Tiles from the left', 'Tiles from the top'])
      }
    })

    await it('opens the card again for whoever comes back', async () => {
      const card = probe.teleportCard('cave')
      expect(card.isOpen()).toBe(false)
      card.reveal()
      expect(card.isOpen()).toBe(true)
    })
  })
}
