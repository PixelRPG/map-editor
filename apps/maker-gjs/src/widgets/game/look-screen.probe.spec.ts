/**
 * What the Look section's rows for the screen show and send, on real widgets.
 * Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'
import { BUILT_IN_GAME_SYSTEMS } from '@pixelrpg/engine'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const EVERYTHING = Object.fromEntries(Object.keys(BUILT_IN_GAME_SYSTEMS).map((id) => [id, { enabled: true }]))

export default async () => {
  await describe('Look section: the screen', async () => {
    const probe = isGjs ? await import('./look-screen.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: rows and choices')
      return
    }
    const rows = probe.openLookScreen()

    await it('says in tiles what each picture shows, and marks the chosen one', async () => {
      rows.show({})
      expect(rows.pictures()).toStrictEqual([
        ['Fills the screen', 'A big screen shows more of the map'],
        ['Small', '15 × 10 tiles visible'],
        ['Medium', 'About 20 × 11 tiles visible'],
        ['Large', 'About 24 × 14 tiles visible'],
        ['Tall', '20 × 15 tiles visible'],
      ])
      expect(rows.picked()).toStrictEqual([true, false, false, false, false])
      rows.show({ ui: { screen: { zoom: 'fixed', resolution: '384x216' } } })
      expect(rows.picked()).toStrictEqual([false, false, false, true, false])
      rows.show({ ui: { screen: { zoom: 'fixed', resolution: 'of-tomorrow' } } })
      expect(rows.picked()).toStrictEqual([false, false, false, false, false])
    })

    await it('has a word of the game for every display there is', async () => {
      rows.show({ gameSystems: EVERYTHING })
      const names = rows.displays().map(([name]) => name)
      expect(names).toStrictEqual([
        'Hearts',
        'What the hero got',
        'News about saving',
        'News about tasks',
        'Coins',
        'Action hint',
        'Walking hint',
        'Fighting hint',
        'Lifting hint',
      ])
      expect(rows.width() <= 336).toBe(true)
    })

    await it('says nothing itself while it is shown something', async () => {
      rows.show({ gameSystems: EVERYTHING, ui: { hud: { health: { hidden: true }, gold: { anchor: 'bottom' } } } })
      expect(rows.sent).toStrictEqual([])
      expect(rows.displays()).toStrictEqual([
        ['Hearts', 'Hidden', false],
        ['What the hero got', 'Top middle', false],
        ['News about saving', 'Top middle', false],
        ['News about tasks', 'Top middle', false],
        ['Coins', 'Bottom middle', false],
        ['Action hint', 'Beside the thing', false],
        ['Walking hint', 'Bottom middle', false],
        ['Fighting hint', 'Bottom middle', false],
        ['Lifting hint', 'Beside the thing', false],
      ])
      expect(rows.reset().visible).toBe(true)
      rows.show({ gameSystems: EVERYTHING })
      expect(rows.displays()[0]).toStrictEqual(['Hearts', 'Top left', false])
      expect([rows.sent.length, rows.reset().visible]).toStrictEqual([0, false])
    })

    await it('sends one choice for each tap', async () => {
      rows.pickPicture(2)
      rows.toggle('Hearts')
      rows.place('Coins', 0)
      rows.show({ gameSystems: EVERYTHING, ui: { hud: { gold: { anchor: 'top-left' } } } })
      rows.reset().tap()
      expect(rows.sent).toStrictEqual([
        { kind: 'picture', size: '320x180' },
        { kind: 'display', id: 'health', shown: false },
        { kind: 'display', id: 'gold', place: 'top-left' },
        { kind: 'default-displays' },
      ])
    })

    await it('has a word for the news about players, in a game for more than one', async () => {
      rows.show({ gameSystems: { 'game-ui': { enabled: true, config: { players: 2 } } } })
      expect(rows.displays().map(([name]) => name)).toContain('News about players')
    })

    await it('lets go of the rows of displays that a game no longer has', async () => {
      const without = Object.fromEntries(Object.keys(EVERYTHING).map((id) => [id, { enabled: false }]))
      const { built, kept } = await rows.rowsKept(10, [{ gameSystems: EVERYTHING }, { gameSystems: without }])
      expect(built >= 70).toBe(true)
      expect(kept).toBe(0)
    })
    rows.close()
  })
}
