import { describe, expect, it } from '@gjsify/unit'
import { type DeviceLine, JoinError, type JoinProblem, LineEvents, type LookOnProblem } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import type { GameStore } from './game-over-line.ts'
import { type GuestGame, type GuestStage, RunGuest, type RunTarget } from './run-guest.ts'

const MARK = 'a'.repeat(64)
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

type Picture = { problem: LookOnProblem | null; plays: string | null; isLooking: boolean }

/** Somebody who wants to play along, at a door that opens when the spec says so. */
function guest({ opens = true, isKept = true } = {}) {
  const seen: string[] = []
  const tickets: Array<string | undefined> = []
  const doors: Array<PromiseWithResolvers<DeviceLine> & { signal?: AbortSignal; waits?: () => void }> = []
  const picture: Picture = { problem: null, plays: 'player-2', isLooking: false }
  const words = (stage: GuestStage) =>
    stage.at === 'over'
      ? `over: ${stage.why}`
      : stage.at === 'coming'
        ? `coming ${stage.share}`
        : stage.at === 'playing' && stage.looksOn
          ? 'watching'
          : stage.at
  const game: GuestGame = { playAlong: () => picture, filesCame: () => seen.push('files') }
  const store: GameStore = {
    find: () => (isKept ? '/kept/game-project.json' : null),
    place: async () => '/placed/game-project.json',
    missing: () => [],
    add: () => true,
  }
  const run = new RunGuest(
    {
      displayName: () => 'Ben',
      open: async (path) => {
        seen.push(path)
        if (!opens) throw new Error('no canvas')
        return game
      },
      show: (stage, who) => seen.push(`${words(stage)} (${who})`),
      keepAwake: (isNeeded) => seen.push(isNeeded ? 'awake' : 'may sleep'),
    },
    store,
    (_code, { ticket, signal, onWaiting }) => {
      tickets.push(ticket)
      const door = { ...Promise.withResolvers<DeviceLine>(), signal, waits: onWaiting }
      doors.push(door)
      return door.promise
    },
  )
  const target: RunTarget = { code: 'k7m2p9qr', who: 'Mia', door: async () => Promise.reject(new Error('unused')) }
  return {
    run,
    seen,
    tickets,
    doors,
    picture,
    target,
    go: (over: Partial<RunTarget> = {}) => run.go({ ...target, ...over }),
    /** The one at the other end says Yes. */
    async letIn(otherName: string | null = 'Mia') {
      const events = new LineEvents<{ message: { kind: string; payload?: unknown }; ended: { by: string } }>()
      const line = {
        events,
        otherName,
        ticket: 'ticket-1',
        send: () => {},
        leave: async () => {
          seen.push('goodbye')
          events.emit('ended', { by: 'me' })
        },
      }
      doors.at(-1)?.resolve(line as unknown as DeviceLine)
      await settled()
      return {
        offers: async () => {
          events.emit('message', { kind: 'game/offer', payload: { offer: 1, mark: MARK, size: 10 } })
          await settled()
        },
        ends: (by: 'peer' | 'lost') => events.emit('ended', { by }),
      }
    },
  }
}

/** In the game, and what was shown on the way forgotten. */
async function inTheGame() {
  const one = guest()
  one.go()
  const line = await one.letIn()
  await line.offers()
  one.picture.isLooking = true
  await until(() => one.seen.includes('playing (Mia)'))
  one.seen.length = 0
  return { ...one, line }
}

