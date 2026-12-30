/** Drawing on the page by keys and by fingers. Needs GTK and a display, so it skips under headless runners. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the page to draw a picture on', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    if (!rig?.hasDisplay()) {
      await it.skip('needs GJS + a display: the page to draw a picture on')
      return
    }
    const { lieIn, openPage, usual } = await import('./picture-page.probe.ts')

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

    await it('has one line for an empty picture, until the first stroke', async () => {
      const page = openPage()
      expect(page.hasHint()).toBe(true)
      page.keys('Left', 'space')
      expect([page.hasHint(), page.drawn()]).toStrictEqual([false, 1])
      page.close()
    })
  })
}
