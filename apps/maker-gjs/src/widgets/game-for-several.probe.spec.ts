/** What the maker shows only in a game that several can play. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a game for several in the maker', async () => {
    const probe = isGjs ? await import('./game-for-several.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: a game for one reads as always')
      return
    }

    await it('can be tried as several, and building it with a friend has a name of its own', async () => {
      const [one, two, four, again] = probe.wordsForPlayers([1, 2, 4, 1])
      expect(one).toStrictEqual({
        world: ['Play', 'Play from the start', 'Together — who is building this with you'],
        game: ['Play from the start', 'Together', 'Together — who is building this with you'],
        map: ['Play', 'Play from start', 'Together…'],
      })
      expect(two).toStrictEqual({
        world: ['Make together — who is building this with you', 'Play', 'Play as two', 'Play from the start'],
        game: ['Make together', 'Make together — who is building this with you', 'Play as two', 'Play from the start'],
        map: ['Make together…', 'Play', 'Play as two', 'Play from start'],
      })
      expect(JSON.parse(JSON.stringify(two).replaceAll('Play as two', 'Play as a group'))).toStrictEqual({
        ...four,
      })
      expect(again).toStrictEqual(one)
    })
  })
}
