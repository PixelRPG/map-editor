/** What the assistant proposes for a picture, and what it hears of it, on a copy of the harvest. GJS only: the node target stubs `gi`. */
import { describe, expect, it, on } from '@gjsify/unit'
import { type Area, changeBetween, leftToTake, ProposalState } from '@pixelrpg/drawing'

import { KeptGames } from '../services/kept-games.ts'
import { openNameOf } from '../services/game-holds.ts'
import { proposalFolder, Proposals } from '../services/proposals.ts'
import { benchAt, fakeBus, harvestCopy } from './bench.fixture.ts'
import { KeptProposals } from './propose.ts'
import { callTool } from './tool-list.ts'
import { Workbench } from './workbench.ts'

const PATIENT = { timeout: 60_000 }
const LAMP = { spriteSetId: 'garden', spriteId: 188 }
const SIZE = { width: 16, height: 16 }

/** The assistant and the app at one game, each with what it knows by itself. */
async function both(names = fakeBus()()) {
  const folder = harvestCopy()
  const kept = new KeptGames(() => `${folder}-kept`)
  const path = `${folder}/game-project.json`
  const plain = await benchAt(folder, 'none', names)
  const beside = new KeptProposals(() => proposalFolder(kept.claim(path) as string))
  const { game, papers, moments, pieces } = plain
  const bench = new Workbench(game, papers, moments, pieces, plain.kept, beside, 'none')
  const app = new Proposals(path, kept)
  const say = async (input: object) => (await callTool(bench, 'keep_picture', input)).text
  const drawRed = (paper: string, rows: string) =>
    callTool(bench, 'draw', {
      ...{ paper, from: 'garden#188', colours: { R: '#d2504f' } },
      shapes: [{ colour: 'R', fill: `box row ${rows} column 0-15` }],
    })
  await drawRed('red', '0-3')
  return {
    ...{ bench, app, say, drawRed, path },
    picture: () => bench.store.pictures.read(LAMP),
    async change(work: (store: Workbench['store']) => void) {
      await game.change(async () => work(bench.store))
      await game.refresh()
    },
    /** As the page does it. */
    async take(part: Area | null = null) {
      const there = app.for(LAMP, SIZE)
      await game.change(async () => {
        const now = bench.store.pictures.read(LAMP)
        if (there && now) bench.store.pictures.change(LAMP, leftToTake([...there.changes.values()][0], now, part))
      })
      app.answer(there?.name ?? '', { state: part ? ProposalState.Part : ProposalState.Taken })
    },
  }
}

const PROPOSE = { paper: 'red', propose_for: 'garden#188', why: 'A red  roof\n for it' }

