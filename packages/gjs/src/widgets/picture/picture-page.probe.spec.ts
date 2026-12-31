/** Drawing on the page by keys and by fingers. Needs GTK and a display, so it skips under headless runners. */

import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export default async () => {
  await describe('the page to draw a picture on', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    if (!rig?.hasDisplay()) {
      await it.skip('needs GJS + a display: the page to draw a picture on')
      return
    }
    const { lieIn, openPage, plain, SIDES, SIZES, usual } = await import('./picture-page.probe.ts')

    await it('is drawn on by keys alone: dots, a line, the rubber, and back again', async () => {
      const page = openPage()
      // The first arrow brings the frame up, in the middle.
      page.keys('Left', 'space', 'Shift+Right', 'Shift+Right')
      expect(page.seen()).toStrictEqual(['.....', '.....', '..aaa', '.....', '.....'])
      page.keys('e', 'Left', 'Return')
      expect(page.seen()[2]).toBe('..a.a')
      page.keys('Ctrl+z', 'Ctrl+z')
      expect(page.seen()[2]).toBe('..aa.')
      page.keys('Ctrl+Shift+z')
      expect(page.seen()[2]).toBe('..aaa')
      page.close()
    })

    await it('draws both sides with the mirror and fills up to what is drawn', async () => {
      const page = openPage()
      page.keys('m', 'Left', 'Left', 'space', 'Shift+Up', 'Shift+Up')
      expect(page.seen()).toStrictEqual(['.a.a.', '.a.a.', '.a.a.', '.....', '.....'])
      page.keys('m', 'g', '1', 'Left', 'space')
      expect(page.seen()).toStrictEqual(['babab', 'babab', 'babab', 'bbbbb', 'bbbbb'])
      page.close()
    })

    await it('goes darker and lighter, picks a colour, and takes the one before', async () => {
      const page = openPage()
      expect(page.colour()).toBe(usual(0, 2))
      page.keys('comma')
      expect(page.colour()).toBe(usual(0, 1))
      page.keys('comma', 'comma')
      expect(page.colour()).toBe(usual(0, 0))
      page.keys('Left', 'space', '5', 'x')
      expect(page.colour()).toBe(usual(0, 0))
      page.keys('period', 'e')
      page.pickAt(2, 2)
      expect(page.colour()).toBe(usual(0, 0))
      // Nobody picks a colour to rub out with.
      expect(page.tool()).toBe('pencil')
      page.pickAt(0, 0)
      expect(page.colour()).toBe(usual(0, 0))
      page.close()
    })

    await it('takes back what the first of two fingers began, and says nothing of it', async () => {
      const page = openPage()
      page.fingerDown(1, 1)
      expect(page.seen()[1]).toBe('.a...')
      page.secondFinger()
      expect(page.seen()[1]).toBe('.....')
      expect([page.isDrawing(), page.drawn()]).toStrictEqual([false, 0])
      page.close()
    })

    // The page of a phone upright and on its side, of a tablet and of a large window; at least so large is a pixel of 16.
    for (const [name, width, height, pixel] of [
      ['a phone', 360, 610, 21],
      ['a phone on its side', 580, 330, 18],
      ['a low window', 574, 440, 18],
      ['a tablet held upright', 696, 810, 31],
      ['a large window', 1080, 680, 35],
    ] as const) {
      await it(`shows ${name} a large picture and every button, with large letters too`, async () => {
        for (const letters of [1, 1.25]) {
          const seen = await lieIn(width, height, letters)
          expect({ ...seen, pixel: seen.pixel >= pixel }).toStrictEqual({ pixel: true, outOfSight: 0, small: 0 })
        }
      })
    }

    for (const [name, width, height, pixel] of [
      ['a phone', 360, 610, 20],
      ['a phone on its side', 580, 330, 18],
      ['a tablet held upright', 696, 810, 28],
      ['a large window', 1080, 680, 32],
    ] as const) {
      await it(`has room for a row of three pictures on ${name}`, async () => {
        for (const letters of [1, 1.25]) {
          const seen = await lieIn(width, height, letters, SIDES)
          expect({ ...seen, pixel: seen.pixel >= pixel }).toStrictEqual({ pixel: true, outOfSight: 0, small: 0 })
        }
      })
    }

    // So large is a dot of a picture of three by three tiles, and of one beside the choice of a size.
    for (const [name, width, height, ofPiece, ofNew] of [
      ['a phone', 360, 610, 7, 20],
      ['a phone on its side', 580, 330, 6, 18],
      ['a tablet held upright', 696, 810, 10, 28],
      ['a large window', 1080, 680, 11, 32],
    ] as const) {
      await it(`has room for three by three tiles, and for the choice of a size, on ${name}`, async () => {
        for (const letters of [1, 1.25]) {
          const piece = await lieIn(width, height, letters, [{ tiles: { columns: 3, rows: 3 } }])
          const fresh = await lieIn(width, height, letters, SIZES)
          const seen = [piece, fresh].map(({ pixel, ...hidden }, at) => [
            pixel >= [ofPiece, ofNew][at] || pixel,
            hidden,
          ])
          const whole = [true, { outOfSight: 0, small: 0 }]
          expect(seen).toStrictEqual([whole, whole])
        }
      })
    }

    await it('has several pictures side by side, each with steps of its own', async () => {
      const page = openPage(5, [{ name: 'Front' }, { name: 'Side' }, { name: 'Back' }])
      expect(page.hasRow()).toBe(true)
      page.keys('Left', 'space', 'Page_Down')
      expect([page.at(), page.seen()[2], page.hasHint()]).toStrictEqual([1, '.....', true])
      page.keys('Shift+Right', 'Ctrl+z', 'Ctrl+z')
      expect(page.changed()).toStrictEqual([1, null, null])
      page.keys('Page_Down', 'Page_Down', 'space')
      expect([page.at(), page.changed()]).toStrictEqual([2, [1, null, 1]])
      page.keys('Page_Up', 'Page_Up', 'Ctrl+z')
      expect(page.changed()).toStrictEqual([null, null, 1])
      page.close()
    })

    await it('ends the stroke on its picture when somebody goes to the next one', async () => {
      const page = openPage(5, [{ name: 'Front' }, { name: 'Side' }])
      page.fingerDown(1, 1)
      page.keys('Page_Down')
      page.finger.slideTo(1, 4)
      page.finger.up()
      expect([page.changed(), page.drawn()]).toStrictEqual([[1, null], 1])
      page.close()
    })

    await it('never takes what lies below for a part of the picture', async () => {
      const page = openPage(5, [{ below: plain(5, 200) }])
      expect([page.hasRow(), page.changed()]).toStrictEqual([false, [null]])
      page.pickAt(2, 2)
      expect(page.colour()).toBe(usual(0, 2))
      page.keys('Left', 'space', 'Ctrl+z')
      expect(page.changed()).toStrictEqual([null])
      page.close()
    })

    await it('tells a picture that was wiped from one nobody touched', async () => {
      const page = openPage(5, [{ start: plain(5, 200) }, { start: plain(5, 100) }])
      expect([page.hasHint(), page.changed()]).toStrictEqual([false, [null, null]])
      page.startOver()
      expect(page.changed()).toStrictEqual([0, null])
      page.keys('Ctrl+z')
      expect(page.changed()).toStrictEqual([null, null])
      page.close()
    })

    await it('shows what a finger hides, but not for a tap, and not once a pixel is as large as its tip', async () => {
      const page = openPage(16)
      await page.isReady()
      page.finger.down(3, 3)
      expect(page.hasLens()).toBe(false)
      await until(page.hasLens)
      page.finger.slideTo(3, 6)
      expect(page.hasLens()).toBe(true)
      page.finger.up()
      expect(page.hasLens()).toBe(false)
      page.zoomIn()
      page.finger.down(9, 9)
      // Well after the lens would have come: that nothing happens cannot be waited for.
      await pause(300)
      expect(page.hasLens()).toBe(false)
      page.close()
    })

    await it('takes the colour below a finger that stays, and leaves no dot', async () => {
      for (const isZoomed of [false, true]) {
        const page = openPage(16)
        await page.isReady()
        if (isZoomed) page.zoomIn()
        page.finger.down(8, 8)
        page.finger.up()
        expect(page.seen()[8][8]).toBe('a')
        page.keys('5')
        page.finger.down(8, 8)
        expect(page.seen()[8][8]).toBe('b')
        await until(() => page.colour() === usual(0, 2))
        expect([page.seen()[8][8], page.isDrawing(), page.hasLens()]).toStrictEqual(['a', false, true])
        page.finger.up()
        expect([page.hasLens(), page.drawn()]).toStrictEqual([false, 1])
        page.close()
      }
    })

    await it('leaves the dot of a finger that goes early, moves on, or rubs out', async () => {
      const page = openPage(16)
      await page.isReady()
      page.finger.down(8, 8)
      page.finger.slideTo(8, 10)
      page.finger.up()
      expect(page.seen()[8].slice(8, 11)).toBe('aaa')
      page.keys('5')
      page.finger.down(8, 8)
      await until(page.hasLens)
      page.finger.up()
      page.finger.down(8, 9)
      page.finger.slideTo(9, 9)
      // Longer than it takes to take a colour.
      await pause(1200)
      page.finger.up()
      expect([page.seen()[8].slice(8, 11), page.colour()]).toStrictEqual(['bba', usual(0, 4)])
      page.keys('e')
      page.finger.down(8, 8)
      await pause(1200)
      page.finger.up()
      expect([page.seen()[8].slice(8, 11), page.colour()]).toStrictEqual(['.ba', usual(0, 4)])
      page.close()
    })

    await it('has one line for an empty picture, until the first stroke', async () => {
      const page = openPage()
      expect(page.hasHint()).toBe(true)
      page.keys('Left', 'space')
      expect([page.hasHint(), page.drawn()]).toStrictEqual([false, 1])
      page.close()
    })
  })
}
