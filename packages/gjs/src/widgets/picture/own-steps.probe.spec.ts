/** The steps somebody draws for a picture, on the page. Needs GTK and a display, so it skips under headless runners. */

import { describe, expect, it } from '@gjsify/unit'
import { colourAt, type Picture, pictureOf } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
const [PHONE, DESK]: [number, number][] = [
  [360, 640],
  [1280, 720],
]
/** So high is the row, with what is around it. */
const ROW = 52
const [RED, BLUE] = ['#d2504f', '#3a6fb0']
/** A box with a free rim. */
const BOX: Picture = pictureOf({
  rows: [
    ...Array<string>(4).fill('................'),
    ...Array<string>(8).fill('....kkkkkkkk....'),
    ...Array<string>(4).fill('................'),
  ],
  colours: { k: '#3a2618' },
})

export default async () => {
  await describe('the steps of a picture, on the page', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    if (!rig?.hasDisplay()) {
      await it.skip('needs GJS + a display: the steps of a picture, on the page')
      return
    }
    const { earlierOf, lieIn, movesOf, proposalOf, wearLetters, wearStyles } = await import('./picture-page.probe.ts')
    const { friendsOf, gameOf, openSteps } = await import('./own-steps.probe.ts')
    const paint = (page: ReturnType<typeof openSteps>, row = 0, column = 0) => {
      page.fingerDown(row, column)
      page.finger.up()
    }

    for (const [where, size] of [
      ['a phone', PHONE],
      ['a large window', DESK],
    ] as const) {
      await it(`begin from the choice how it moves, with the first one on the page, on ${where}`, async () => {
        const game = gameOf(BOX)
        const page = openSteps(game, { moves: movesOf().moves }, size)
        await page.isReady()
        expect(page.names()).toBe(null)
        const choice = await page.openMoves()
        const could = choice.canDrawSteps()
        choice.drawSteps()
        expect(page.names()).toStrictEqual(['Picture', '[Step 1]'])
        expect(page.hint()).toBe('Tap a step once more to move it or delete it.')
        await until(() => page.hasFocus())
        const again = await page.openMoves()
        expect([could, again.canDrawSteps()]).toStrictEqual([true, false])
        page.close()
      })
    }

    await it('are drawn on one by one, and a stroke on the picture is in all of them', async () => {
      const game = gameOf(BOX, 2)
      const page = openSteps(game)
      await page.isReady()
      page.goTo(1)
      paint(page)
      const red = page.colour()
      expect([game.corners(), page.changed(), page.hint()]).toStrictEqual([[null, red, null], [null], null])
      page.keys('Page_Down')
      expect([page.names(), page.onPaper(0, 0), page.below()]).toStrictEqual([
        ['Picture', 'Step 1', '[Step 2]'],
        null,
        red,
      ])
      page.goTo(0)
      page.pickAt(5, 5)
      paint(page)
      expect(game.corners()).toStrictEqual(['#3a2618', red, '#3a2618'])
      // Their steps are in one row: first the stroke on the picture goes, then the one on step 1.
      page.goTo(2)
      page.keys('Ctrl+z')
      expect([page.onPaper(0, 0), game.corners()]).toStrictEqual([null, [null, red, null]])
      page.keys('Ctrl+z')
      expect(game.corners()).toStrictEqual([null, null, null])
      page.close()
    })

    await it('take a clean shape for a rough stroke, on that step alone, and a friend sees it there', async () => {
      const game = gameOf(BOX, 2)
      const said: [string | null, string][] = []
      const friends = {
        ...friendsOf().source,
        draw: (_at: number, step: string | null, cells: ReadonlyMap<number, unknown>) =>
          void said.push([step, [...cells.keys()].sort((one, two) => one - two).join()]),
      }
      const page = openSteps(game, {}, PHONE, null, true, undefined, undefined, friends)
      await page.isReady()
      page.goTo(1)
      // A little down and up again, along the free rim above the box.
      page.drag([
        [1, 1],
        [1.2, 4],
        [1.55, 7],
        [1.3, 11],
        [1, 14],
      ])
      const rough = said.at(-1)
      await until(() => said.at(-1)?.[1] !== rough?.[1])
      const clean = Array.from({ length: 14 }, (_, i) => 16 + 1 + i)
      expect(said.at(-1)).toStrictEqual([game.ids()[1], clean.join()])
      page.finger.up()
      const inRow = () =>
        game.steps.list().map(({ picture }) => clean.filter((at) => colourAt(picture, at % 16, 1) !== null).length)
      const below = () =>
        game.steps.list().map(({ picture }) => clean.filter((at) => colourAt(picture, at % 16, 2) !== null).length)
      expect([inRow(), below()]).toStrictEqual([
        [0, 14, 0],
        [0, 0, 0],
      ])
      page.keys('Ctrl+z')
      expect([inRow(), below()]).toStrictEqual([
        [0, 0, 0],
        [0, 0, 0],
      ])
      page.close()
    })

    await it('get one more behind the one on the page, as many as a phone has room for', async () => {
      const game = gameOf(BOX, 1)
      const page = openSteps(game)
      await page.isReady()
      page.goTo(1)
      paint(page)
      page.add()
      expect([page.names(), page.onPaper(0, 0)]).toStrictEqual([['Picture', 'Step 1', '[Step 2]'], page.colour()])
      const can = [3, 4, 5, 6, 7].map(() => {
        page.add()
        return page.canAdd()
      })
      expect([can, page.names()?.length]).toStrictEqual([[true, true, true, true, false], 8])
      page.close()
    })

    await it('say with one more tap how long they stay and where they stand, and go', async () => {
      const game = gameOf(BOX, 3)
      const page = openSteps(game)
      await page.isReady()
      await page.tap(2)
      // The first tap is only the way there.
      expect(page.menu()).toBe(null)
      page.goTo(2)
      await page.tap(2)
      const [, one, two, three] = game.ids()
      expect([page.menu()?.stays, page.menu()?.can]).toStrictEqual(['usual', [true, true, true]])
      page.menu()?.stay('long')
      page.menu()?.stay('short')
      expect(game.stays()).toStrictEqual([400, 400, 200, 400])
      const before = page.menu()?.pointsAt ?? 0
      page.menu()?.earlier()
      expect([game.ids().slice(1), page.names()]).toStrictEqual([
        [two, one, three],
        ['Picture', '[Step 1]', 'Step 2', 'Step 3'],
      ])
      expect([page.menu()?.can, (page.menu()?.pointsAt ?? 0) < before]).toStrictEqual([[false, true, true], true])
      page.menu()?.later()
      page.menu()?.later()
      expect([game.ids().slice(1), page.menu()?.can]).toStrictEqual([
        [one, three, two],
        [true, false, true],
      ])
      page.menu()?.remove()
      await until(() => page.menu() === null)
      expect([game.ids().slice(1), page.names()]).toStrictEqual([
        [one, three],
        ['Picture', 'Step 1', '[Step 2]'],
      ])
      // The picture itself stays the first, and there is no picture without it.
      page.goTo(0)
      await page.tap(0)
      expect([page.menu()?.stays, page.menu()?.can]).toStrictEqual(['usual', [false, false, false]])
      page.menu()?.close()
      page.close()
    })

    await it('open their menu by keys as well, and Enter on another one goes there first', async () => {
      const page = openSteps(gameOf(BOX, 3))
      await page.isReady()
      page.goTo(1)
      // GTK does the rest with it: it makes the one with the focus the one on the page.
      expect([page.key(2, 'Return'), page.menu()]).toStrictEqual([false, null])
      expect([page.key(1, 'Return'), page.menu()?.can]).toStrictEqual([true, [false, true, true]])
      page.menu()?.close()
      await until(() => page.menu() === null)
      expect([page.key(3, 'Menu'), page.names(), page.menu()?.can]).toStrictEqual([
        true,
        ['Picture', 'Step 1', 'Step 2', '[Step 3]'],
        [true, false, true],
      ])
      page.menu()?.close()
      page.close()
    })

    await it('have a menu that says every word to its end, with letters twice as large too', async () => {
      const takeOff = wearStyles()
      const said: unknown[] = []
      for (const letters of [1, 2, 2.5]) {
        const giveBack = wearLetters(letters)
        const page = openSteps(gameOf(BOX, 2))
        await page.isReady()
        page.goTo(1)
        await page.tap(1)
        await until(() => page.menu()?.isThere() ?? false)
        said.push([letters, page.menu()?.shortened(), (page.menu()?.width() ?? 0) <= PHONE[0]])
        page.menu()?.close()
        page.close()
        giveBack()
      }
      takeOff()
      expect(said).toStrictEqual([
        [1, [], true],
        [2, [], true],
        [2.5, [], true],
      ])
    })

    await it('are gone when their beginning is taken back, and one draws on the picture again', async () => {
      const game = gameOf(BOX)
      const page = openSteps(game, { moves: movesOf().moves })
      await page.isReady()
      ;(await page.openMoves()).drawSteps()
      page.keys('Ctrl+z')
      expect(page.names()).toBe(null)
      paint(page)
      expect([page.changed(), page.onPaper(0, 0)]).toStrictEqual([[8 * 8 + 1], page.colour()])
      page.close()
    })

    await it('begin anew as the picture', async () => {
      const game = gameOf(BOX, 1)
      const page = openSteps(game)
      await page.isReady()
      page.goTo(1)
      const before = page.canStartOver()
      paint(page)
      const after = page.canStartOver()
      page.startOver()
      expect([before, after, game.corners(), page.canStartOver()]).toStrictEqual([false, true, [null, null], false])
      expect(page.onPaper(5, 5)).toBe('#3a2618')
      page.close()
    })

    await it('stay under the hand of whoever draws on one while a friend moves it, and let go when it is gone', async () => {
      const game = gameOf(BOX, 2)
      const page = openSteps(game)
      await page.isReady()
      page.goTo(1)
      const [, one, two] = game.ids()
      page.fingerDown(0, 0)
      game.steps.add('picture')
      page.friendDid()
      expect(page.names()).toStrictEqual(['Picture', 'Step 1', '[Step 2]', 'Step 3'])
      page.finger.up()
      expect(game.corners()).toStrictEqual([null, null, page.colour(), null])
      page.fingerDown(1, 1)
      game.steps.remove(one)
      page.friendDid()
      expect(page.names()).toStrictEqual(['Picture', '[Step 1]', 'Step 2'])
      // The hand is still down, and what it does belongs to no other step.
      page.finger.slideTo(0, 0)
      page.finger.up()
      expect([game.corners(), game.ids()[2]]).toStrictEqual([[null, null, null], two])
      page.close()
    })

    await it('have nothing to do with what is proposed for the picture and how it used to be', async () => {
      const earlier = earlierOf([{ id: '1', name: 'Yesterday', pictures: [gameOf(BOX).inGame.read() as Picture] }])
      const other = pictureOf({ rows: Array<string>(16).fill('k'.repeat(16)), colours: { k: RED } })
      const source = { ...earlier.source, read: () => [{ id: '1', name: 'Yesterday', pictures: [other] }] }
      const proposal = proposalOf({ cells: [[0, 0, RED]] }).source
      const page = openSteps(gameOf(BOX, 1), {}, PHONE, null, true, proposal, source)
      await page.isReady()
      await until(() => page.hasProposal())
      page.compare(true)
      page.goTo(1)
      await until(() => !page.hasProposal())
      expect([page.hasProposal(), page.onPaper(0, 0)]).toStrictEqual([false, null])
      page.clock()?.set_active(true)
      expect([page.names(), page.earlier()]).toStrictEqual([['[Picture]', 'Step 1'], ['Yesterday']])
      page.goTo(1)
      expect([page.names(), page.earlier()]).toStrictEqual([['Picture', '[Step 1]'], null])
      page.close()
    })

    await it('show what a friend draws on one of them there, and on no other', async () => {
      const game = gameOf(BOX, 2)
      const mia = friendsOf()
      const page = openSteps(game, {}, PHONE, null, true, undefined, undefined, mia.source)
      await page.isReady()
      const [, one, two] = game.ids()
      const seen = (step: string | null) => {
        mia.draws(step, BLUE)
        return [0, 1, 2].map((at) => {
          page.goTo(at)
          return page.onPaper(0, 0)
        })
      }
      expect([seen(null), seen(one), seen(two)]).toStrictEqual([
        [BLUE, null, null],
        [null, BLUE, null],
        [null, null, BLUE],
      ])
      expect(page.dots()).toStrictEqual([0, 0, 1])
      // We say where we are as well.
      expect(mia.said().slice(0, 4)).toStrictEqual([null, one, two, null])
      page.close()
    })

    for (const [where, width, height, lower] of [
      ['a phone', 360, 610, ROW],
      // There the row stands in the column beside the picture.
      ['a phone on its side', 580, 330, 0],
      ['a low window', 574, 440, 0],
      ['a tablet', 696, 810, ROW],
      ['a large window', 1080, 680, ROW],
    ] as const) {
      await it(`are all in sight and large enough for a finger on ${where}, with large letters too`, async () => {
        const takeOff = wearStyles()
        const moves = movesOf().moves
        const seen: unknown[] = []
        for (const letters of [1, 1.25]) {
          const without = await lieIn(width, height, letters, [{ start: BOX, moves }])
          for (const count of [1, 6, 7]) {
            const game = gameOf(BOX, count)
            const papers = [{ start: BOX, inGame: game.inGame, moves, steps: game.steps }]
            const { pixel, ...rest } = await lieIn(width, height, letters, papers)
            const isLarge = pixel >= without.pixel - Math.ceil(lower / BOX.height)
            seen.push({ ...rest, letters, count, isLarge })
          }
        }
        takeOff()
        const good = { outOfSight: 0, small: 0, isLarge: true }
        expect(seen).toStrictEqual(
          [1, 1.25].flatMap((letters) => [1, 6, 7].map((count) => ({ ...good, letters, count }))),
        )
      })
    }
  })
}
