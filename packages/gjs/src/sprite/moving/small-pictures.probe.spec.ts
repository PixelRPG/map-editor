/** The small pictures of a dialog or of the drawing page that move. Needs GTK and a display, so it skips under headless runners. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a small picture that moves', async () => {
    const rig = isGjs ? await import('./small-pictures.probe.ts') : null
    if (!rig?.hasDisplay()) {
      await it.skip('needs GJS + a display: a small picture that moves')
      return
    }
    const { cardsOfAPond, keepBusy, onTheClock, openSmall, SMALL, walkToDraw } = rig

    for (const [what, make] of Object.entries(SMALL)) {
      /** It moves, stands once `away` is done, and moves again when that is taken back. */
      const standsWhile = async (away: (page: Awaited<ReturnType<typeof openSmall>>) => () => void) => {
        const page = await openSmall(make)
        try {
          const seen = [await page.moves()]
          const back = away(page)
          seen.push(await page.stands())
          back()
          expect([...seen, await page.moves()]).toStrictEqual([true, true, true])
        } finally {
          page.close()
        }
      }

      await it(`stands while it is scrolled away: ${what}`, () =>
        standsWhile((page) => {
          page.scrollTo(1500)
          return () => page.scrollTo(0)
        }))

      await it(`stands below a dialog: ${what}`, () => standsWhile((page) => page.openDialog()))

      await it(`stands as soon as somebody wants less motion: ${what}`, () =>
        standsWhile((page) => {
          page.lessMotion(true)
          return () => page.lessMotion(false)
        }))

      await it(`is off the clock when its page is left: ${what}`, async () => {
        const before = onTheClock()
        const page = await openSmall(make)
        try {
          const during = onTheClock()
          page.small.widget.set_visible(false)
          expect([during, onTheClock()]).toStrictEqual([before + 1, before])
        } finally {
          page.close()
        }
      })
    }

    await it('begins to walk with the first stroke, however long that takes', async () => {
      const { small, draw } = walkToDraw()
      const page = await openSmall(() => small)
      try {
        const seen = [await page.sleeps(), small.now()]
        draw()
        expect([...seen, await page.moves()]).toStrictEqual([true, null, true])
      } finally {
        page.close()
      }
    })

    await it('moves on a pond whose steps are worked out late', async () => {
      const isFree = keepBusy()
      const page = await openSmall(cardsOfAPond)
      try {
        const seen = [await page.sleeps()]
        isFree()
        // The first step comes with the work, and the next ones by the clock.
        expect([...seen, await page.moves(), await page.moves()]).toStrictEqual([true, true, true])
      } finally {
        page.close()
      }
    })

    await it('moves beside a button, whatever the page below is scrolled to', async () => {
      const page = await openSmall(SMALL['the cards of a movement'], { isInPopover: true })
      try {
        page.scrollTo(1500)
        expect([page.isThere(), await page.moves()]).toStrictEqual([true, true])
      } finally {
        page.close()
      }
    })

    await it('says on the walk what a tap does, also when somebody changes the setting meanwhile', async () => {
      const page = await openSmall(SMALL['the walk on the drawing page'])
      try {
        const says = () => page.small.widget.get_tooltip_text()
        const said = [says()]
        page.lessMotion(true)
        expect([...said, says()]).toStrictEqual(['Pause the movement', 'Play the movement'])
      } finally {
        page.close()
      }
    })

    await it('walks at a tap also for somebody who wants less motion, and only while it is seen', async () => {
      const page = await openSmall(SMALL['the walk on the drawing page'], { isMoving: false })
      try {
        const seen = [await page.stands()]
        page.small.tap?.()
        seen.push(await page.moves())
        page.scrollTo(1500)
        seen.push(await page.stands())
        page.scrollTo(0)
        seen.push(await page.moves())
        page.small.tap?.()
        expect([...seen, await page.stands()]).toStrictEqual([true, true, true, true, true])
      } finally {
        page.close()
      }
    })
  })
}
