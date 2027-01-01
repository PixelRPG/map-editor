import { describe, expect, it, on } from '@gjsify/unit'
import { ProposalState } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'

import { harvestCopy } from '../assistant/bench.fixture.ts'
import { writeJsonFile } from './file-io.ts'
import { KeptGames } from './kept-games.ts'
import { ProposalLine, type ProposalLineHost } from './proposal-line.ts'
import { proposalFolder, Proposals } from './proposals.ts'

/** A folder is heard of after a second or so. */
const PATIENT = { timeout: 60_000 }
const RED = '#d2504f'
const CLEAR = { width: 16, height: 16, data: new Uint8ClampedArray(16 * 16 * 4) }

/** A game that is opened, a folder somebody writes proposals into, and toasts that only write down what they are given. */
async function setUp() {
  const { packedChange } = await import('@pixelrpg/drawing')
  const path = `${harvestCopy()}/game-project.json`
  const kept = new KeptGames(() => `${path}-kept`)
  // Asked each time, as the assistant does it.
  const folder = () => proposalFolder(kept.claim(path) as string)
  const said: { words: string; press: () => void }[] = []
  const opened: unknown[] = []
  let [isBusy, looks, open] = [false, 0, () => {}]
  const change = packedChange({ cells: [[0, 0, RED]] })
  const start = () =>
    new ProposalLine(
      {
        store: {
          resource: {
            path,
            spriteSets: new Map([['garden', { data: { sprites: [{ id: 188, name: 'Sign' }] } }]]),
          },
          data: {
            entityLibrary: [{ id: 'hero', name: 'Child', components: [{ type: 'visual', spriteSetId: 'people' }] }],
          },
          pictures: { read: () => CLEAR },
          on: (event: string, listener: () => void) => {
            if (event === 'project-changed') open = listener
            return () => {}
          },
        } as unknown as ProposalLineHost['store'],
        toasts: {
          about: (_matter: number, show: () => unknown) => show(),
          offer: (words: string, _label: string, press: () => void) => void said.push({ words, press }),
        } as unknown as ProposalLineHost['toasts'],
        isBusy() {
          looks++
          return isBusy
        },
        open: ({ place, isForFigure }) => void opened.push([place.spriteSetId, isForFigure]),
        openList: () => void opened.push('list'),
      },
      () => new Proposals(path, kept),
    )
  let line = start()
  return {
    said,
    opened,
    /** The person has seen the one from then. */
    tell: (at: number) => new Proposals(path, kept).tell(at),
    /** What the app does now and then with a game nothing is kept of. */
    tidy: () => kept.tidy(),
    words: () => said.map(({ words }) => words),
    propose(name: string, at: number, figure = false) {
      const place = figure ? { spriteSetId: 'people', spriteId: 0 } : { spriteSetId: 'garden', spriteId: 180 + at }
      const size = { width: 16, height: 16 }
      const more = figure ? { more: [] } : {}
      writeJsonFile(`${folder()}/${name}.json`, {
        called: 'x',
        why: 'x',
        place,
        change,
        whole: change,
        at,
        ...size,
        ...more,
      })
    },
    answer: (name: string, state: ProposalState) => writeJsonFile(`${folder()}/${name}.answer.json`, { state }),
    setBusy: (is: boolean) => {
      isBusy = is
    },
    action: () => line.action,
    freed: () => line.freed(),
    /** Until it looked once more, whatever it said. */
    async look(begin: () => void) {
      const before = looks
      begin()
      await until(() => looks > before)
    },
    open: () => open(),
    /** The app is closed and opened again. */
    again() {
      line.close()
      line = start()
    },
    close: () => line.close(),
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('the line that says there is a proposal', async () => {
      await it(
        'comes once for each, with the way to it, and not again after the app was closed',
        async () => {
          const game = await setUp()
          await game.look(game.open)
          expect(game.said.length).toBe(0)
          game.tidy()
          await game.look(() => game.propose('p1', 8))
          expect(game.words()).toStrictEqual(['The assistant has a proposal for “Sign”.'])
          game.said[0].press()
          game.again()
          await game.look(game.open)
          expect([game.said.length, game.opened]).toStrictEqual([1, [['garden', false]]])
          // One more: now two wait, and it leads to the list of them.
          await game.look(() => game.propose('p2', 9, true))
          expect(game.words()[1]).toBe('2 proposals of the assistant')
          game.said[1].press()
          expect(game.opened[1]).toBe('list')
          game.close()
        },
        PATIENT,
      )

      await it(
        'waits while a game runs or a dialog is open',
        async () => {
          const game = await setUp()
          game.propose('p1', 9, true)
          game.setBusy(true)
          await game.look(game.open)
          await game.look(game.freed)
          expect(game.said.length).toBe(0)
          game.setBusy(false)
          await game.look(game.freed)
          expect(game.words()).toStrictEqual(['The assistant has a proposal for “Child”.'])
          game.close()
        },
        PATIENT,
      )

      await it(
        'leaves the way to the list in the menu as long as one waits, also while it says nothing',
        async () => {
          const game = await setUp()
          game.propose('p1', 8)
          game.setBusy(true)
          expect(game.action().enabled).toBe(false)
          await game.look(game.open)
          expect(game.action().enabled).toBe(true)
          game.action().activate(null)
          expect(game.opened).toStrictEqual(['list'])
          game.answer('p1', ProposalState.Taken)
          await until(() => !game.action().enabled)
          game.close()
        },
        PATIENT,
      )

      await it(
        'says nothing of one that was answered or seen on its page',
        async () => {
          const game = await setUp()
          game.propose('p1', 8)
          game.answer('p1', ProposalState.TurnedDown)
          await game.look(game.open)
          game.propose('p2', 9)
          game.answer('p2', ProposalState.Open)
          game.tell(9)
          await game.look(game.open)
          expect(game.said.length).toBe(0)
          game.close()
        },
        PATIENT,
      )
    })
  })
}
