/**
 * What an edit makes the app do, in numbers that are the same on every computer, and that a page nobody saw is right
 * when it is opened. Needs GTK and a display with GL.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }
const PAGES = ['things', 'people', 'map'] as const

export default async () => {
  await describe('the lists of a page', async () => {
    const probe = isGjs ? await import('./lists-when-seen.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: what an edit costs, and pages opened after it')
      return
    }

    await it(
      'are not made for an edit while nobody looks, and the game is checked and written once',
      async () => {
        const at = await probe.openVillage()
        const nobodyLooks = { 'lists of the Library': 0, 'lists of the map': 0, templates: 0 }
        const once = { ...nobodyLooks, writes: 1, warnings: 0, checks: at.entities(), 'more checks': 0 }
        expect(at.counted(() => at.setSpeed(3))).toStrictEqual(once)
        expect(at.counted(() => at.friendRenames('chest', 'Box'))).toStrictEqual(once)
        at.close()
      },
      PATIENT,
    )

    await it(
      'are made once for a step on the page that is open, however much changes in it',
      async () => {
        const at = await probe.openVillage()
        const made = (run: () => void) => {
          const { writes, 'lists of the Library': library, 'lists of the map': map } = at.counted(run)
          return { writes, library, map }
        }
        for (const page of ['things', 'people'] as const) {
          await at.show(page)
          expect([page, made(() => at.setSpeed(3, 'objects'))]).toStrictEqual([page, { writes: 1, library: 1, map: 0 }])
          const step = () =>
            at.store.asOneStep(() => {
              at.setSpeed(4, 'objects')
              at.store.createFlag(`Seen on ${page}`)
              at.friendRenames('chest', `Box of ${page}`)
            })
          expect([page, made(step)]).toStrictEqual([page, { writes: 1, library: 1, map: 0 }])
        }
        await at.show('map')
        const step = () =>
          at.store.asOneStep(() => {
            at.setSpeed(5)
            at.store.createFlag('Seen on the map')
          })
        expect(made(step)).toStrictEqual({ writes: 1, library: 0, map: 1 })
        at.close()
      },
      PATIENT,
    )

    await it(
      'are right on a page that is opened later, also after the edit of a friend and after an Undo',
      async () => {
        const at = await probe.openVillage()
        // Each was there already, so it has lists from before.
        for (const page of PAGES) expect(await at.offers(page)).toContain('p-mayor Mayor')
        at.friendRenames('mayor', 'Mayor Mia')
        at.place('one-more')
        for (const page of PAGES) {
          const offers = await at.offers(page)
          expect([page, offers.includes('p-mayor Mayor Mia')]).toStrictEqual([page, true])
          expect([page, offers.some((one) => one.startsWith('one-more '))]).toStrictEqual([page, true])
        }
        at.undo()
        for (const page of PAGES) {
          const offers = await at.offers(page)
          expect([page, offers.some((one) => one.startsWith('one-more '))]).toStrictEqual([page, false])
        }
        at.close()
      },
      PATIENT,
    )
  })
}
