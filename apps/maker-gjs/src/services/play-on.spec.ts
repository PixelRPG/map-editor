/** The question whether a run goes on that broke off, and the way there. */

import { describe, expect, it } from '@gjsify/unit'
import type { BrokenRun } from '@pixelrpg/home-line'

import { PlayOn, type PlayOnContext } from './play-on.ts'

const RUN = {
  id: 'r1',
  gamePath: '/games/garden/game-project.json',
  save: { mapName: 'meadow' },
} as unknown as BrokenRun

function start(over: Partial<PlayOnContext> = {}, { run = RUN as BrokenRun | null, isFree = true } = {}) {
  const calls: string[] = []
  const said = <T>(what: string, answer: T) => {
    calls.push(what)
    return answer
  }
  const ctx: PlayOnContext = {
    isAtStart: () => true,
    ask: async () => said('ask', true),
    load: async (path) => said(`load ${path}`, 'opened' as const),
    reachMap: async () => said('map', true),
    begin: async ({ save }) => said(`begin ${save.mapName}`, true),
    goOn: ({ id }) => said(`door ${id}`, undefined),
    sayItFailed: () => said('sorry', undefined),
    ...over,
  }
  const keeper = {
    find: async () => said('find', run),
    take: async () => said('take', isFree),
    giveBack: async () => said('give back', undefined),
  }
  return { calls, playOn: new PlayOn(ctx, keeper) }
}

export default async () => {
  await describe('the question whether to keep playing', async () => {
    await it('is asked once, and a Yes leads into the run before the door opens', async () => {
      const { calls, playOn } = start()
      await playOn.offer()
      await playOn.offer()
      const { gamePath } = RUN
      expect(calls).toStrictEqual(['find', 'ask', 'take', `load ${gamePath}`, 'map', 'begin meadow', 'door r1'])
    })

    await it('opens nothing before a Yes, and leaves the run for the next time after a No', async () => {
      const calls: string[] = []
      const no = start({ ask: async () => calls.push('ask') < 0 })
      await no.playOn.offer()
      await no.playOn.offer()
      expect([calls, no.calls]).toStrictEqual([['ask'], ['find']])
    })

    await it('is not asked where there is no run, or away from the start page', async () => {
      const none = start({}, { run: null })
      await none.playOn.offer()
      expect(none.calls).toStrictEqual(['find'])
      let isAtStart = false
      const later = start({ isAtStart: () => isAtStart })
      await later.playOn.offer()
      expect(later.calls).toStrictEqual([])
      isAtStart = true
      const quick = later.playOn.offer()
      isAtStart = false
      await quick
      expect(later.calls).toStrictEqual(['find'])
      isAtStart = true
      await later.playOn.offer()
      expect(later.calls.slice(1, 3)).toStrictEqual(['find', 'ask'])
    })

    for (const [what, over, isSaid] of [
      ['the game does not open', { load: async () => 'failed' as const }, false],
      ['they stay in the game that is open', { load: async () => 'stayed' as const }, false],
      ['there is no map to begin on', { reachMap: async () => false }, false],
      ['the save does not load', { begin: async () => false }, true],
    ] as const) {
      await it(`keeps the run, and opens no door, when ${what}`, async () => {
        const { calls, playOn } = start(over)
        await playOn.offer()
        expect([calls.includes('door r1'), calls.includes('give back'), calls.includes('sorry')]).toStrictEqual([
          false,
          true,
          isSaid,
        ])
      })
    }

    await it('says so when the run goes on somewhere else already', async () => {
      const { calls, playOn } = start({}, { isFree: false })
      await playOn.offer()
      expect(calls).toStrictEqual(['find', 'ask', 'take', 'sorry'])
    })
  })
}
