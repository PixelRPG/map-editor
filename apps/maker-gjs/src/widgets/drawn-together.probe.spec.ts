/** What somebody drew is one entry in the Library and in "New map". Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('all that somebody drew', async () => {
    const probe = isGjs ? await import('./drawn-together.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: all that somebody drew')
      return
    }

    await it('is one card, the first, and opens with its sheets below each other', async () => {
      const at = await probe.openGraphics()
      const [first, ...others] = at.cards()
      expect(first).toBe(
        'own-drawings | Own drawings | 3 pictures | Not used by any map | Edit | Rename | Delete all pictures',
      )
      expect(others.some((card) => card.startsWith('own-'))).toBe(false)
      expect(at.shown()).toStrictEqual(['1*', '2'])
      at.close()
    })

    await it('takes a tile of either sheet, and a wall goes where it is drawn', async () => {
      const at = await probe.openGraphics()
      at.choose('own-drawings')
      at.tap(1, 8)
      await until(() => at.open() === 'own-pieces' && at.picked() !== null)
      expect([at.shown(), at.picked(), at.title()]).toStrictEqual([
        ['1', '2*'],
        { col: 0, row: 1, columns: 1, rows: 1 },
        'Own drawings',
      ])
      at.brush('wall')
      at.paint(0, 1)
      await until(() => at.isSolid('own-drawings', 1))
      expect([at.isSolid('own-drawings', 1), at.isSolid('own-pieces', 1)]).toStrictEqual([true, false])
      expect(at.shown()).toStrictEqual(['1*', '2'])
      at.close()
    })

    await it('is deleted as one, and one Undo brings all of it back', async () => {
      const at = await probe.openGraphics()
      at.delete('own-drawings', 'own-pieces')
      expect([at.said, at.sheetsOfGame()]).toStrictEqual([['Own drawings'], []])
      at.offers[0].undo()
      await until(() => at.sheetsOfGame().length === 2)
      expect(at.sheetsOfGame().toSorted()).toStrictEqual(['own-drawings', 'own-pieces'])
      at.close()
    })

    await it('shows what is left when a friend deletes the open one of its sheets', async () => {
      const at = await probe.openGraphics()
      at.tap(1, 0)
      await until(() => at.open() === 'own-pieces')
      await at.lose('own-pieces')
      expect([at.open(), at.shown()]).toStrictEqual(['own-drawings', ['1*']])
      at.close()
    })

    await it('stays the first card', async () => {
      const at = await probe.openGraphics()
      const other = at.cards()[1].split(' | ')[0]
      expect(at.drag('own-drawings', other)).toStrictEqual([])
      expect(at.drag(other, 'own-drawings').slice(0, 3)).toStrictEqual(['own-drawings', 'own-pieces', other])
      at.close()
    })

    await it('is one choice for a new map, the newest drawing first among its floors', async () => {
      const [drawn, ...others] = await probe.choices()
      expect([drawn.id, drawn.name, drawn.beside]).toStrictEqual(['own-drawings', 'Own drawings', ['own-pieces']])
      // No tile of the large one: that is a piece of a tree.
      expect(drawn.floors.map(({ spriteSetId, spriteId }) => [spriteSetId, spriteId])).toStrictEqual([
        ['own-drawings', 1],
        ['own-drawings', 0],
      ])
      expect(others.some(({ id }) => id.startsWith('own-'))).toBe(false)
    })

    await it('goes onto a map as one, and off again with one Undo', async () => {
      const at = await probe.putOnMap('own-pieces')
      expect(at).toStrictEqual({
        onMap: ['own-drawings', 'own-pieces'],
        said: ['“Own drawings” is on this map now'],
        shown: ['own-pieces'],
        undos: 1,
        after: [],
      })
    })

    await it('is not what a new map begins with, unless the open one paints with it', async () => {
      const sheets = [{ id: 'own-drawings' }, { id: 'forest' }, { id: 'own-pieces' }]
      const begin = (...ofMap: string[]) =>
        probe.sheetToBeginWith(
          sheets,
          ofMap.map((id) => ({ id })),
        )
      expect([begin(), begin('gone'), begin('own-pieces', 'forest')]).toStrictEqual(['forest', 'forest', 'own-pieces'])
      expect(probe.sheetToBeginWith(sheets.slice(0, 1))).toBe(null)
    })
  })
}
