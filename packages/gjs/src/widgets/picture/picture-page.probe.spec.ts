/** Drawing on the page by keys and by fingers. Needs GTK and a display, so it skips under headless runners. */

import { describe, expect, it } from '@gjsify/unit'
import { colourAt } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Way = ReadonlyArray<readonly [row: number, column: number]>

/** By hand: places as "row,column", with what is behind the comma. */
const way = (places: string): Way =>
  places.split(' ').map((place) => {
    const [row, column] = place.split(',').map(Number)
    return [row, column]
  })
const ROUGH_LINE = way('4,1 4.2,4 4.5,6 4.52,8 4.3,11 4,13')
const ROUGH_BOX = way('2,2 2.1,5 1.6,7 1.45,9 2,12 5,12.2 7,11.8 9,12 9.1,9 9.6,7 9,4 9,2 7,2.2 5,1.8 2.9,2.1')
const HALF_BOX = way('3,1 3,2 2.4,3 3,5 5,5 7,5.6 9,5 9,3 9,1 7,1 5,0.9 3.6,1')

/** As GTK writes a colour. */
const rgbOf = (colour: string): string =>
  `rgb(${[1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16)).join(',')})`

export default async () => {
  await describe('the page to draw a picture on', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    if (!rig?.hasDisplay()) {
      await it.skip('needs GJS + a display: the page to draw a picture on')
      return
    }
    const { figureOf, heroOf, inGame, lieIn, openPage, plain, SIDES, SIZE, SIZES, usual, wearStyles, withChooser } =
      await import('./picture-page.probe.ts')
    const takeOffStyles = wearStyles()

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
      // Darker than that there is none, and who asks for a colour wants to draw.
      page.keys('e', 'comma')
      expect([page.colour(), page.tool()]).toStrictEqual([usual(0, 0), 'pencil'])
      // The same one once more does not count as the one before.
      page.keys('Left', 'space', '5', '5', 'x')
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

    await it('shows the shades of the colour in hand, and one from nowhere first, with shades of its own', async () => {
      const page = openPage(SIZE, [{ start: plain(SIZE, 120) }])
      const before = page.colours()
      expect(before.near).toStrictEqual(before.all)
      expect(before.near[2]).toBe('Red, medium *')
      page.keys('5')
      expect(page.colours().near[4]).toBe('Red, very light *')
      page.pickAt(1, 1)
      expect(page.colour()).toBe('#785a5a')
      const after = page.colours()
      expect(after.near).toStrictEqual(after.all)
      expect(after.near.filter((name) => name.endsWith('*'))).toStrictEqual([after.near[2]])
      expect(after.rows).toBe(before.rows + 1)
      // It stays among them, and its shades are there once.
      page.keys('1', '2', 'x')
      page.pickAt(1, 1)
      expect(page.colours()).toStrictEqual(after)
      page.keys('x', 'x')
      expect(page.colour()).toBe('#785a5a')
      page.close()
    })

    await it('offers all colours behind the row, and goes away with the one that is taken', async () => {
      const page = openPage()
      const dialog = page.openColours()
      expect([dialog.count, dialog.marked()]).toStrictEqual([page.colours().rows * 5, ['Red, medium *']])
      page.keys('e')
      dialog.take(6)
      expect(await dialog.isGone()).toBe(true)
      expect([page.colour(), page.tool(), page.colours().near[1]]).toStrictEqual([
        usual(1, 1),
        'pencil',
        'Orange, dark *',
      ])
      page.close()
    })

    await it('takes any colour there is, from the page and from all colours, and keeps the old one without an answer', async () => {
      const page = openPage()
      const began = await withChooser('#123456', async () => {
        page.askOwnColour()
        await until(() => page.colour() === '#123456')
      })
      expect(began).toStrictEqual([rgbOf(usual(0, 2))])
      expect(page.colours().near[2].endsWith('*')).toBe(true)
      const { rows } = page.colours()
      const dialog = page.openColours()
      await withChooser(null, async () => {
        dialog.askOwn()
        expect(await dialog.isGone()).toBe(true)
      })
      expect([page.colour(), page.colours().rows]).toStrictEqual(['#123456', rows])
      const again = page.openColours()
      await withChooser('#654321', async () => {
        again.askOwn()
        await until(() => page.colour() === '#654321')
      })
      expect(page.colours().rows).toBe(rows + 1)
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

    await it('shows a shape while the finger draws it, and has one step of it when it is lifted', async () => {
      const page = openPage()
      page.keys('u')
      page.finger.down(1, 0)
      page.finger.slideTo(1, 4)
      expect([page.seen()[1], page.drawn()]).toStrictEqual(['aaaaa', 0])
      page.finger.slideTo(3, 2)
      expect(page.seen()).toStrictEqual(['.....', 'a....', '.a...', '..a..', '.....'])
      page.finger.up()
      expect(page.drawn()).toBe(1)
      page.keys('Ctrl+z')
      expect(page.seen().join('')).toBe('.'.repeat(25))
      page.finger.down(1, 0)
      page.finger.slideTo(3, 2)
      page.secondFinger()
      expect([page.seen().join(''), page.drawn()]).toStrictEqual(['.'.repeat(25), 2])
      page.close()
    })

    await it('writes a shape into the game when the finger is lifted, and not before', async () => {
      const game = inGame(5)
      const page = openPage(5, [game.paper])
      page.keys('u', 'u')
      page.finger.down(0, 0)
      page.finger.slideTo(4, 4)
      page.finger.slideTo(2, 2)
      expect(game.pixels()).toStrictEqual([])
      page.finger.up()
      expect(game.pixels()).toStrictEqual([8])
      page.close()
    })

    await it('makes a rough stroke clean when the hand rests, and lets it be pulled on until it lifts', async () => {
      const page = openPage(16)
      await page.isReady()
      page.drag(ROUGH_BOX)
      const rough = page.seen()
      await until(() => page.seen().join() !== rough.join())
      const clean = page.seen()
      expect([clean[2], clean[5], clean[9]]).toStrictEqual(['..aaaaaaaaaaa...', '..a.........a...', '..aaaaaaaaaaa...'])
      expect([page.drawn(), page.isDrawing()]).toStrictEqual([0, true])
      // A hand that trembles moves nothing.
      const end = ROUGH_BOX[ROUGH_BOX.length - 1]
      page.slideFrom(end, 3, -3)
      expect(page.seen()).toStrictEqual(clean)
      const dot = page.page.canvas.zoom
      page.slideFrom(end, -10, 0)
      page.slideFrom(end, -10 - dot, 0)
      expect(page.seen()[2]).toBe('.aaaaaaaaaaaa...')
      page.finger.up()
      expect([page.drawn(), page.seen()[9]]).toStrictEqual([1, '.aaaaaaaaaaaa...'])
      // The rough one was never there: one step back is the empty paper.
      page.keys('Ctrl+z')
      expect(page.changed()).toStrictEqual([null])
      page.close()
    })

    await it('turns a line about its beginning, and a trembling finger rests, too', async () => {
      const page = openPage(16)
      await page.isReady()
      page.drag(ROUGH_LINE, true)
      const rough = page.seen()
      // A finger is never still while it is down.
      const end = ROUGH_LINE[ROUGH_LINE.length - 1]
      let by = 0
      await until(() => {
        by = (by + 3) % 8
        page.slideFrom(end, by, 4 - by)
        return page.seen().join() !== rough.join()
      })
      expect(page.seen()[4]).toBe('.aaaaaaaaaaaaa..')
      page.slideFrom(end, 0, 14)
      page.slideFrom(end, 0, 14 + 5 * page.page.canvas.zoom)
      const turned = page.seen()
      expect([turned[4][1], turned[9][13], turned[4][13]]).toStrictEqual(['a', 'a', '.'])
      page.finger.up()
      expect(page.drawn()).toBe(1)
      page.close()
    })

    await it('leaves a stroke alone that goes on in time, looks like nothing, or is no pencil', async () => {
      const page = openPage(16)
      await page.isReady()
      const rests = () => new Promise((done) => setTimeout(done, 800))
      const stays = async (drawn: Way) => {
        page.startOver()
        page.drag(drawn)
        const rough = page.seen().join()
        await rests()
        const isSame = page.seen().join() === rough
        page.finger.up()
        return isSame
      }
      expect(
        await stays([
          [2, 2],
          [8, 4],
          [2, 6],
          [8, 8],
          [2, 10],
          [8, 12],
        ]),
      ).toBe(true)
      expect(
        await stays([
          [2, 2],
          [2, 4],
          [4, 4],
          [4, 2],
          [2, 2],
        ]),
      ).toBe(true)
      // It rested too short, and after the corner it is something else.
      page.startOver()
      page.drag(ROUGH_LINE)
      await new Promise((done) => setTimeout(done, 300))
      page.slideFrom(ROUGH_LINE[ROUGH_LINE.length - 1], 0, 6 * page.page.canvas.zoom)
      const corner = page.seen().join()
      await rests()
      expect(page.seen().join()).toBe(corner)
      page.finger.up()
      page.startOver()
      page.keys('g', 'space', 'e')
      page.drag(ROUGH_LINE)
      const rubbed = page.seen().join()
      await rests()
      expect(page.seen().join()).toBe(rubbed)
      page.finger.up()
      page.close()
    })

    await it('lets a finger tremble as far on a picture that is near as on one that is far', async () => {
      const page = openPage(16)
      await page.isReady()
      const { canvas } = page.page
      const end = ROUGH_LINE[ROUGH_LINE.length - 1]
      /** Whether it became clean while the finger went to and fro by so many pixels of the screen. */
      const isCleanAt = async (by: number) => {
        page.startOver()
        page.drag(ROUGH_LINE, true)
        const rough = page.seen().join()
        const begun = Date.now()
        let side = 1
        await until(() => {
          side = -side
          page.slideFrom(end, side * by, 0)
          // Longer than it has to rest, also where the app is slow.
          return page.seen().join() !== rough || Date.now() - begun > 1500
        })
        const isClean = !page.seen()[5].includes('a')
        page.finger.up()
        return isClean
      }
      const far = canvas.zoom
      const whenFar = [await isCleanAt(5), await isCleanAt(16)]
      while (canvas.zoom < 2 * far) canvas.zoomBy(1)
      expect([whenFar, [await isCleanAt(5), await isCleanAt(16)]]).toStrictEqual([
        [true, false],
        [true, false],
      ])
      page.close()
    })

    await it('takes no stall of the app for a hand that rests', async () => {
      const page = openPage(16)
      await page.isReady()
      page.drag(ROUGH_LINE)
      const rough = page.seen()[4]
      page.stallThenSlide(700, 10, 13)
      await until(() => page.seen()[10][13] === 'a')
      expect([page.seen()[4], page.seen()[8][13]]).toStrictEqual([rough, 'a'])
      page.finger.up()
      page.close()
    })

    await it('is full for who likes shapes full, stands on both sides, and Escape takes it away', async () => {
      const page = openPage(16)
      await page.isReady()
      const choice = await page.openShapes()
      await choice.take(2)
      page.keys('b', 'm')
      page.drag(HALF_BOX)
      const rough = page.seen().join()
      await until(() => page.seen().join() !== rough)
      expect(page.seen()[6]).toBe('.aaaaa....aaaaa.')
      page.keys('Escape')
      expect([page.changed(), page.isDrawing()]).toStrictEqual([[null], false])
      page.finger.up()
      expect(page.drawn()).toBe(0)
      page.close()
    })

    await it('shows a friend the clean shape in place of the rough stroke, before the hand goes up', async () => {
      const { paper, pixels } = inGame(16)
      const said: string[] = []
      const source = {
        come: () => () => {},
        tell() {},
        draw: (_at: number, _step: string | null, cells: ReadonlyMap<number, unknown>) =>
          void said.push([...cells.keys()].sort((one, two) => one - two).join()),
        lift: (isDone: boolean) => void said.push(isDone ? 'done' : 'gone'),
      }
      const page = openPage(16, [paper], [360, 640], null, true, undefined, undefined, source)
      await page.isReady()
      page.drag(ROUGH_LINE)
      const rough = said[said.length - 1]
      await until(() => said[said.length - 1] !== rough)
      expect(said[said.length - 1]).toBe(Array.from({ length: 13 }, (_, i) => 4 * 16 + 1 + i).join())
      expect(pixels()).toStrictEqual([])
      page.finger.up()
      expect([said[said.length - 1], pixels()]).toStrictEqual(['done', [13]])
      page.close()
    })

    await it('tells once that one can rest, after a stroke that would have fitted', async () => {
      const told: string[] = []
      const tips = {
        isSeen: (id: string) => told.includes(id),
        markSeen: (id: string) => void told.push(id),
        markUnseen() {},
      }
      const open = () => openPage(16, [{}], [360, 640], null, true, undefined, undefined, undefined, tips)
      const page = open()
      await page.isReady()
      page.drag([
        [2, 2],
        [8, 4],
        [2, 6],
        [8, 8],
      ])
      page.finger.up()
      expect(page.hint()).toBe(null)
      page.drag(ROUGH_BOX)
      page.finger.up()
      expect([page.hint(), told.length]).toStrictEqual(['Hold still at the end for a moment, and it gets straight.', 1])
      page.drag(ROUGH_LINE)
      page.finger.up()
      expect(page.hint()).toBe(null)
      page.close()
      // Who found out alone is not told.
      told.length = 0
      const other = open()
      await other.isReady()
      other.drag(ROUGH_LINE)
      await until(() => told.length > 0)
      other.finger.up()
      expect([told, other.hint()]).toStrictEqual([['clean-shape'], null])
      other.close()
    })

    await it('draws a shape by keys: a beginning, an end, Escape', async () => {
      const page = openPage()
      // In the middle; the first arrow only brings the frame up.
      page.keys('u', 'u', 'Left', 'Return', 'Right', 'Right', 'Up', 'Up')
      expect([page.seen(), page.drawn()]).toStrictEqual([['..aaa', '..a.a', '..aaa', '.....', '.....'], 0])
      page.keys('Return', 'Left')
      expect([page.seen()[0], page.drawn()]).toStrictEqual(['..aaa', 1])
      page.keys('Ctrl+z', 'space', 'Left', 'Escape')
      expect([page.seen().join(''), page.isDrawing()]).toStrictEqual(['.'.repeat(25), false])
      // Shift walks as well: it is for even sides, and draws nothing of its own here.
      page.keys('Shift+Down')
      expect(page.seen().join('')).toBe('.'.repeat(25))
      page.close()
    })

    await it('drops with Escape what the finger or the mouse still draws, whatever the hand does until it lifts', async () => {
      const page = openPage()
      page.keys('u')
      page.finger.down(1, 0)
      page.finger.slideTo(1, 3)
      // Else the dialog around the page would hear of it and close.
      expect(page.takesKey('Escape')).toBe(true)
      page.finger.slideTo(3, 3)
      page.finger.up()
      expect([page.seen().join(''), page.drawn(), page.isDrawing()]).toStrictEqual(['.'.repeat(25), 0, false])
      expect(page.takesKey('Escape')).toBe(false)
      page.close()
    })

    await it('makes all sides equally long with Shift, also in the middle of it', async () => {
      const page = openPage()
      page.keys('u', 'u')
      page.finger.down(0, 0)
      page.finger.slideTo(1, 3)
      expect(page.seen()).toStrictEqual(['aaaa.', 'aaaa.', '.....', '.....', '.....'])
      page.shift(true)
      expect(page.seen()).toStrictEqual(['aaaa.', 'a..a.', 'a..a.', 'aaaa.', '.....'])
      page.shift(false)
      page.finger.up()
      expect(page.seen()[2]).toBe('.....')
      page.close()
    })

    await it('draws a shape on both sides, and in another colour, as soon as somebody says so', async () => {
      const page = openPage()
      page.keys('u', 'Left', 'Up', 'Left', 'space', 'Up')
      expect(page.seen().slice(0, 2)).toStrictEqual(['.a...', '.a...'])
      page.keys('m')
      expect(page.seen().slice(0, 2)).toStrictEqual(['.a.a.', '.a.a.'])
      page.keys('5')
      expect(page.seen().slice(0, 2)).toStrictEqual(['.b.b.', '.b.b.'])
      page.keys('space')
      expect(page.drawn()).toBe(1)
      page.close()
    })

    await it('keeps the shape when somebody takes another tool, goes elsewhere, or leaves', async () => {
      for (const go of ['tool', 'focus', 'leave', 'away'] as const) {
        const page = openPage()
        await until(page.hasFocus)
        page.keys('u', 'Left', 'space', 'Right')
        expect(page.drawn()).toBe(0)
        if (go === 'tool') page.keys('b')
        if (go === 'focus') page.leaveCanvas()
        if (go === 'leave') page.finish()
        if (go === 'away') page.putAway()
        expect([go, page.isDrawing(), page.drawn(), page.seen()[2]]).toStrictEqual([go, false, 1, '..aa.'])
        page.close()
      }
    })

    await it('has the shapes behind their button, and by one key after the other', async () => {
      const page = openPage()
      const shapes = await page.openShapes()
      expect(shapes.names).toStrictEqual(['Line', 'Box', 'Full box', 'Circle', 'Full circle'])
      await shapes.take(3)
      expect([page.tool(), page.shape()]).toStrictEqual(['shape', 'circle'])
      await until(page.hasFocus)
      page.keys('b', 'u')
      expect(page.shape()).toBe('circle')
      page.keys('u', 'u')
      expect(page.shape()).toBe('line')
      // The hand has the shape again after it picked a colour.
      page.keys('i', 'space')
      expect([page.tool(), page.isDrawing()]).toStrictEqual(['shape', false])
      page.close()
    })

    await it('shows all shapes inside of the window, upright, on its side and in a large one', async () => {
      for (const size of [
        [360, 640],
        [640, 360],
        [1080, 680],
      ] as Array<[number, number]>) {
        const page = openPage(SIZE, [{}], size)
        await page.isReady()
        const shapes = await page.openShapes()
        await until(shapes.isInWindow)
        await shapes.take(0)
        page.close()
      }
    })

    await it('moves a part with the finger, in one step, and what it goes over is still there', async () => {
      const game = inGame(5)
      const page = openPage(5, [game.paper])
      page.keys('Left', 'Up', 'Left', 'Left', 'space', '5', 'Down', 'Shift+Right', 'Shift+Right')
      expect(page.seen()).toStrictEqual(['.....', 'a....', 'bbb..', '.....', '.....'])
      const before = game.pixels().length
      page.keys('v')
      const drag = (from: [number, number], ...to: Array<[number, number]>) => {
        page.finger.down(...from)
        for (const place of to) page.finger.slideTo(...place)
        page.finger.up()
      }
      drag([0, 0], [1, 1])
      expect(page.frame()).toStrictEqual([0, 0, 2, 2])
      drag([0, 0], [1, 0], [1, 2])
      expect([page.seen(), page.frame()]).toStrictEqual([
        ['.....', '.....', 'bba..', '.....', '.....'],
        [1, 2, 2, 2],
      ])
      drag([1, 2], [2, 2])
      expect([page.seen()[2], page.seen()[3]]).toStrictEqual(['bbb..', '..a..'])
      expect(game.pixels().length).toBe(before)
      page.finger.down(4, 4)
      page.finger.up()
      expect([page.frame(), game.pixels().slice(before)]).toStrictEqual([null, [2]])
      page.close()
    })

    await it('moves a part by keys, clears it, and puts it down with Escape before the page closes', async () => {
      const page = openPage()
      page.keys('Left', 'space', 'v', 'space', 'Right', 'space')
      expect(page.frame()).toStrictEqual([2, 2, 2, 1])
      page.keys('Down', 'Down', 'Left')
      expect([page.seen()[4], page.frame(), page.drawn()]).toStrictEqual(['.a...', [4, 1, 2, 1], 1])
      expect(page.takesKey('Escape')).toBe(true)
      expect([page.seen()[4], page.frame(), page.drawn()]).toStrictEqual(['.a...', null, 2])
      expect(page.takesKey('Escape')).toBe(false)
      page.keys('Ctrl+z')
      expect(page.seen()[2]).toBe('..a..')
      page.finger.down(2, 1)
      page.finger.slideTo(2, 3)
      page.finger.up()
      page.keys('Up', 'Delete')
      expect([page.seen().join(''), page.frame(), page.drawn()]).toStrictEqual(['.'.repeat(25), null, 4])
      page.keys('Ctrl+z')
      expect(page.seen()[2]).toBe('..a..')
      page.close()
    })

    await it('has two buttons beside a frame, on no part of it, and none while the hand moves it', async () => {
      const all = SIZE - 1
      for (const size of [
        [360, 640],
        [640, 360],
        [1080, 680],
      ] as Array<[number, number]>) {
        for (const [from, to] of [
          [
            [1, 1],
            [2, 2],
          ],
          [
            [0, 0],
            [all, all],
          ],
          [
            [0, 3],
            [all, all],
          ],
        ] as Array<[[number, number], [number, number]]>) {
          const page = openPage(SIZE, [{}], size)
          await page.isReady()
          page.keys('v')
          page.finger.down(...from)
          page.finger.slideTo(...to)
          expect(page.hasPartButtons()).toBe(false)
          page.finger.up()
          const { names, areGood, meets } = await page.partButtons()
          expect([size, from, areGood, names]).toStrictEqual([size, from, true, ['Once more', 'Clear']])
          expect([meets(), page.tabsToPart()]).toStrictEqual([[true, true], true])
          page.finger.down(...from)
          expect(page.hasPartButtons()).toBe(false)
          page.finger.up()
          await page.partButtons()
          page.keys('b')
          expect(page.hasPartButtons()).toBe(false)
          page.close()
        }
      }
    })

    await it('copies the part beside it, and clears it, by button and by key', async () => {
      const page = openPage()
      page.keys('Left', 'space', 'v', 'space', 'Right', 'space')
      const buttons = await page.partButtons()
      buttons.press(0)
      expect([page.seen()[2], page.frame(), page.hasFocus()]).toStrictEqual(['a.a..', [2, 0, 2, 1], true])
      page.keys('Up', 'Ctrl+d')
      expect([page.seen()[1], page.seen()[2], page.frame()]).toStrictEqual(['a..a.', '..a..', [1, 3, 2, 1]])
      buttons.press(1)
      expect([page.seen()[1], page.seen()[2], page.frame()]).toStrictEqual(['a....', '..a..', null])
      // Nothing is in the hand any more.
      page.keys('Ctrl+d', 'Delete')
      expect([page.seen()[1], page.seen()[2]]).toStrictEqual(['a....', '..a..'])
      page.close()
    })

    await it('mirrors the part alone, and stays the switch it was', async () => {
      const page = openPage()
      page.keys('Left', 'space', 'v', 'space', 'Right', 'Up', 'space')
      expect(page.mirror()).toStrictEqual([false, 'Mirror the part'])
      page.pressMirror()
      expect([page.seen()[2], page.mirror()]).toStrictEqual(['...a.', [false, 'Mirror the part']])
      page.keys('m')
      expect(page.seen()[2]).toBe('..a..')
      page.keys('m', 'b')
      expect([page.seen()[2], page.drawn(), page.mirror()]).toStrictEqual(['...a.', 2, [false, 'Both sides at once']])
      page.pressMirror()
      expect(page.mirror()).toStrictEqual([true, 'Both sides at once'])
      page.close()
    })

    await it('never loses a part that was moved: another tool, Undo, two fingers, or leaving', async () => {
      for (const go of ['tool', 'undo', 'fingers', 'leave', 'away'] as const) {
        const page = openPage()
        page.keys('Left', 'space', 'v', 'space', 'Right', 'space', 'Down')
        expect([page.seen()[3], page.drawn()]).toStrictEqual(['..a..', 1])
        if (go === 'tool') page.keys('e')
        if (go === 'undo') page.keys('Ctrl+z', 'Ctrl+Shift+z')
        if (go === 'fingers') {
          page.finger.down(3, 2)
          page.finger.slideTo(0, 0)
          page.secondFinger()
          expect([page.seen()[3], page.frame(), page.drawn()]).toStrictEqual(['..a..', [3, 2, 2, 1], 1])
          page.finish()
        }
        if (go === 'leave') page.finish()
        if (go === 'away') page.putAway()
        expect([go, page.seen()[3], page.seen()[2], page.frame()]).toStrictEqual([go, '..a..', '.....', null])
        expect(page.drawn()).toBe(go === 'undo' ? 4 : 2)
        page.close()
      }
    })

    // The page of a phone upright and on its side, of a tablet and of a large window; at least so large is a pixel of 16.
    for (const [name, width, height, pixel] of [
      ['a phone', 360, 610, 21],
      ['a phone on its side', 580, 330, 17],
      ['a low window', 574, 440, 17],
      ['a tablet held upright', 696, 810, 30],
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
      ['a phone', 360, 610, 19],
      ['a phone on its side', 580, 330, 17],
      ['a tablet held upright', 696, 810, 27],
      ['a large window', 1080, 680, 32],
    ] as const) {
      await it(`has room for a figure with its steps, also with four sides, on ${name}`, async () => {
        for (const letters of [1, 1.25]) {
          for (const sides of [
            ['Front', 'Side', 'Back'],
            ['Front', 'Left', 'Right', 'Back'],
          ]) {
            const seen = await lieIn(width, height, letters, figureOf(...sides))
            const hidden = { outOfSight: seen.outOfSight, small: seen.small }
            expect([seen.pixel >= pixel - 1 || seen.pixel, hidden]).toStrictEqual([true, { outOfSight: 0, small: 0 }])
          }
        }
      })

      await it(`has room for a row of three pictures on ${name}`, async () => {
        for (const letters of [1, 1.25]) {
          const seen = await lieIn(width, height, letters, SIDES)
          expect({ ...seen, pixel: seen.pixel >= pixel }).toStrictEqual({ pixel: true, outOfSight: 0, small: 0 })
        }
      })
    }

    // So large is a dot of a picture of three by three tiles, and of one beside the choice of a size.
    for (const [name, width, height, ofPiece, ofNew] of [
      ['a phone', 360, 610, 7, 19],
      ['a phone on its side', 580, 330, 5, 17],
      ['a tablet held upright', 696, 810, 10, 27],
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

    await it('has the steps of a figure beside its sides, and stays at the step when somebody turns it', async () => {
      const page = openPage(16, [...figureOf('Front', 'Side'), { name: 'Back', step: 'Stand' }])
      const steps = ['Stand', 'Step 1', 'Step 2']
      expect([page.at(), page.rows()]).toStrictEqual([0, { side: 0, step: 0, steps }])
      page.press('step', 2)
      expect([page.at(), page.rows()]).toStrictEqual([2, { side: 0, step: 2, steps }])
      page.press('side', 1)
      expect([page.at(), page.rows()]).toStrictEqual([5, { side: 1, step: 2, steps }])
      // From behind it only stands.
      page.press('side', 2)
      expect([page.at(), page.rows().side, page.rows().steps]).toStrictEqual([6, 2, null])
      page.keys('Page_Up', 'Page_Up')
      expect([page.at(), page.rows()]).toStrictEqual([4, { side: 1, step: 1, steps }])
      page.close()
    })

    await it('shows the picture before a step faintly below it, as it is now', async () => {
      const page = openPage(16, figureOf('Front'))
      const red = (at: number) => colourAt(plain(1, at), 0, 0)
      expect(page.below()).toBe(red(0))
      page.finger.down(0, 0)
      page.finger.up()
      const drawn = page.colour()
      page.keys('Page_Down')
      expect(page.below()).toBe(drawn)
      page.keys('Page_Down')
      expect(page.below()).toBe(red(10))
      page.close()
    })

    /** A figure whose steps are of these reds, the other foot turned round. */
    const walkOf = (reds: readonly number[]) => () =>
      reds.map((red, at) => ({ picture: plain(16, red), ms: 40, isMirrored: at === 2 }))

    await it('lets a figure walk in the game, new after each stroke, and stops it at a tap', async () => {
      const reds = [100, 110, 120]
      const walk = walkOf(reds)
      const page = openPage(16, [
        ...figureOf('Front').map((paper) => ({ ...paper, walk })),
        { name: 'Back', step: 'Stand', start: plain(16, 7) },
      ])
      const seen: string[] = []
      const goesBy = (red: number) => until(() => page.walk().red === red)
      for (const red of [100, 110, 120, 100]) {
        await goesBy(red)
        seen.push(`${page.walk().red}${page.walk().isMirrored ? ' turned' : ''}`)
      }
      expect(seen).toStrictEqual(['100', '110', '120 turned', '100'])
      expect([page.walk().sign, page.walk().name]).toStrictEqual([null, 'Pause the movement'])
      page.pointAtWalk(true)
      expect(page.walk().sign).toBe('media-playback-pause-symbolic')
      page.pointAtWalk(false)
      expect(page.walk().sign).toBe(null)

      reds[1] = 200
      page.finger.down(0, 0)
      page.finger.up()
      await goesBy(200)
      expect(page.walk().red).toBe(200)

      // Then the picture one draws on stands there.
      page.tapWalk()
      const still = { red: null, isMirrored: null, sign: 'media-playback-start-symbolic', name: 'Play the movement' }
      expect(page.walk()).toStrictEqual(still)
      page.keys('Page_Down')
      expect(page.walk()).toStrictEqual(still)
      page.tapWalk()
      expect([page.walk().red !== null, page.walk().sign]).toStrictEqual([true, null])
      // From behind it only stands.
      page.press('side', 1)
      expect(page.walk()).toStrictEqual({ red: null, isMirrored: null, sign: null, name: null })
      page.close()
    })

    await it('begins to walk with the first stroke of a figure nobody drew yet', async () => {
      const reds: number[] = []
      const page = openPage(16, [{ guide: plain(16, 50), walk: () => walkOf(reds)() }])
      await until(() => page.walk().name !== null)
      expect(page.walk().red).toBe(null)
      reds.push(100, 110)
      page.finger.down(0, 0)
      page.finger.up()
      await until(() => page.walk().red === 110)
      expect(page.walk().red).toBe(110)
      page.close()
    })

    await it('lets a figure stand for whoever wants less motion, until they tap', async () => {
      const page = openPage(16, [{ ...figureOf('Front')[0], walk: walkOf([100, 110]) }], undefined, null, false)
      expect([page.walk().red, page.walk().sign]).toStrictEqual([null, 'media-playback-start-symbolic'])
      page.tapWalk()
      expect([page.walk().red, page.walk().sign]).toStrictEqual([100, null])
      page.close()
    })

    await it('gives a figure that is alone the middle, and the sign never lies on somebody', async () => {
      // The icon and its circle are drawn over the meadow: white there is nowhere else, and its soft edges are never so dark.
      const reds = { figure: 10, hero: 30, sign: 255 }
      for (const size of [16, 32]) {
        for (const hero of [null, heroOf(reds.hero)]) {
          const start = plain(size, reds.figure)
          const page = openPage(size, [{ start, walk: walkOf([100, 110]) }], undefined, hero)
          page.tapWalk()
          const { width, figure, hero: other, sign } = await page.columns(reds)
          if (!hero) expect(Math.abs(figure[0] - (width - 1 - figure[1])) <= 1).toBe(true)
          const isFree = sign[0] - 4 > figure[1] && sign[1] + 4 < (hero ? other[0] : width)
          expect([size, !!hero, isFree || [width, figure, other, sign]]).toStrictEqual([size, !!hero, true])
          page.close()
        }
      }
    })

    await it('says one line about a stroke until the next one', async () => {
      const remarks = ['No room.', null]
      const page = openPage(5, [{ start: plain(5, 200), remark: () => remarks.shift() ?? null }])
      page.keys('Left', 'space')
      expect(page.hint()).toBe('No room.')
      page.keys('Left', 'space')
      expect(page.hint()).toBe(null)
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
    takeOffStyles()
  })
}