export default async () => {
  await describe('playing along in the run of another device', async () => {
    await it('shows every step of the way in, and keeps the screen on from the Yes', async () => {
      const { go, doors, letIn, picture, seen } = guest()
      go()
      doors[0].waits?.()
      const line = await letIn()
      await line.offers()
      picture.isLooking = true
      await until(() => seen.at(-1) === 'playing (Mia)')
      expect(seen).toStrictEqual([
        'knocking (Mia)',
        'asked (Mia)',
        'awake',
        'coming 0 (Mia)',
        'opening (Mia)',
        '/kept/game-project.json',
        'playing (Mia)',
      ])
    })

    await it('says that somebody only watches when every place is taken', async () => {
      const { go, letIn, picture, seen } = guest()
      Object.assign(picture, { plays: null, isLooking: true })
      go()
      await (await letIn()).offers()
      await until(() => seen.at(-1) === 'watching (Mia)')
    })

    await it('calls them what they call themselves once they let us in', async () => {
      const { go, letIn, seen } = guest()
      go({ who: null })
      await letIn('Ada')
      expect([seen[0], seen.at(-1)]).toStrictEqual(['knocking (null)', 'coming 0 (Ada)'])
    })

    await it('says why nobody opens, and a silence is no No', async () => {
      const end = async (error: Error) => {
        const { go, doors, seen } = guest()
        go()
        doors[0].reject(error)
        await settled()
        return seen.at(-1)
      }
      for (const problem of ['turned-away', 'not-answered', 'not-found', 'full'] satisfies JoinProblem[])
        expect(await end(new JoinError(problem))).toBe(`over: ${problem} (Mia)`)
      expect(await end(new Error('something else'))).toBe('over: failed (Mia)')
    })

    await it('tells a goodbye from a line that broke, and says it once', async () => {
      for (const [by, why] of [
        ['peer', 'they-left'],
        ['lost', 'lost'],
      ] as const) {
        const { line, seen } = await inTheGame()
        line.ends(by)
        expect(seen).toStrictEqual(['may sleep', 'goodbye', `over: ${why} (Mia)`])
      }
    })

    await it('who was let go hears that, also when the line ends in the same moment', async () => {
      const { line, picture, seen } = await inTheGame()
      picture.problem = 'sent-away'
      line.ends('peer')
      expect(seen.at(-1)).toBe('over: sent-away (Mia)')
    })

    await it('ends when the run cannot be shown here', async () => {
      for (const [problem, why] of [
        ['other-app', 'other-version'],
        ['other-game', 'no-game'],
      ] as const) {
        const { picture, seen } = await inTheGame()
        picture.problem = problem
        await until(() => seen.length > 0)
        expect(seen.at(-1)).toBe(`over: ${why} (Mia)`)
      }
    })

    await it('says goodbye when the game does not open here', async () => {
      const { go, letIn, seen } = guest({ opens: false })
      go()
      await (await letIn()).offers()
      expect(seen.slice(-3)).toStrictEqual(['may sleep', 'goodbye', 'over: no-game (Mia)'])
    })

    await it('says goodbye when they stop, and nothing is shown after it', async () => {
      const { run, line, seen } = await inTheGame()
      await run.stop()
      expect(seen).toStrictEqual(['may sleep', 'goodbye'])
      line.ends('lost')
      await line.offers()
      expect(seen.length).toBe(2)
    })

    await it('takes the knock back when they stop, and goes again if the door opens all the same', async () => {
      const { run, go, doors, letIn, seen } = guest()
      go()
      await run.stop()
      expect(doors[0].signal?.aborted).toBe(true)
      seen.length = 0
      await letIn()
      expect(seen).toStrictEqual(['goodbye'])
    })

    await it('comes back with the ticket when the line broke, and with none after a No', async () => {
      const { run, line, tickets, seen } = await inTheGame()
      line.ends('lost')
      run.again()
      expect([tickets, seen.at(-1)]).toStrictEqual([[undefined, 'ticket-1'], 'knocking (Mia)'])
      const other = guest()
      other.go()
      other.doors[0].reject(new JoinError('turned-away'))
      await settled()
      other.run.again()
      expect(other.tickets).toStrictEqual([undefined, undefined])
    })

    await it('knocks like somebody new after they were let go', async () => {
      const { run, line, picture, tickets } = await inTheGame()
      picture.problem = 'sent-away'
      line.ends('peer')
      run.again()
      expect(tickets).toStrictEqual([undefined, undefined])
    })

    await it('forgets the run before when they go into another one', async () => {
      const { go, line, seen, tickets } = await inTheGame()
      go({ who: 'Ada' })
      line.ends('lost')
      expect([seen, tickets.at(-1)]).toStrictEqual([['may sleep', 'goodbye', 'knocking (Ada)'], undefined])
    })
  })
}
