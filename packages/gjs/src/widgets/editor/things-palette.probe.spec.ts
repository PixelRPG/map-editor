/** The names of the things on the Brush page. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the things on the Brush page have names', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./things-palette.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the name of the chosen thing')
      return
    }

    await it('says the name of the chosen one, for whoever has no pointer to hover with', async () => {
      const { page, says, hover, tap, close } = probe.thingsPage()
      expect([hover(0), hover(1)]).toStrictEqual(['Sign', 'House'])
      expect(says()).toBe('Choose a thing')
      page.selectObjectBrush('house')
      expect(says()).toBe('House')
      tap(0)
      expect(says()).toBe('Sign')
      page.selectObjectBrush(null)
      expect(says()).toBe('Choose a thing')
      close()
    })

    await it('has every name below its picture, and a long one makes no wider cell', async () => {
      const { page, below, cellWidth, close } = probe.thingsPage()
      expect([below(0), below(1)]).toStrictEqual(['Sign', 'House'])
      const width = cellWidth()
      page.setObjectBrushes([{ id: 'a', name: 'The very old merchant from beyond the mountains', color: 'brown' }])
      expect(cellWidth()).toBe(width)
      // Four in a row on a phone of 360 px.
      expect(width * 4 + 3 * 6 <= 336).toBe(true)
      close()
    })

    await it('has a search from as many things on as the Library, which takes the one it finds', async () => {
      const { page, brushes, picked, shown, type, tap, enter, hasSearch, findsNothing, says, marked, close } =
        probe.manyThings()
      expect(hasSearch()).toBe(true)
      expect(shown().length).toBe(brushes.length)
      type('sign')
      expect(shown()).toStrictEqual(['Welcome sign', 'Sign', 'Signal fire'])
      tap(1)
      expect([says(), picked.at(-1)]).toStrictEqual(['Sign', 't1'])
      type('door')
      // The chosen one stays chosen while another word is looked for.
      expect([shown(), says(), marked()]).toStrictEqual([['Old door', 'Doormat'], 'Sign', []])
      enter()
      expect([says(), picked.at(-1), marked()]).toStrictEqual(['Old door', 't4', ['Old door']])
      type('xylophone')
      expect([shown(), findsNothing()]).toStrictEqual([[], true])
      type('')
      expect([shown().length, findsNothing(), marked()]).toStrictEqual([brushes.length, false, ['Old door']])
      page.setObjectBrushes(brushes.slice(1))
      expect(hasSearch()).toBe(false)
      close()
    })

    await it('shows a thing that is taken elsewhere, whatever is looked for', async () => {
      const { page, shown, type, typed, says, marked, close } = probe.manyThings()
      type('chest')
      page.selectObjectBrush('t3')
      expect([typed(), shown(), marked()]).toStrictEqual(['chest', ['Chest'], ['Chest']])
      page.selectObjectBrush('t5')
      expect([typed(), says(), marked()]).toStrictEqual(['', 'Doormat', ['Doormat']])
      close()
    })

    await it('comes forward for a thing that is taken elsewhere, and does not say it was chosen here', async () => {
      const { page, picked, close } = probe.manyThings()
      page.mode = 'tiles'
      page.selectObjectBrush(null)
      page.selectObjectBrush('gone')
      expect(page.mode).toBe('tiles')
      page.selectObjectBrush('t3')
      expect(page.mode).toBe('things')
      page.selectObjectBrush(null)
      expect([page.mode, picked]).toStrictEqual(['things', []])
      close()
    })

    await it('takes nothing by Enter without a word, and what was found with one, by Enter or a tap', async () => {
      const { brushes, picked, shown, type, tap, enter, isInGrid, close } = probe.manyThings()
      type('  ')
      enter()
      expect([shown().length, picked, isInGrid()]).toStrictEqual([brushes.length, [], false])
      type('nothing like it')
      enter()
      expect([picked, isInGrid()]).toStrictEqual([[], false])
      type('chest')
      enter()
      expect([picked, isInGrid()]).toStrictEqual([['t3'], true])
      type('door')
      tap(1)
      expect(picked).toStrictEqual(['t3', 't5'])
      close()
    })

    await it('forgets the chosen one and the word with a shorter list', async () => {
      const { page, brushes, type, typed, enter, shown, says, marked, close } = probe.manyThings()
      type('chest')
      enter()
      expect([says(), marked()]).toStrictEqual(['Chest', ['Chest']])
      page.setObjectBrushes(brushes)
      expect([typed(), shown(), says(), marked()]).toStrictEqual(['chest', ['Chest'], 'Choose a thing', []])
      page.setObjectBrushes(brushes.slice(0, 2))
      expect([typed(), shown()]).toStrictEqual(['', ['Welcome sign', 'Sign']])
      close()
    })

    await it('says nothing where there is no thing to choose', async () => {
      const { page, isShown, close } = probe.thingsPage()
      page.setObjectBrushes([])
      expect(isShown()).toBe(false)
      close()
    })
  })
}
