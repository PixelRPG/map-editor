/** The Together page of a host with several friends. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the Together page with several friends', async () => {
    const probe = isGjs ? await import('./together-dialog.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display')
      return
    }

    await it('says how many more can come in', async () => {
      const page = probe.together()
      const hints = [1, 2, 3, 4].map((count) => {
        page.show(['Mia', 'Tom', 'Eva', 'Ben'].slice(0, count), 4 - count)
        return page.hint()
      })
      expect(hints).toStrictEqual([
        'Give this code to a friend in the same Wi-Fi, or send them the link.',
        '2 more friends can join with this code.',
        'One more friend can join with this code.',
        'Everybody is here. More people do not fit in.',
      ])
      page.close()
    })

    await it('keeps the way back for somebody who is out of a friend’s game', async () => {
      const page = probe.together()
      page.alone(null)
      expect(page.wayBack()).toBeNull()
      page.alone({ who: 'Tom & <b>' })
      expect(page.wayBack()).toBe('Not connected to Tom & <b>')
      expect(page.goBack()).toBe(true)
      page.show(['Mia', 'Tom'], 2)
      expect(page.wayBack()).toBeNull()
      page.close()
    })

    await it('offers to follow each friend, and leaves the keyboard on that button while others come and move', async () => {
      const page = probe.together()
      page.show(['Mia', 'Tom', 'Eva'], 1)
      expect(page.follows()).toStrictEqual(['Follow Tom around the project', 'Follow Eva around the project'])
      page.focus(1)
      page.show(['Mia', 'Tom', 'Ben', 'Eva'], 0, { Tom: 'Cave' })
      expect(page.focused()).toBe(2)
      page.close()
    })
  })
}
