import Gdk from '@girs/gdk-4.0'
import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { describe, expect, it, on } from '@gjsify/unit'

import type { RecentProjectEntry } from '../services/recent-projects.ts'
import { buildRecentProjectRow } from './recent-project-row.ts'

const entry = (more: Partial<RecentProjectEntry>): RecentProjectEntry => ({
  path: '/nowhere/game-project.json',
  name: 'Tom & <b>Mia',
  caption: '',
  openedAt: 0,
  missing: true,
  shared: true,
  own: false,
  ...more,
})

export default async () => {
  await on('Gjs', async () => {
    Gtk.init_check()
    if (!Gdk.Display.get_default()) {
      await it.skip('needs a display: a row of the recent games')
      return
    }
    Adw.init()

    await describe('a row of the recent games', async () => {
      await it('shows a name as it is, whoever gave it', async () => {
        const row = buildRecentProjectRow(entry({}), () => {})
        expect(row.get_use_markup()).toBe(false)
        expect(row.get_title()).toBe('Tom & <b>Mia')
      })

      await it('tells a version of their own from the shared copy', async () => {
        const title = (ownVersion?: number) =>
          buildRecentProjectRow(entry({ name: 'Meadow', ownVersion }), () => {}).title
        expect([title(), title(1), title(2)]).toStrictEqual([
          'Meadow',
          'Meadow (your version)',
          'Meadow (your version 2)',
        ])
      })

      await it('can be tapped when the game is gone but was kept as it used to be', async () => {
        const isAlive = (earlier: boolean) => buildRecentProjectRow(entry({ earlier }), () => {}).get_activatable()
        expect([isAlive(false), isAlive(true)]).toStrictEqual([false, true])
      })

      await it('says who built it: both, or the person alone', async () => {
        const line = (more: Partial<RecentProjectEntry>) =>
          buildRecentProjectRow(
            entry({ missing: false, ...more }),
            () => {},
            undefined,
            () => {},
          ).subtitle
        expect(line({})).toBe('Built together')
        expect(line({ builtWith: '$& Mia' })).toBe('Built together with $& Mia')
        expect(line({ builtWith: 'Mia', ownVersion: 1 })).toBe('You went on alone here')
        expect(line({ ownVersion: 1 })).toBe('You went on alone here')
        expect(line({ shared: false, caption: 'My own game' })).toBe('My own game')
      })

      await it('says the very moment of a change when another game has the same name', async () => {
        const changedAt = new Date(2020, 9, 3, 14, 32).getTime()
        const line = (namesake?: boolean) =>
          buildRecentProjectRow(
            entry({ missing: false, shared: false, changedAt, namesake }),
            () => {},
            undefined,
            () => {},
          ).subtitle
        expect(line()?.includes('14:32')).toBe(false)
        expect(line(true)?.includes('14:32')).toBe(true)
      })

      await it('has a name for a game without one', async () => {
        expect(buildRecentProjectRow(entry({ name: '' }), () => {}).title).toBe('Game without a name')
      })
    })
  })
}
