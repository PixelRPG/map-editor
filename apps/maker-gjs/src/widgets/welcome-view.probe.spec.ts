/** The first screen against a real view. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the first screen', async () => {
    const probe = isGjs ? await import('./welcome-view.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the games of one’s own come first')
      return
    }

    await it('has the way into a friend’s game near the top, and the games of one’s own before the example', async () => {
      expect(probe.order()).toStrictEqual(['continue', 'together', 'recent', 'new'])
    })

    await it('stands at its beginning after a game was open, the keyboard on the big card', async () => {
      const { down, back, onBigCard } = probe.backFromGame()
      expect(down).toBeGreaterThan(0)
      expect(back).toBe(0)
      expect(onBigCard).toBe(true)
    })

    await it('keeps the cards under the finger when games nearby are found or gone', async () => {
      expect(probe.movedByNearby()).toStrictEqual([0, 0, 0])
    })

    await it('says of a game nearby who makes it, not a count', async () => {
      expect(probe.nearbyRow('Ada $&')).toBe('Island: Ada $& is making this game. Join in!')
    })

    await it('leads back to a friend’s run for as long as the place is kept, and says when it is not any more', async () => {
      const kept = 'Your place is kept for now.'
      expect(probe.keptRun()).toStrictEqual([
        null,
        { says: `Back to <b>Mia’s game ${kept}`, pressed: 1, arrow: true },
        {
          says: 'Mia could not wait any longer. When the game is still on, you see it here. Then just knock again.',
          pressed: 0,
          arrow: false,
        },
        { says: `Back to your friend’s game ${kept}`, pressed: 1, arrow: true },
        null,
      ])
    })

    await it('offers every game a menu a finger finds, for a foreign folder only to leave the list', async () => {
      const { offers, finger, said } = probe.menus()
      expect(offers).toStrictEqual([
        ['Copy', 'Delete'],
        ['How it used to be', 'Copy', 'Delete'],
        ['Remove from this list'],
      ])
      expect(finger).toBe(true)
      expect(said).toStrictEqual([
        'copy /games/Mine/game-project.json',
        'delete /games/Mine/game-project.json',
        'earlier /games/Also mine/game-project.json',
        'copy /games/Also mine/game-project.json',
        'delete /games/Also mine/game-project.json',
        'forget /games/Elsewhere/game-project.json',
      ])
    })

    await it('leads to all games only when some of them are not in sight', async () => {
      expect(probe.wayToAllGames(2)).toBeNull()
      expect(probe.wayToAllGames(9)).toBe('All my games (9): win.open-recent-projects')
    })

    await it('begins a new game from the list of all games, too', async () => {
      expect(probe.newGameAmongAll()).toStrictEqual({ asked: 1, isFirst: true })
    })

    await it('finds a game by its name once there are more than a handful', async () => {
      const names = ['Old island', 'Die Brücke', 'Snail race', 'Stone', 'Bridge', 'Isle', 'Forest']
      expect(probe.gamesFound(names, 'isl')).toStrictEqual(['Old island', 'Isle'])
      expect(probe.gamesFound(names, 'bruecke')).toStrictEqual(['Die Brücke'])
      expect(probe.gamesFound(names, 'land')).toStrictEqual([])
      expect(probe.gamesFound(names.slice(0, 6), 'isl')).toBeNull()
    })

    await it('reads no picture of a long list before its row is in sight', async () => {
      expect(await probe.picturesReadAtOnce()).toBe(0)
    })

    await it('shows a name as it was typed', async () => {
      expect(probe.rowTitle('Max & <b>Moritz')).toBe('Max & <b>Moritz')
    })
  })
}
