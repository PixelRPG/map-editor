/** Somebody says what the tiles of a sheet are. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the words of a tile', async () => {
    const probe = isGjs ? await import('./tile-words.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: somebody says what a tile is')
      return
    }

    await it('are shown in the language of the app and written for the tile that is picked', async () => {
      const sheet = await probe.openSheet()
      const [tree] = sheet.tagged('tree')
      sheet.tap(tree)
      expect(sheet.words()).toBe('Tree')
      sheet.write('Tree, Hideout')
      // “nature” only sorts: it is not shown, and not lost.
      expect(sheet.saved).toStrictEqual([{ [tree]: ['nature', 'tree', 'Hideout'] }])
      sheet.close()
    })

    await it('go to all collected tiles, and the next thing starts with none', async () => {
      const sheet = await probe.openSheet()
      const [first, second, third] = sheet.tagged('tree')
      sheet.collect()
      sheet.stroke([first, second])
      sheet.stroke([third])
      expect(sheet.lit()).toStrictEqual([first, second, third])
      // The same tile again takes it out.
      sheet.stroke([second])
      expect(sheet.lit()).toStrictEqual([first, third])
      expect(sheet.title()).toBe('2 tiles')
      sheet.write('Hideout')
      expect(sheet.saved).toStrictEqual([{ [first]: ['nature', 'Hideout'], [third]: ['nature', 'Hideout'] }])
      expect(sheet.lit()).toStrictEqual([])
      // A tile that was forgotten does not take the word away again.
      sheet.stroke([first])
      sheet.typeOnly('Cave')
      sheet.stroke([second])
      expect(sheet.words()).toBe('Cave')
      sheet.stop()
      expect(sheet.title()).toBe('No tile selected')
      sheet.close()
    })
  })
}
