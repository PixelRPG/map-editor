/** What the first screen asks of the app, and its dialogs. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the first screen', async () => {
    const probe = isGjs ? await import('./start-page.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: what one does to a game there')
      return
    }
    const { openStartPage } = probe

    await it('hands on every way to a game, as long as the window is shown', async () => {
      const page = openStartPage('Island')
      const island = page.pathOf('Island')
      page.emit('create-project')
      page.emit('open-project')
      page.emit('template-selected', 'harvest')
      page.emit('recent-selected', island)
      expect(page.heard()).toStrictEqual([
        'create',
        'from dialog',
        'template harvest',
        `pick ${island}`,
        `load ${island}`,
      ])
      page.leave()
      page.emit('create-project')
      expect(page.heard()).toStrictEqual([])
      page.close()
    })

    await it('takes a game off the list, and says that the list is another one', async () => {
      const page = openStartPage('Island', 'Cave')
      page.emit('game-forget', page.pathOf('Cave'))
      expect([page.isListed('Island'), page.isListed('Cave'), page.heard()]).toStrictEqual([true, false, ['changed']])
      page.close()
    })

    await it('opens the lists of other days and of deleted games', async () => {
      const page = openStartPage('Island')
      expect(page.dialogAfter(() => page.emit('deleted-games'))).toBe('Deleted games')
      expect(page.dialogAfter(() => page.emit('game-earlier', page.pathOf('Island')))).toBe('How it used to be')
      page.close()
    })

    await it('opens a game out of all of them', async () => {
      const page = openStartPage('Island')
      page.chooseOfAll('Island')
      expect(page.heard()).toStrictEqual([`pick ${page.pathOf('Island')}`, `load ${page.pathOf('Island')}`])
      page.close()
    })
  })
}
