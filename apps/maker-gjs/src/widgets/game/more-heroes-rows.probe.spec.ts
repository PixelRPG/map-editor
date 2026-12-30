/** Game › Start, who the further players are: which rows there are and what a choice reports. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Game › Start — who the further players are', async () => {
    const probe = isGjs ? await import('./more-heroes-rows.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the rows and their choice')
      return
    }

    await it('has no row in a game for one, and one for each further player else', async () => {
      const one = probe.startPage([])
      expect(one.shown()).toStrictEqual([])
      one.close()
      const three = probe.startPage([null, { id: 'bo', name: 'Bo' }])
      expect(three.shown()).toStrictEqual([
        ['Player 2', 'Looks like the hero'],
        ['Player 3', 'Bo'],
      ])
      three.close()
    })

    await it('offers to look like the hero first, then everybody, and says for whom it was chosen', async () => {
      const page = probe.startPage([null, { id: 'bo', name: 'Bo' }])
      expect(page.choose(2, 2)).toStrictEqual(['Like the hero', 'Mia', 'Bo'])
      page.choose(3, 0)
      expect(page.chosen).toStrictEqual([
        [2, 'bo'],
        [3, null],
      ])
      page.close()
    })

    await it('shows everybody as they look, and who looks like the hero as the hero', async () => {
      const page = probe.startPage([null])
      expect(page.pictures(1)).toStrictEqual(['people/3', 'avatar-default-symbolic'])
      expect(page.pictures(2)).toStrictEqual(['people/3', 'people/3', 'avatar-default-symbolic'])
      page.close()
    })
  })
}