export default async () => {
  await on('Gjs', async () => {
    await describe('keep_picture as a proposal', async () => {
      await it(
        'is seen by the app and changes nothing, also while the game is open there',
        async () => {
          const program = fakeBus()
          const { say, app, picture, path } = await both(program())
          program().own(openNameOf(path) as string)
          const before = picture()
          const text = await say(PROPOSE)
          expect(text).toMatch(/^Proposed as p1 for "garden#188", seen .+\. Nothing is changed: /)
          const there = app.for(LAMP, SIZE)
          expect([there?.name, there?.why, there?.answer.state]).toStrictEqual(['p1', 'A red roof for it', 'open'])
          expect(app.for({ ...LAMP, spriteId: 189 }, SIZE)).toBe(null)
          expect(app.for(LAMP, { width: 32, height: 16 })).toBe(null)
          expect(before && changeBetween(before, picture() ?? before).cells.length).toBe(0)
          expect(await say({ proposal: 'p1' })).toContain('neither taken nor turned down yet')
        },
        PATIENT,
      )

      await it(
        'says when it was taken as it is, drawn on since, and taken back',
        async () => {
          const { say, take, change, picture } = await both()
          await say(PROPOSE)
          const before = picture()
          await take()
          expect(await say({ proposal: 'p1' })).toBe('"p1" for "garden#188" ("A red roof for it"): taken as it is.')
          await change(({ pictures }) => pictures.change(LAMP, { cells: [[0, 0, '#3a6fb0']] }))
          const since = await say({ proposal: 'p1' })
          expect(since).toMatch(
            /: taken, and drawn on besides\. 63 of its 64 pixels are there\.\nAs it is now:\ngarden#188, 16x16/,
          )
          expect(since).toContain('#3a6fb0')
          await change(({ pictures }) => {
            const now = pictures.read(LAMP)
            if (before && now) pictures.change(LAMP, changeBetween(now, before))
          })
          expect(await say({ proposal: 'p1' })).toContain('Nothing of it is there any more.')
        },
        PATIENT,
      )

      await it(
        'says which part was taken, what is to be different, and that it was turned down',
        async () => {
          const { say, take, app } = await both()
          await say(PROPOSE)
          const part = { row: 1, column: 2, width: 3, height: 2 }
          await take(part)
          expect(await say({ proposal: 'p1' })).toContain('a part of it was taken. 6 of its 64 pixels are there.')
          app.answer('p1', { state: ProposalState.Open, wish: { words: 'More blue', part } })
          expect(await say({ proposal: 'p1' })).toContain(
            'The person says what should be different: "More blue", and marked row 1-2 column 2-4.\nPropose again',
          )
          app.answer('p1', { state: ProposalState.TurnedDown })
          expect(await say({ proposal: 'p1' })).toContain(': turned down.')
        },
        PATIENT,
      )

      await it(
        'takes the place of the one before, with an answer of its own, and can be withdrawn',
        async () => {
          const { say, app, drawRed } = await both()
          await say(PROPOSE)
          app.answer('p1', { state: ProposalState.TurnedDown })
          await drawRed('redder', '0-7')
          await say({ ...PROPOSE, paper: 'redder' })
          expect(app.for(LAMP, SIZE)?.name).toBe('p2')
          expect(await say({ proposal: 'p1' })).toContain('There is no proposal "p1". There are: p2.')
          app.answer('p2', { state: ProposalState.TurnedDown })
          expect(await say({ proposal: 'p2', withdraw: true })).toContain(
            '"p2" for "garden#188" is not shown any more.',
          )
          expect(app.for(LAMP, SIZE)).toBe(null)
          // The page may still be open with it. The name comes again, and is not answered already.
          app.answer('p2', { state: ProposalState.Taken })
          await say(PROPOSE)
          expect(app.for(LAMP, SIZE)?.answer.state).toBe('open')
        },
        PATIENT,
      )

      await it('says what does not go together', async () => {
        const { say } = await both()
        expect(await say({ ...PROPOSE, why: undefined })).toContain('why is missing')
        expect(await say({ ...PROPOSE, why: 'x'.repeat(91) })).toContain('has 91 letters')
        expect(await say({ ...PROPOSE, name: 'Lamp' })).toContain('name does not go with "propose_for"')
        expect(await say({ proposal: 'p1', paper: 'red' })).toContain('paper does not go with "proposal"')
        expect(await say({ paper: 'red', name: 'Red', withdraw: true })).toContain('withdraw needs "proposal"')
        expect(await say({ ...PROPOSE, propose_for: 'people-child#3' })).toContain('propose_for is "people-child#3"')
        expect(await say({ ...PROPOSE, propose_for: 'people-child' })).toContain('has the view')
      })
    })

    await describe('keep_picture as a proposal for a whole figure', async () => {
      const CHILD = 'people-child'
      const WHY = 'With a red hat'
      const hat = (row: string) => ({ shapes: [{ colour: 'R', fill: `box row ${row} column 5-10` }] })
      const rig = async (views: Record<string, object>) => {
        const one = await both()
        const { bench } = one
        const drawn = await callTool(bench, 'draw', {
          ...{ paper: 'hat', colours: { R: '#d2504f' } },
          views: Object.fromEntries(Object.entries(views).map(([view, steps]) => [view, steps])),
        })
        return {
          ...one,
          drawn: drawn.text,
          propose: () => one.say({ paper: 'hat', propose_for: CHILD, why: WHY }),
          there: () => one.app.forFigure(CHILD, SIZE),
          read: (spriteId: number) => bench.store.pictures.read({ spriteSetId: CHILD, spriteId }),
        }
      }
      const from = (side: string) => `${CHILD}/${side}`

      await it(
        'goes from the sides into the steps, and is taken and taken back in all of them',
        async () => {
          const { propose, there, say, app, change, read } = await rig({
            down: { from: from('down'), ...hat('4') },
            up: { from: from('up'), ...hat('4') },
            left: { from: from('left'), ...hat('4') },
          })
          expect(await propose()).toMatch(
            /^Proposed as p1 for "people-child", \d+ of its pictures\. What is on no view goes along/,
          )
          const changes = there()?.changes ?? new Map()
          // Standing and walking to each side, the right one, too, which nobody drew.
          expect(Array.from({ length: 12 }, (_, id) => id).filter((id) => !changes.has(id))).toStrictEqual([])
          expect([there()?.why, app.for({ spriteSetId: CHILD, spriteId: 3 }, SIZE)]).toStrictEqual([WHY, null])
          const before = [...changes.keys()].map(read)
          await change(({ pictures }) => {
            pictures.changeAll(CHILD, changes)
            pictures.undo({ spriteSetId: CHILD, spriteId: 10 })
            expect([...changes.keys()].map(read)).toStrictEqual(before)
            pictures.changeAll(CHILD, changes)
          })
          app.answer('p1', { state: ProposalState.Taken })
          expect(await say({ proposal: 'p1' })).toBe(`"p1" for "people-child" ("${WHY}"): taken as it is.`)
          await change(({ pictures }) =>
            pictures.change({ spriteSetId: CHILD, spriteId: 3 }, { cells: [[0, 0, '#3a6fb0']] }),
          )
          expect(await say({ proposal: 'p1' })).toContain('Look at "people-child/standing" and "people-child/walk"')
        },
        PATIENT,
      )

      await it(
        'takes a step as it was drawn, one side alone, and says which one a wish is about',
        async () => {
          const { propose, there, say, app } = await rig({
            front: { from: from('down'), ...hat('4') },
            'down-1': { from: `${CHILD}#4`, ...hat('12') },
          })
          await propose()
          const changes = there()?.changes
          expect([0, 6, 9].map((id) => changes?.has(id))).toStrictEqual([false, false, false])
          const rowsOf = (id: number) => [...new Set(changes?.get(id)?.cells.map(([, y]) => y))]
          expect([rowsOf(3), rowsOf(4)]).toStrictEqual([[4], [12]])
          app.answer('p1', { state: ProposalState.Open, wish: { words: 'Less', part: null, spriteId: 4 } })
          expect(await say({ proposal: 'p1' })).toContain(
            '"Less", looking at "down-1".\nPropose again for the same figure',
          )
          // A newer one for the figure, whatever sides it has.
          expect(await propose()).toContain('Proposed as p2')
          expect(await say({ proposal: 'p1' })).toContain('There is no proposal "p1"')
        },
        PATIENT,
      )

      await it(
        'says what a view has to be called, and that a part of a figure is not enough',
        async () => {
          const { propose, say } = await rig({ hat: { from: from('down'), ...hat('4') } })
          expect(await propose()).toContain(
            'has the view "hat". For the figure people-child each view says what it shows: up, up-1',
          )
          const part = await say({ paper: 'hat', propose_for: `${CHILD}/down`, why: WHY })
          expect(part).toContain('a part of a figure. Name all of it, "people-child"')
          const same = await rig({ down: { from: from('down') } })
          expect(await same.propose()).toContain('"people-child" looks like that already.')
        },
        PATIENT,
      )
    })

    await describe('the proposals the app follows', async () => {
      await it(
        'tells of one that comes while the page is open',
        async () => {
          const { say, app } = await both()
          let heard = 0
          const stop = app.follow(() => heard++)
          await say(PROPOSE)
          const { until } = await import('@pixelrpg/engine/until')
          await until(() => heard > 0)
          stop()
          expect(heard > 0).toBe(true)
        },
        PATIENT,
      )
    })
  })
}
