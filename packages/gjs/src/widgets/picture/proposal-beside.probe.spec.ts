/** What the assistant proposes, beside the picture one draws on. Needs GTK and a display, so it skips under headless runners. */

import { describe, expect, it } from '@gjsify/unit'
import { emptyPicture, type PixelChange, ProposalState, withChange } from '@pixelrpg/drawing'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
const RED = '#d2504f'
/** The upper row of a picture of five. */
const ROOF: PixelChange = { cells: [0, 1, 2, 3, 4].map((x) => [x, 0, RED]) }
const [EMPTY, FULL] = ['.....', 'aaaaa']
const CARD = { Take: true, 'Different…': true, 'No, thanks': true }

export default async () => {
  await describe('a proposal beside the picture', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    if (!rig?.hasDisplay()) {
      await it.skip('needs GJS + a display: a proposal beside the picture')
      return
    }
    const { figureOf, heightNeeded, lieIn, openPage, proposalOf, SIDES } = await import('./picture-page.probe.ts')
    const openWith = (proposal: ReturnType<typeof proposalOf>) =>
      openPage(5, [{}], [360, 640], null, true, proposal.source)

    await it('is taken as one step, and is there again after an undo', async () => {
      const proposal = proposalOf(ROOF)
      const page = openWith(proposal)
      expect(page.proposal()).toStrictEqual(CARD)
      page.pressProposal('Take')
      expect([page.seen()[0], page.drawn(), page.proposal()]).toStrictEqual([FULL, 1, {}])
      page.keys('Ctrl+z')
      expect([page.seen()[0], page.proposal()]).toStrictEqual([EMPTY, CARD])
      page.keys('Ctrl+Shift+z')
      expect([page.seen()[0], page.proposal()]).toStrictEqual([FULL, {}])
      expect(proposal.states()).toStrictEqual(['taken', 'open', 'taken'])
      page.close()
    })

    await it('is one step on all sides of clothes nobody drew yet, whichever one sees', async () => {
      const proposal = proposalOf([ROOF, ROOF, { cells: [] }])
      const page = openPage(5, SIDES, [360, 640], null, true, proposal.source)
      const drawn = () => page.changed().filter((one) => one !== null).length
      expect(page.hint()).toBe(null)
      page.pressProposal('Take')
      expect(drawn()).toBe(2)
      page.press('side', 1)
      page.keys('Ctrl+z')
      expect([drawn(), page.proposal()]).toStrictEqual([0, CARD])
      expect(proposal.states()).toStrictEqual(['taken', 'open'])
      page.close()
    })

    await it('leaves alone what one drew oneself, and is drawn on like any picture', async () => {
      const page = openWith(proposalOf(ROOF))
      page.keys('5', 'Left', 'space')
      page.pressProposal('Take')
      page.keys('Down', 'space')
      const [first, , third, fourth] = page.seen()
      expect([new Set(first).size, third, fourth]).toStrictEqual([1, '..b..', '..b..'])
      page.close()
    })

    await it('is taken in the marked part alone, and the rest can still be', async () => {
      const proposal = proposalOf(ROOF)
      const page = openWith(proposal)
      page.keys('v')
      page.finger.down(3, 0)
      page.finger.slideTo(4, 1)
      page.finger.up()
      // It proposes nothing for there.
      expect(page.proposal()).toStrictEqual({ 'Take this part': false, 'Different…': true, 'No, thanks': true })
      page.finger.down(0, 3)
      page.finger.slideTo(1, 4)
      page.finger.up()
      page.pressProposal('Take this part')
      expect([page.seen()[0], page.frame(), page.proposal()]).toStrictEqual(['...aa', null, CARD])
      page.pressProposal('Take')
      expect([page.seen()[0], proposal.states()]).toStrictEqual([FULL, ['part', 'taken']])
      page.close()
    })

    await it('lies on the paper while one compares, and the first touch puts it away', async () => {
      const page = openWith(proposalOf(ROOF))
      page.compare(true)
      expect([page.onPaper(0, 2), page.seen()[0]]).toStrictEqual([RED, EMPTY])
      page.finger.down(3, 1)
      page.finger.slideTo(3, 3)
      page.finger.up()
      expect([page.onPaper(0, 2), page.seen().join(''), page.drawn()]).toStrictEqual([null, '.'.repeat(25), 0])
      page.finger.down(3, 1)
      page.finger.up()
      expect(page.seen()[3]).toBe('.a...')
      page.close()
    })

    await it('goes with a no and comes again', async () => {
      const proposal = proposalOf(ROOF)
      const page = openWith(proposal)
      page.compare(true)
      page.pressProposal('No, thanks')
      expect([page.proposal(), page.onPaper(0, 2)]).toStrictEqual([{ 'Show again': true }, null])
      page.pressProposal('Show again')
      expect([page.proposal(), proposal.states()]).toStrictEqual([CARD, ['turned-down', 'open']])
      page.close()
    })

    await it('hears what should be different, with the marked part', async () => {
      const proposal = proposalOf(ROOF)
      const page = openWith(proposal)
      page.keys('v')
      page.finger.down(0, 1)
      page.finger.slideTo(2, 3)
      page.finger.up()
      page.pressProposal('Different…')
      expect(await page.write('  In blue ')).toContain('with the part you marked')
      const part = { row: 0, column: 1, width: 3, height: 3 }
      expect(proposal.wish()).toStrictEqual({ words: 'In blue', part, at: 0 })
      // One can still take it, and what was said is not lost by that.
      page.keys('Escape')
      page.pressProposal('Take')
      expect([proposal.states(), proposal.wish()?.words]).toStrictEqual([['open', 'taken'], 'In blue'])
      page.close()
    })

    await it('makes room for a newer one, and goes when it is withdrawn', async () => {
      const proposal = proposalOf(ROOF)
      const page = openWith(proposal)
      page.compare(true)
      const change: PixelChange = { cells: [[0, 4, RED]] }
      proposal.again({ id: '2', why: 'A stone', changes: [change], answer: { state: ProposalState.Open } })
      expect([page.onPaper(0, 2), page.proposal()]).toStrictEqual([null, CARD])
      page.pressProposal('Take')
      expect(page.seen()).toStrictEqual([EMPTY, EMPTY, EMPTY, EMPTY, 'a....'])
      proposal.again({ id: '3', why: 'A stone', changes: [ROOF], answer: { state: ProposalState.Open } })
      expect(page.proposal()).toStrictEqual(CARD)
      proposal.again(null)
      expect(page.proposal()).toStrictEqual({})
      page.close()
    })

    await it('is over when it was answered the last time', async () => {
      const proposal = proposalOf(ROOF)
      proposal.again({ id: '1', why: 'A roof', changes: [ROOF], answer: { state: ProposalState.Part } })
      const page = openWith(proposal)
      expect(page.proposal()).toStrictEqual({})
      page.close()
    })

    // In the app a phone of 640 leaves about 570 for it, and letters are not as high everywhere.
    await it('has room to spare on a phone with very large letters, also below what one said', async () => {
      const why = 'A roof with red tiles and a small round window above the door, as in the village'
      const said = { words: 'The roof in blue, and please a door that is green', part: null, at: 0 }
      for (const wish of [undefined, said]) {
        const proposal = proposalOf(ROOF, why)
        proposal.again({ id: '1', why, changes: [ROOF], answer: { state: ProposalState.Open, wish } })
        const lowest = await heightNeeded(360, 640, 1.5, [{}], proposal.source)
        expect(lowest > 300 && lowest <= 540 ? 'room' : lowest).toBe('room')
        // A figure has the row with its sides, too, and one line more on the card.
        proposal.again({ id: '2', why, changes: Array(9).fill(ROOF), answer: { state: ProposalState.Open, wish } })
        const ofFigure = await heightNeeded(360, 640, 1.5, figureOf('Front', 'Side', 'Back'), proposal.source)
        expect(ofFigure > 300 && ofFigure <= 540 ? 'room' : ofFigure).toBe('room')
      }
    })

    /** Three sides of a figure of 5x5 that are kept somewhere, and a proposal for the first and the last. */
    const figure = (changes: readonly PixelChange[]) => {
      const now = changes.map(() => emptyPicture({ width: 5, height: 5 }))
      const before = [...now]
      const names = ['Front', 'Front', 'Back']
      const papers = names.map((name, at) => ({
        name,
        step: ['Stand', 'Step 1', 'Stand'][at],
        start: now[at],
        inGame: {
          read: () => now[at],
          change(change: PixelChange) {
            now[at] = withChange(now[at], change)
            return true
          },
          // One step goes over all of them.
          undo() {
            now.splice(0, now.length, ...before)
            return true
          },
          redo: () => false,
          canUndo: true,
          canRedo: false,
        },
      }))
      const takeAll = () => {
        for (const [at, change] of changes.entries()) now[at] = withChange(now[at], change)
        return true
      }
      const proposal = proposalOf(changes, 'A hat', takeAll)
      return { proposal, page: openPage(5, papers, [360, 640], null, true, proposal.source) }
    }
    const NOTHING: PixelChange = { cells: [] }

    await it('is for a whole figure: says so, is taken on all sides, and one undo takes all of it back', async () => {
      const { page, proposal } = figure([ROOF, ROOF, ROOF])
      expect([page.scope(), page.proposal()]).toStrictEqual(['Changes all sides and steps.', CARD])
      page.pressProposal('Take')
      expect([page.seen()[0], page.proposal()]).toStrictEqual([FULL, {}])
      page.keys('Page_Down', 'Page_Down')
      expect([page.seen()[0], page.proposal()]).toStrictEqual([FULL, {}])
      page.keys('Ctrl+z')
      expect([page.seen()[0], page.proposal(), proposal.states()]).toStrictEqual([EMPTY, CARD, ['taken', 'open']])
      // Once more, and back once more: it is asked again each time.
      page.pressProposal('Take')
      page.keys('Ctrl+z')
      expect(proposal.states()).toStrictEqual(['taken', 'open', 'taken', 'open'])
      page.close()
    })

    await it('opens a figure on the side it is for, and is seen on no other', async () => {
      const { page } = figure([NOTHING, NOTHING, ROOF])
      expect([page.scope(), page.proposal()]).toStrictEqual(['Changes Back and the steps.', CARD])
      page.keys('Page_Up')
      expect(page.proposal()).toStrictEqual({})
      page.keys('Page_Down')
      expect(page.proposal()).toStrictEqual(CARD)
      page.close()
    })

    // So large is a pixel of a picture of 16 with a proposal beside it. On a phone on its side the column goes on below.
    for (const [name, width, height, least, isAllSeen] of [
      ['a phone', 360, 610, 13, true],
      ['a phone on its side', 580, 330, 15, false],
      ['a tablet held upright', 696, 810, 24, true],
      ['a window just wide enough', 870, 560, 20, false],
      ['a large window', 1080, 680, 30, true],
    ] as const) {
      await it(`leaves room for the picture on ${name}, with large letters too`, async () => {
        const why = 'A roof with red tiles and a small round window above the door, as in the village'
        for (const letters of [1, 1.25]) {
          const { outOfSight, pixel, small } = await lieIn(width, height, letters, [{}], proposalOf(ROOF, why).source)
          expect([pixel >= least || pixel, small]).toStrictEqual([true, 0])
          if (isAllSeen) expect(outOfSight).toBe(0)
        }
      })
    }
  })
}
