/** How a picture moves by itself, chosen on the drawing page. Needs GTK and a display, so it skips under headless runners. */

import { describe, expect, it } from '@gjsify/unit'
import { type Picture, pictureOf, withChange } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
const [PHONE, DESK]: [number, number][] = [
  [360, 640],
  [1280, 720],
]
/** A golden ball with a dark edge. */
const BALL: Picture = pictureOf({
  rows: [
    ...Array<string>(4).fill('................'),
    '.....kkkkkk.....',
    '....kyyyyyyk....',
    ...Array<string>(4).fill('...kyyyyyyyyk...'),
    '....kyyyyyyk....',
    '.....kkkkkk.....',
    ...Array<string>(4).fill('................'),
  ],
  colours: { k: '#3a2618', y: '#f2c230' },
})
const RED = '#d2504f'
/** As it was, or as it might be: with a red corner. */
const OTHER: Picture = withChange(BALL, { cells: [[0, 0, RED]] })
const OWN = ['#111111', '#222222'].map((colour) => ({
  picture: withChange(BALL, { cells: [[0, 0, colour]] }),
  ms: 100,
}))

export default async () => {
  await describe('how a picture moves, on the page', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    if (!rig?.hasDisplay()) {
      await it.skip('needs GJS + a display: how a picture moves, on the page')
      return
    }
    const { earlierOf, lieIn, movesOf, openPage, proposalOf, wearLetters, wearStyles } = await import(
      './picture-page.probe.ts'
    )
    const openWith = (own: typeof OWN | [] = [], size = PHONE, isMoving = true) => {
      const { moves, chosen } = movesOf(own)
      return { ...openPage(16, [{ start: BALL, moves }], size, null, isMoving), chosen, moves }
    }

    for (const [where, size] of [
      ['a phone', PHONE],
      ['a large window', DESK],
    ] as const) {
      await it(`is a tap on the picture that does it, and plays in the game at once, on ${where}`, async () => {
        const page = openWith([], size)
        await page.isReady()
        const says = (words: string) => ({ isThere: true, says: size === DESK ? words : null })
        expect([page.movesButton(), page.walk().name]).toStrictEqual([says('Stands still'), null])
        const choice = await page.openMoves()
        expect([choice.isSheet, choice.marked(), choice.isSpeedOpen()]).toStrictEqual([
          size === PHONE,
          ['Stands still'],
          false,
        ])
        expect([choice.cards[0], choice.cards.slice(-2)]).toStrictEqual(['Stands still', ['Glitters', 'Floats']])
        // It slides in from below.
        await until(() => choice.outOfSight() === 0)
        await until(() => choice.shows('Floats') !== BALL)
        expect(choice.shows('Stands still')).toBe(BALL)
        choice.tap('Floats')
        choice.goAt('slow')
        expect([page.chosen(), choice.marked(), choice.isSpeedOpen()]).toStrictEqual([
          ['bobs usual', 'bobs slow'],
          ['Floats'],
          true,
        ])
        expect([page.movesButton(), page.walk().name]).toStrictEqual([says('Floats'), 'Pause the movement'])
        page.close()
      })
    }

    await it('follows a friend who chooses while it is open, and says nothing back', async () => {
      const page = openWith()
      await page.isReady()
      const choice = await page.openMoves()
      page.moves.choose({ way: 'bobs', speed: 'fast' })
      page.friendDid()
      expect([choice.marked(), choice.isSpeedOpen(), page.chosen()]).toStrictEqual([['Floats'], true, ['bobs fast']])
      choice.tap('Stands still')
      expect(page.chosen()).toStrictEqual(['bobs fast', 'still fast'])
      page.close()
    })

    await it('leads back to the steps somebody drew, which have times of their own', async () => {
      const page = openWith(OWN)
      await page.isReady()
      const choice = await page.openMoves()
      expect([choice.cards.at(-1), choice.marked(), choice.isSpeedOpen()]).toStrictEqual([
        'Own steps',
        ['Own steps'],
        false,
      ])
      await until(() => choice.shows('Own steps') === OWN[1].picture)
      choice.tap('Floats')
      choice.tap('Own steps')
      expect(page.chosen()).toStrictEqual(['bobs usual', 'own usual'])
      page.close()
    })

    await it('goes to the whole ground with one switch for only this tile, and the cards show a small pond', async () => {
      const water = pictureOf({ rows: Array<string>(16).fill('w'.repeat(16)), colours: { w: '#3a78c8' } })
      const { moves, chosen, scopes } = movesOf(OWN, Array<Picture>(9).fill(water))
      const page = openPage(16, [{ start: water, moves }], PHONE, null)
      await page.isReady()
      const choice = await page.openMoves()
      // Steps somebody drew are for the one tile.
      expect(choice.ground()).toStrictEqual(['The whole ground', 'Pond', true, false])
      choice.tap('Flows')
      const widthOf = (card: string) => choice.shows(card)?.width
      expect([choice.ground(), widthOf('Flows'), widthOf('Stands still'), widthOf('Own steps')]).toStrictEqual([
        ['The whole ground', 'Pond', true, true],
        48,
        48,
        16,
      ])
      // The pond stands there at once, and moves as soon as its steps are worked out.
      const still = choice.shows('Stands still')
      await until(() => choice.shows('Flows') !== still)
      expect(choice.shows('Flows') !== still).toBe(true)
      choice.tapGround()
      expect([choice.ground(), widthOf('Flows'), scopes, chosen()]).toStrictEqual([
        ['The whole ground', 'Only this tile', false, true],
        16,
        [false],
        ['flows usual'],
      ])
      page.close()
    })

    await it('shows on the small pond what would change, too, for whoever wants less motion', async () => {
      const page = openPage(
        16,
        [{ start: BALL, moves: movesOf([], Array<Picture>(9).fill(BALL)).moves }],
        PHONE,
        null,
        false,
      )
      await page.isReady()
      const choice = await page.openMoves()
      const still = choice.shows('Stands still')
      const areOther = () => ['Floats', 'Glitters'].map((card) => choice.shows(card) !== still)
      await until(() => areOther().every(Boolean))
      expect([areOther(), choice.shows('Floats')?.width]).toStrictEqual([[true, true], 48])
      page.close()
    })

    await it('says how many tiles of the ground stand still, once it moves', async () => {
      const { moves } = movesOf([], Array<Picture>(9).fill(BALL), 3)
      const page = openPage(16, [{ start: BALL, moves }], PHONE, null)
      await page.isReady()
      const choice = await page.openMoves()
      const said = [choice.ground()?.[1]]
      choice.tap('Floats')
      said.push(choice.ground()?.[1])
      choice.tapGround()
      expect([...said, choice.ground()?.[1]]).toStrictEqual(['Pond', 'Pond, 3 tiles stand still', 'Only this tile'])
      page.close()
    })

    await it('has a card for lava only on a ground somebody drew', async () => {
      const lava = pictureOf({ rows: Array<string>(16).fill('r'.repeat(16)), colours: { r: '#d9592b' } })
      const hasCard = async (isOwn: boolean) => {
        const { moves } = movesOf([], Array<Picture>(9).fill(lava), 0, isOwn)
        const page = openPage(16, [{ start: lava, moves }], PHONE, null)
        await page.isReady()
        const choice = await page.openMoves()
        const has = choice.cards.includes('Flows')
        if (has) {
          choice.tap('Flows')
          const still = choice.shows('Stands still')
          await until(() => choice.shows('Flows') !== still)
          expect(choice.shows('Flows') !== still).toBe(true)
        }
        page.close()
        return has
      }
      expect([await hasCard(false), await hasCard(true)]).toStrictEqual([false, true])
    })

    await it('says nothing of a ground where there is none', async () => {
      const page = openWith()
      await page.isReady()
      expect((await page.openMoves()).ground()).toBeNull()
      page.close()
    })

    const before = () => earlierOf([{ id: '1', name: 'Yesterday', pictures: [OTHER] }]).source
    const proposed = () => proposalOf({ cells: [[0, 0, RED]] }).source

    await it("is chosen for one's own picture, which comes back on the paper in place of what is only shown", async () => {
      for (const [proposal, earlier] of [
        [undefined, before()],
        [proposed(), undefined],
      ] as const) {
        const { moves, chosen } = movesOf()
        const page = openPage(16, [{ start: BALL, moves }], PHONE, null, true, proposal, earlier)
        await page.isReady()
        if (earlier) {
          page.clock()?.set_active(true)
          page.lay(0)
        } else page.compare(true)
        expect(page.onPaper(0, 0)).toBe(RED)
        const choice = await page.openMoves()
        expect([page.onPaper(0, 0), choice.shows('Stands still') === BALL]).toStrictEqual([null, true])
        choice.tap('Floats')
        expect([chosen(), page.onPaper(0, 0), page.drawn()]).toStrictEqual([['bobs usual'], null, 0])
        if (earlier) expect(page.earlier()).toStrictEqual(['Yesterday'])
        page.close()
      }
    })

    await it('lets an earlier version move in a ready-made way, and stand where only the steps of today are drawn', async () => {
      for (const own of [[], OWN]) {
        const { moves } = movesOf(own)
        if (own.length === 0) moves.choose({ way: 'bobs', speed: 'usual' })
        const page = openPage(16, [{ start: BALL, moves }], PHONE, null, true, undefined, before())
        await page.isReady()
        await until(() => page.walk().red !== null)
        page.clock()?.set_active(true)
        page.lay(0)
        // The red of the corner, in some step of it or in none.
        if (own.length === 0) await until(() => page.walk().red === 0xd2)
        else await until(() => page.walk().red === null)
        page.close()
      }
    })

    await it('stands on every card for whoever wants less motion, each as it would begin', async () => {
      const page = openWith(OWN, PHONE, false)
      await page.isReady()
      const choice = await page.openMoves()
      expect([choice.shows('Own steps') === OWN[0].picture, choice.shows('Floats') === BALL]).toStrictEqual([
        true,
        false,
      ])
      expect(page.walk().name).toBe('Play the movement')
      page.close()
    })

    for (const [where, size] of [
      ['a small phone', PHONE],
      ['a large window', DESK],
    ] as const) {
      await it(`says every word to its end on ${where}, with letters twice as large too`, async () => {
        const takeOff = wearStyles()
        const said: unknown[] = []
        for (const letters of [1, 1.25, 1.5, 2, 2.5]) {
          const giveBack = wearLetters(letters)
          const page = openPage(
            16,
            [{ start: BALL, moves: movesOf(OWN, Array<Picture>(9).fill(BALL), 12).moves }],
            size,
            null,
          )
          await page.isReady()
          const choice = await page.openMoves()
          said.push([letters, choice.cutOff(), letters === 1 ? choice.perLine() : 'enough'])
          page.close()
          giveBack()
        }
        takeOff()
        expect(said).toStrictEqual([
          [1, [], 3],
          [1.25, [], 'enough'],
          [1.5, [], 'enough'],
          [2, [], 'enough'],
          // German words are as long in letters twice as large.
          [2.5, [], 'enough'],
        ])
      })
    }

    await it('says every word to its end when the letters grow and shrink while it is open', async () => {
      const takeOff = wearStyles()
      const page = openWith(OWN)
      await page.isReady()
      const choice = await page.openMoves()
      const speedsOnce = choice.areSpeedsBeside()
      const giveBack = wearLetters(2.5)
      await until(() => !choice.areSpeedsBeside() && choice.cutOff().length === 0)
      const large = [choice.cutOff(), choice.areSpeedsBeside()]
      giveBack()
      await until(() => choice.areSpeedsBeside())
      expect([speedsOnce, large, choice.areSpeedsBeside()]).toStrictEqual([true, [[], false], true])
      page.close()
      takeOff()
    })

    await it('is not offered for a picture that is not in the game yet', async () => {
      const page = openPage(16, [{ start: BALL }])
      await page.isReady()
      expect(page.movesButton().isThere).toBe(false)
      page.close()
    })

    for (const [where, width, height] of [
      ['a phone', 360, 610],
      ['a phone on its side', 580, 330],
      ['a low window', 574, 440],
      ['a tablet', 696, 810],
      ['a large window', 1080, 680],
    ] as const) {
      await it(`takes nothing from the picture on ${where}, with the clock beside it and large letters too`, async () => {
        const takeOff = wearStyles()
        try {
          for (const letters of [1, 1.25]) {
            const [without, seen] = [
              await lieIn(width, height, letters, [{ start: BALL }]),
              await lieIn(
                width,
                height,
                letters,
                [{ start: BALL, moves: movesOf().moves }],
                undefined,
                before(),
                false,
              ),
            ]
            expect(seen).toStrictEqual(without)
          }
        } finally {
          takeOff()
        }
      })
    }
  })
}
