/** Somebody says which tiles of a sheet are one picture. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/** Two rows of the starter's sheet with something drawn in every tile: a tree. */
const TREE = { col: 13, row: 10, columns: 1, rows: 2 }

export default async () => {
  await describe('saying what is one picture', async () => {
    const probe = isGjs ? await import('./piece-marking.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: somebody says what is one picture')
      return
    }

    await it('shows the sheet in one while it is asked, and the tiles again afterwards', async () => {
      const page = await probe.openMarking([])
      expect(page.seen()).toStrictEqual([true, false, true, false])
      page.brush('piece')
      expect(page.seen()).toStrictEqual([false, true, false, true])
      expect([page.title(), page.offers()]).toStrictEqual(['What belongs together?', [false, false, false]])
      page.brush('select')
      expect(page.seen()).toStrictEqual([true, false, true, false])
      page.close()
    })

    await it('makes a tree with a trunk that stops the hero, moves its line, and takes it apart', async () => {
      const page = await probe.openMarking([])
      const trunk = (TREE.row + 1) * page.columns + TREE.col
      page.brush('piece')
      page.mark(TREE)
      expect([page.title(), page.above(), page.offers()]).toStrictEqual([
        'Is this one picture?',
        1,
        [true, true, false],
      ])
      page.make()
      expect(page.pieces()).toStrictEqual([{ ...TREE, above: 1 }])
      expect([page.title(), page.offers()]).toStrictEqual(['This is one picture', [true, false, true]])
      page.setAbove(0)
      expect(page.pieces()).toStrictEqual([TREE])
      page.takeApart()
      expect(page.pieces()).toStrictEqual([])
      expect(page.edits).toStrictEqual([
        ['made', [trunk]],
        ['moved', []],
        ['apart', undefined],
      ])
      // Still marked, so that it can be put together again.
      expect(page.offers()).toStrictEqual([true, true, false])
      page.close()
    })

    await it('makes no walls where somebody said already what stops the hero, nor of something flat', async () => {
      const page = await probe.openMarking([], [(TREE.row + 1) * 57 + TREE.col])
      page.brush('piece')
      page.mark(TREE)
      page.make()
      page.mark({ ...TREE, col: 14 })
      page.setAbove(0)
      page.make()
      expect(page.edits).toStrictEqual([
        ['made', []],
        ['made', []],
      ])
      page.close()
    })

    await it('does not ask about one tile, and follows an Undo and a friend', async () => {
      const page = await probe.openMarking([{ ...TREE, above: 1 }])
      page.brush('piece')
      page.tapOne(5)
      expect(page.offers()).toStrictEqual([false, false, false])
      page.mark(TREE)
      expect(page.offers()).toStrictEqual([true, false, true])
      page.becomes([TREE])
      expect(page.above()).toBe(0)
      page.becomes([])
      expect(page.offers()).toStrictEqual([true, true, false])
      expect(page.edits).toStrictEqual([])
      page.close()
    })
  })
}
