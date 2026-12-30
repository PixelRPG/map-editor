import { describe, expect, it } from '@gjsify/unit'
import {
  type DeviceLine,
  type DoorTo,
  JoinError,
  type JoinProblem,
  LineEvents,
  type LookOnProblem,
  RETURN_MS,
} from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import type { GameStore } from './game-over-line.ts'
import { type GuestGame, type GuestStage, RunGuest, type RunTarget } from './run-guest.ts'

const MARK = 'a'.repeat(64)
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

type Picture = { problem: LookOnProblem | null; plays: string | null; isLooking: boolean }

/** Somebody who wants to play along, at a door that opens when the spec says so. */
function guest({ opens = true, isKept = true } = {}) {
  const clock = { now: 1_000_000 }
  const searches: string[] = []
  let found: DoorTo | null = null

  const seen: string[] = []
  const tickets: Array<string | undefined> = []
  const doors: Array<
    PromiseWithResolvers<DeviceLine> & { signal?: AbortSignal; waits?: () => void; onlyBack?: boolean; way?: DoorTo }
  > = []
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
    find: (mark) => (isKept ? (mark === MARK ? '/kept/game-project.json' : '/kept/other.json') : null),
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
    (_code, { ticket, signal, onWaiting, onlyBack, door: way }) => {
      tickets.push(ticket)
      const door = { ...Promise.withResolvers<DeviceLine>(), signal, waits: onWaiting, onlyBack, way }
      doors.push(door)
      return door.promise
    },
    () => clock.now,
  )
  const target: RunTarget = {
    code: 'k7m2p9qr',
    who: 'Mia',
    door: async () => Promise.reject(new Error('unused')),
    search: () => {
      searches.push('begins')
      return { door: () => found, stop: () => searches.push('ends') }
    },
  }
  return {
    run,
    seen,
    tickets,
    doors,
    picture,
    target,
    clock,
    searches,
    isFoundAt: (door: DoorTo) => {
      found = door
    },
    go: (over: Partial<RunTarget> = {}) => run.go({ ...target, ...over }),
    /** The one at the other end says Yes. */
    async letIn(otherName: string | null = 'Mia') {
      const events = new LineEvents<{
        message: { kind: string; payload?: unknown }
        'link-changed': { reconnecting: boolean }
        ended: { by: string }
      }>()
      const line = {
        events,
        otherName,
        ticket: 'ticket-1',
        send: () => {},
        drop: () => {
          seen.push('dropped')
          events.emit('ended', { by: 'lost' })
        },
        leave: async () => {
          seen.push('goodbye')
          events.emit('ended', { by: 'me' })
        },
      }
      doors.at(-1)?.resolve(line as unknown as DeviceLine)
      await settled()
      return {
        offers: async (mark = MARK) => {
          events.emit('message', { kind: 'game/offer', payload: { offer: 1, mark, size: 10 } })
          await settled()
        },
        ends: (by: 'peer' | 'lost') => events.emit('ended', { by }),
        isQuiet: (reconnecting: boolean) => events.emit('link-changed', { reconnecting }),
        says: () => events.emit('message', { kind: 'play/step' }),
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

    await it('is over after a goodbye, and says it once', async () => {
      const { line, seen, searches } = await inTheGame()
      line.ends('peer')
      expect([seen, searches]).toStrictEqual([['may sleep', 'goodbye', 'over: they-left (Mia)'], []])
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

    await it('knocks with the ticket when nobody was found, and with none after a No', async () => {
      const { run, line, tickets, seen, doors, clock } = await inTheGame()
      line.ends('lost')
      clock.now += RETURN_MS
      doors[1].reject(new JoinError('not-found'))
      await settled()
      expect(seen.at(-1)).toBe('over: lost (Mia)')
      run.again()
      expect([tickets, seen.at(-1)]).toStrictEqual([[undefined, 'ticket-1', 'ticket-1'], 'knocking (Mia)'])
      // This time a person may be asked.
      expect([doors[1].onlyBack, doors[2].onlyBack]).toStrictEqual([true, undefined])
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

  await describe('somebody whose line to the run broke', async () => {
    await it('searches and goes on in the same game, and says nothing else on the way', async () => {
      const { line, seen, letIn, tickets, picture, searches, doors } = await inTheGame()
      line.ends('lost')
      expect([seen, tickets.at(-1), doors[1].onlyBack]).toStrictEqual([['searching (Mia)'], 'ticket-1', true])
      picture.isLooking = false
      await (await letIn()).offers()
      picture.isLooking = true
      await until(() => seen.at(-1) === 'playing (Mia)')
      expect([seen, searches]).toStrictEqual([
        ['searching (Mia)', 'playing (Mia)'],
        ['begins', 'ends'],
      ])
    })

    await it('goes to the address the game has now, and tries again until it is there', async () => {
      const { line, seen, doors, isFoundAt, target } = await inTheGame()
      line.ends('lost')
      expect(doors[1].way).toBe(target.door)
      const now: DoorTo = async () => Promise.reject(new Error('unused'))
      isFoundAt(now)
      doors[1].reject(new JoinError('not-found'))
      await until(() => doors.length === 3)
      expect([doors[2].way === now, seen]).toStrictEqual([true, ['searching (Mia)']])
    })

    await it('stops searching when it is said that it is too late, and knocks like somebody new then', async () => {
      const { run, line, seen, doors, tickets, searches } = await inTheGame()
      line.ends('lost')
      doors[1].reject(new JoinError('too-late'))
      await settled()
      expect(seen).toStrictEqual(['searching (Mia)', 'may sleep', 'over: too-late (Mia)'])
      expect(searches).toStrictEqual(['begins', 'ends'])
      run.again()
      expect(tickets.at(-1)).toBe(undefined)
    })

    await it('does not search when their device slept until it was too late', async () => {
      const { line, seen, doors, clock } = await inTheGame()
      clock.now += RETURN_MS + 1
      line.ends('lost')
      expect([seen.at(-1), doors.length]).toStrictEqual(['over: too-late (Mia)', 1])
    })

    await it('looks for another way when their device woke up and nothing comes any more', async () => {
      const { line, seen, clock, doors } = await inTheGame()
      clock.now += 30_000
      await new Promise((resolve) => setTimeout(resolve, 150))
      // What waited for them is read first.
      line.says()
      clock.now += 3_000
      await new Promise((resolve) => setTimeout(resolve, 150))
      expect([seen, doors.length]).toStrictEqual([[], 1])
      clock.now += 30_000
      await new Promise((resolve) => setTimeout(resolve, 150))
      clock.now += 3_000
      await until(() => seen.length > 0)
      expect([seen, doors.length]).toStrictEqual([['searching (Mia)', 'dropped'], 2])
    })

    await it('says so while they are out of reach, and looks for another way only after a while', async () => {
      const { line, seen, clock, doors } = await inTheGame()
      line.isQuiet(true)
      await until(() => seen.length > 0)
      line.isQuiet(false)
      await until(() => seen.length > 1)
      expect([seen, doors.length]).toStrictEqual([['searching (Mia)', 'playing (Mia)'], 1])
      line.isQuiet(true)
      await until(() => seen.length > 2)
      clock.now += 6_000
      await until(() => doors.length === 2)
      expect(seen.slice(2)).toStrictEqual(['searching (Mia)', 'searching (Mia)', 'dropped'])
    })

    await it('is called off when they stop searching', async () => {
      const { run, line, seen, doors, searches } = await inTheGame()
      line.ends('lost')
      await run.stop()
      doors[1].reject(new JoinError('failed'))
      await settled()
      expect([seen, doors[1].signal?.aborted, searches.slice(0, 2)]).toStrictEqual([
        ['searching (Mia)', 'may sleep'],
        true,
        ['begins', 'ends'],
      ])
    })

    await it('says goodbye as soon as the others are found, when they stopped while nobody could hear it', async () => {
      const { run, line, seen, doors, tickets, searches, letIn, isFoundAt } = await inTheGame()
      line.ends('lost')
      await run.stop()
      expect([doors.length, tickets[2], doors[2].onlyBack]).toStrictEqual([3, 'ticket-1', true])
      const elsewhere: DoorTo = async () => Promise.reject(new Error('unused'))
      isFoundAt(elsewhere)
      doors[2].reject(new JoinError('no-answer'))
      await until(() => doors.length === 4)
      expect(doors[3].way).toBe(elsewhere)
      seen.length = 0
      await letIn()
      expect([seen, searches.at(-1)]).toStrictEqual([['goodbye'], 'ends'])
    })

    await it('says goodbye later, too, when the line is still open and nothing gets through', async () => {
      const { run, line, doors } = await inTheGame()
      line.isQuiet(true)
      await run.stop()
      expect([doors.length, doors[1].onlyBack]).toStrictEqual([2, true])
    })

    await it('says no late goodbye where nobody waits any more', async () => {
      const refused = await inTheGame()
      refused.line.ends('lost')
      await refused.run.stop()
      refused.doors[2].reject(new JoinError('too-late'))
      await until(() => refused.searches.filter((what) => what === 'ends').length === 2)
      expect(refused.doors.length).toBe(3)
      const heard = await inTheGame()
      await heard.run.stop()
      expect(heard.doors.length).toBe(1)
      const { run, line, doors, clock, searches } = await inTheGame()
      line.ends('lost')
      await run.stop()
      clock.now += RETURN_MS
      doors[2].reject(new JoinError('no-answer'))
      await until(() => searches.filter((what) => what === 'ends').length === 2)
      expect(doors.length).toBe(3)
    })

    await it('keeps the place of whoever only leaves the page after a search in vain, but not when they call off the next try', async () => {
      const inVain = async () => {
        const one = await inTheGame()
        one.line.ends('lost')
        one.clock.now += RETURN_MS - 500
        one.doors[1].reject(new JoinError('no-answer'))
        await until(() => one.seen.includes('over: lost (Mia)'))
        return one
      }
      const left = await inVain()
      await left.run.stop()
      expect(left.doors.length).toBe(2)
      const tried = await inVain()
      tried.run.again()
      await tried.run.stop()
      expect([tried.doors.length, tried.doors.at(-1)?.onlyBack]).toStrictEqual([4, true])
    })

    await it('does not try once more when they stop between two tries', async () => {
      const { run, line, doors } = await inTheGame()
      line.ends('lost')
      doors[1].reject(new JoinError('no-answer'))
      await settled()
      await run.stop()
      // Longer than the rest between two tries (1 s). The third knock is the goodbye.
      await new Promise((resolve) => setTimeout(resolve, 1_300))
      expect(doors.length).toBe(3)
    })

    await it('gets the game anew when it is another one by now', async () => {
      const { line, seen, letIn, picture } = await inTheGame()
      line.ends('lost')
      picture.isLooking = false
      const next = await letIn()
      await next.offers('b'.repeat(64))
      await until(() => seen.length > 2)
      expect(seen).toStrictEqual(['searching (Mia)', 'opening (Mia)', '/kept/other.json'])
    })
  })
}
