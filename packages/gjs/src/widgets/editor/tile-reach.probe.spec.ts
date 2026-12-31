/** Every tile of a big tileset can be reached and taken: by a finger and by a mouse. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the tile sheet under a finger and a mouse', async () => {
    const probe = isGjs ? await import('./tile-reach.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: every tile can be reached')
      return
    }

    await it('one scroller goes up and down, from the first row of the page to the last tile', async () => {
      const reach = probe.fingerReach()
      expect(reach.upAndDown).toBe(1)
      expect(reach.firstRow).toBe(true)
      expect(reach.heightsStay).toBe(true)
      expect(reach.lastRow).toBe(true)
      expect(reach.sideways).toBe(1)
      expect(reach.lastColumn).toBe(true)
    })

    await it('a mouse takes a block of tiles, and nothing around the sheet gets the press', async () => {
      expect(probe.pullOverTiles('mouse')).toStrictEqual({ claimed: true, picked: '3 × 2' })
    })

    await it('a finger that rests first takes a block of tiles, any other finger scrolls', async () => {
      expect(probe.pullOverTiles('held finger')).toStrictEqual({ claimed: true, picked: '3 × 2' })
      expect(probe.pullOverTiles('finger')).toStrictEqual({ claimed: false, picked: null })
    })

    await it('a tap takes a tall tree whole, also the next one; just one tile comes by the right button or holding', async () => {
      expect(probe.tapOnTree(3)).toStrictEqual(['0+57', '0+57', '0+57'])
      expect(probe.rightClickOnTree(1)).toStrictEqual(['0+57', 'tile 57'])
      expect(probe.tapOnTree(1, 'held finger')).toStrictEqual(['tile 57'])
    })

    await it('on a sheet that is painted on a mouse and a finger that rests first make a stroke, a tap one tile', async () => {
      expect(probe.paintOverTiles('mouse')).toStrictEqual(['0+1+2'])
      expect(probe.paintOverTiles('held finger')).toStrictEqual(['0+1+2'])
      expect(probe.paintOverTiles('tapping finger')).toStrictEqual(['0'])
      // The scroller took it.
      expect(probe.paintOverTiles('finger')).toStrictEqual([])
    })

    await it('takes one tile of the tree where the question is about a tile', async () => {
      expect(probe.takeOneOfTree()).toStrictEqual(['tile 57', 'tile 0'])
    })

    await it('knows whether that tile is meant by itself', async () => {
      expect(probe.aloneOfTree()).toStrictEqual([false, true, true])
    })

    await it('the sheet follows a pull at its handle all the way', async () => {
      expect(probe.pullHandle('full', 250)).toBe('half')
      expect(probe.pullHandle('half', -250)).toBe('full')
    })
  })
}
