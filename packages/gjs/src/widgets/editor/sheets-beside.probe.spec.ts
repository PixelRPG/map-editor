/** One chip that stands for several sheets. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('sheets that share a chip', async () => {
    const probe = isGjs ? await import('./sheets-beside.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: sheets that share a chip')
      return
    }

    await it('are below each other, in the same order whichever is open', async () => {
      const at = await probe.openSheets()
      expect(at.chips()).toStrictEqual(['Drawn', 'forest'])
      expect([at.active(), at.shown()]).toStrictEqual(['small', ['2*', '4']])
      at.load('large')
      expect([at.active(), at.shown()]).toStrictEqual(['small', ['2', '4*']])
      at.tap('forest')
      expect([at.heard, at.shown()]).toStrictEqual([['forest'], ['6*']])
      at.tap('small')
      expect(at.shown()).toStrictEqual(['2*', '4'])
      at.close()
    })

    await it('give what is tapped on them, a large picture whole', async () => {
      const at = await probe.openSheets()
      at.take(1, 10)
      at.take(1, 8)
      expect(at.heard).toStrictEqual([
        ['large', 2, 3, 10, 11, 18, 19],
        ['large', 8],
      ])
      at.close()
    })

    await it('are searched together: the hits of all are counted, and a sheet without any makes room', async () => {
      const at = await probe.openSheets()
      at.search('tree')
      expect([at.count(), at.shown(), at.isAnswered()]).toStrictEqual(['2 pictures', ['2*', '4'], false])
      at.search('flower')
      expect([at.count(), at.shown(), at.isAnswered()]).toStrictEqual(['1 picture', ['4'], false])
      // Nothing of it was drawn: the other tileset is offered.
      at.search('cow')
      expect([at.shown(), at.isAnswered()]).toStrictEqual([['2*', '4'], true])
      at.search('')
      expect([at.shown(), at.isAnswered()]).toStrictEqual([['2*', '4'], false])
      at.close()
    })

    await it('are gone through by Enter as if they were one', async () => {
      const at = await probe.openSheets({ opensBeside: true })
      at.search('tree')
      const seen = [0, 1, 2].map(() => {
        at.enter()
        return [at.count(), ...at.shown()]
      })
      expect(seen).toStrictEqual([
        ['1 of 2', '2*', '4'],
        ['2 of 2', '2', '4*'],
        ['1 of 2', '2*', '4'],
      ])
      expect(at.heard).toStrictEqual([
        ['large', 2, 3, 10, 11, 18, 19],
        ['small', 3],
      ])
      at.close()
    })

    await it('are not cut off at the left for a hit that is seen anyway', async () => {
      const panned = async (word: string) => {
        const at = await probe.openSheets()
        at.search(word)
        const px = await at.sideways()
        at.close()
        return px
      }
      // The shell is at the far right, the tree is not.
      expect([(await panned('shell')) > 0, await panned('tree')]).toStrictEqual([true, 0])
    })

    await it('are as near and striped as the open one', async () => {
      const at = await probe.openSheets()
      const [before] = at.scales()
      at.zoomIn()
      const [open, beside] = at.scales()
      expect([open > before, beside === open]).toStrictEqual([true, true])
      expect(at.striped()).toStrictEqual([true, true])
      at.close()
    })
  })
}
