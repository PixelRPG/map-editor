/** How a picture used to be, beside the one that somebody draws on. Needs GTK and a display, so it skips under headless runners. */

import { describe, expect, it } from '@gjsify/unit'
import { emptyPicture, type Picture, withChange } from '@pixelrpg/drawing'

import type { EarlierVersion } from './earlier-beside.ts'
import type { PaperStart } from './picture-page.ts'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
const [RED, BLUE] = ['#d2504f', '#3a6fb0']
const EMPTY = emptyPicture({ width: 5, height: 5 })
const withRow = (picture: Picture, row: number, colour: string) =>
  withChange(picture, { cells: [0, 1, 2, 3, 4].map((x) => [x, row, colour]) })
/** The picture now: one red row. It had a blue one, two blue ones, and was the same once. */
const NOW = withRow(EMPTY, 0, RED)
const [ONE, TWO] = [withRow(EMPTY, 0, BLUE), withRow(withRow(EMPTY, 0, BLUE), 4, BLUE)]

export default async () => {
  await describe('how a picture used to be, beside it', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    if (!rig?.hasDisplay()) {
      await it.skip('needs GJS + a display: how a picture used to be, beside it')
      return
    }
    const { earlierOf, lieIn, openPage, proposalOf } = await import('./picture-page.probe.ts')

    /** Pictures in a game, all changed by one step, and how they used to be. */
    const gameOf = (now: Picture[], versions: readonly EarlierVersion[], names: readonly string[] = ['Picture']) => {
      let before: Picture[] | null = null
      const papers = now.map(
        (start, at): PaperStart => ({
          name: names[at],
          start,
          inGame: {
            read: () => now[at],
            change(change) {
              before = [...now]
              now[at] = withChange(now[at], change)
              return true
            },
            undo() {
              if (before) now.splice(0, now.length, ...before)
              before = null
              return true
            },
            redo: () => false,
            get canUndo() {
              return before !== null
            },
            canRedo: false,
          },
        }),
      )
      const earlier = earlierOf(versions, (id) => {
        const version = versions.find((one) => one.id === id)
        if (!version) return null
        before = [...now]
        now.splice(0, now.length, ...version.pictures)
        return { id: 'now', name: 'Just now', pictures: before }
      })
      return { now, papers, earlier }
    }
    const VERSIONS: readonly EarlierVersion[] = [
      { id: '3', name: 'Yesterday', pictures: [ONE] },
      { id: '2', name: 'Monday', pictures: [NOW] },
      { id: '1', name: 'At first', pictures: [TWO] },
    ]
    const openOne = (size: [number, number] = [360, 640]) => {
      const { papers, earlier } = gameOf([NOW], VERSIONS)
      return { page: openPage(5, papers, size, null, true, undefined, earlier.source), earlier }
    }

    await it('has a button only where there is something, and reads nothing before it is pressed', async () => {
      const { papers, earlier } = gameOf([NOW], VERSIONS)
      earlier.hide()
      const page = openPage(5, papers, [360, 640], null, true, undefined, earlier.source)
      expect([page.clock(), page.earlier()]).toStrictEqual([null, null])
      // The first stroke of the day leaves something behind.
      earlier.come()
      page.keys('space')
      expect([page.clock() !== null, earlier.reads()]).toStrictEqual([true, 0])
      page.close()
      const without = openPage(5)
      expect(without.clock()).toBe(null)
      without.close()
    })

    await it('leaves out what looks as it does now, and lies in the place of the tools on a phone', async () => {
      const { page } = openOne()
      expect(page.hasTools()).toBe(true)
      page.clock()?.set_active(true)
      expect([page.earlier(), page.hasTools()]).toStrictEqual([['Yesterday', 'At first'], false])
      expect(page.takeEarlier()).toStrictEqual(['Take', false])
      page.clock()?.set_active(false)
      expect([page.earlier(), page.hasTools()]).toStrictEqual([null, true])
      page.close()
    })

    await it('lays one on the paper, where nothing has changed yet, and the first touch puts it away', async () => {
      const { page } = openOne()
      page.clock()?.set_active(true)
      page.lay(1)
      expect([page.earlier(), page.onPaper(4, 2), page.drawn()]).toStrictEqual([['Yesterday', '[At first]'], BLUE, 0])
      page.finger.down(2, 2)
      page.finger.up()
      expect([page.earlier(), page.onPaper(4, 2), page.drawn()]).toStrictEqual([['Yesterday', 'At first'], null, 0])
      // The next one draws, with the tools beside it again.
      page.finger.down(2, 2)
      page.finger.up()
      expect([page.earlier(), page.hasTools(), page.drawn()]).toStrictEqual([null, true, 1])
      page.close()
    })

    await it('is taken in one step, and what one left stays in the row', async () => {
      const { page } = openOne()
      page.clock()?.set_active(true)
      page.lay(1)
      page.pressTakeEarlier()
      expect([page.onPaper(0, 0), page.onPaper(4, 0), page.drawn()]).toStrictEqual([BLUE, BLUE, 1])
      expect(page.earlier()).toStrictEqual(['Just now', 'Yesterday', 'Monday'])
      page.keys('Ctrl+z')
      expect([page.onPaper(0, 0), page.onPaper(4, 0)]).toStrictEqual([RED, null])
      expect(page.earlier()).toStrictEqual(['Yesterday', 'At first'])
      page.close()
    })

    await it('comes back in the marked part alone', async () => {
      const { page } = openOne()
      page.keys('v')
      page.finger.down(4, 0)
      page.finger.slideTo(4, 1)
      page.finger.up()
      page.clock()?.set_active(true)
      // Yesterday there was nothing in that corner either.
      page.lay(0)
      expect([page.takeEarlier(), page.onPaper(0, 0)]).toStrictEqual([['Take this part', false], RED])
      page.lay(1)
      expect([page.takeEarlier(), page.onPaper(4, 1), page.onPaper(4, 2)]).toStrictEqual([
        ['Take this part', true],
        BLUE,
        null,
      ])
      page.pressTakeEarlier()
      expect(page.seen()).toStrictEqual(['aaaaa', '.....', '.....', '.....', 'bb...'])
      page.close()
    })

    await it('works by keys alone', async () => {
      const { page } = openOne()
      page.clock()?.set_active(true)
      expect(page.keyInRow('Right')).toBe(true)
      expect(page.earlier()).toStrictEqual(['[Yesterday]', 'At first'])
      page.keyInRow('Right')
      page.keyInRow('Right')
      expect(page.earlier()).toStrictEqual(['Yesterday', '[At first]'])
      // The focus stays there, for the next one.
      expect(page.keyInRow('Return')).toBe(true)
      expect([page.onPaper(4, 0), page.earlier()?.[0]]).toStrictEqual([BLUE, 'Just now'])
      expect([page.takesKey('Escape'), page.earlier(), page.takesKey('Escape')]).toStrictEqual([true, null, false])
      page.close()
    })

    await it('brings a figure back on all sides, and goes to the one that was different', async () => {
      const version = { id: '1', name: 'Monday', pictures: [NOW, ONE, TWO] }
      const { now, papers, earlier } = gameOf([NOW, NOW, NOW], [version], ['Front', 'Side', 'Back'])
      const page = openPage(5, papers, [360, 640], null, true, undefined, earlier.source)
      page.clock()?.set_active(true)
      page.lay(0)
      expect([page.at(), page.earlier(), page.onPaper(0, 0)]).toStrictEqual([1, ['[Monday]'], BLUE])
      page.pressTakeEarlier()
      expect(now).toStrictEqual([NOW, ONE, TWO])
      page.keys('Ctrl+z')
      expect(now).toStrictEqual([NOW, NOW, NOW])
      page.close()
    })

    await it('says so when it never looked different, and takes the place of a proposal', async () => {
      const proposal = proposalOf({ cells: [[0, 2, RED]] })
      const { papers, earlier } = gameOf([NOW], [{ id: '1', name: 'Monday', pictures: [NOW] }])
      const page = openPage(5, papers, [360, 640], null, true, proposal.source, earlier.source)
      page.clock()?.set_active(true)
      expect([page.earlier(), page.proposal()]).toStrictEqual([[], {}])
      page.clock()?.set_active(false)
      expect(Object.keys(page.proposal())).toContain('Take')
      page.close()
    })

    const SIXTEEN = ['Today, 2:05 PM', 'Yesterday', 'Wednesday', 'Monday', 'December 12', 'At first'].map(
      (name, at) => {
        const empty = emptyPicture({ width: 16, height: 16 })
        return { id: `${at}`, name, pictures: [withChange(empty, { cells: [[at, 0, RED]] })] }
      },
    )
    for (const [name, width, height, least, isAllSeen] of [
      ['a phone', 360, 610, 15, true],
      ['a phone on its side', 580, 330, 15, false],
      ['a tablet held upright', 696, 810, 24, true],
      ['a window just wide enough', 870, 560, 20, false],
      ['a large window', 1080, 680, 30, false],
    ] as const) {
      await it(`leaves room for the picture on ${name}, with large letters too`, async () => {
        for (const letters of [1, 1.25]) {
          const source = earlierOf(SIXTEEN).source
          const { outOfSight, pixel, small } = await lieIn(width, height, letters, [{}], undefined, source)
          expect([pixel >= least || pixel, small]).toStrictEqual([true, 0])
          // The row goes on to the side: the last ones are there when one pushes it.
          if (isAllSeen) expect(outOfSight <= 3 || outOfSight).toBe(true)
        }
      })
    }
  })
}
