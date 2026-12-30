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
import { AWAKE_MS, type GuestGame, type GuestStage, type KeptPlace, RunGuest, type RunTarget } from './run-guest.ts'

const MARK = 'a'.repeat(64)
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

type Picture = { problem: LookOnProblem | null; plays: string | null; isLooking: boolean; dispose(): void }

/** Somebody who wants to play along, at a door that opens when the spec says so. */
function guest({ opens = true, isKept = true, place = null as KeptPlace | null } = {}) {
  const kept = { place }
  const clock = { now: 1_000_000 }
  const searches: string[] = []
  const canOpen: { now: boolean | null } = { now: null }
  let found: DoorTo | null = null

  const seen: string[] = []
  const tickets: Array<string | undefined> = []
  const doors: Array<
    PromiseWithResolvers<DeviceLine> & { signal?: AbortSignal; waits?: () => void; onlyBack?: boolean; way?: DoorTo }
  > = []
  const sent: string[] = []
  const picture: Picture = {
    problem: null,
    plays: 'player-2',
    isLooking: false,
    dispose: () => seen.push('picture ends'),
  }
  const words = (stage: GuestStage) =>
    stage.at === 'over'
      ? `over: ${stage.why}`
      : stage.at === 'coming'
        ? `coming ${stage.share}`
        : stage.at === 'playing' && stage.looksOn
          ? 'watching'
          : stage.at === 'waiting' && stage.isBroken
            ? 'waiting for another'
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
        if (!(canOpen.now ?? opens)) throw new Error('no canvas')
        return game
      },
      show: (stage, who) => seen.push(`${words(stage)} (${who})`),
      keepAwake: (isNeeded) => seen.push(isNeeded ? 'awake' : 'may sleep'),
    },
    store,
    {
      get: () => kept.place,
      keep: (now) => {
        kept.place = now
      },
      forget: () => {
        kept.place = null
      },
    },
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
    kept,
    seen,
    tickets,
    doors,
    picture,
    sent,
    canOpen,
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
        send: ({ kind }: { kind: string }) => sent.push(kind),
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
        offers: async (mark = MARK, offer = 1) => {
          events.emit('message', { kind: 'game/offer', payload: { offer, mark, size: 10 } })
          await settled()
        },
        /** All ten bytes of the game that was offered. */
        brings: async (offer = 1) => {
          const payload = { offer, item: 0, from: 0, data: btoa('0123456789') }
          events.emit('message', { kind: 'game/part', payload })
          await settled()
        },
        builds: () => events.emit('message', { kind: 'play/building' }),
        sendsAway: () => events.emit('message', { kind: 'play/sent-away' }),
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

    await it('says who is building to somebody who only typed the code', async () => {
      const { go, doors, seen } = guest()
      go({ who: null })
      doors[0].reject(new JoinError('is-building', undefined, 'Ada'))
      await settled()
      expect(seen.at(-1)).toBe('over: is-building (Ada)')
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

    await it('keeps the place of whoever only leaves the page after a search in vain, or calls off the next try', async () => {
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
      expect([left.doors.length, left.kept.place?.ticket]).toStrictEqual([2, 'ticket-1'])
      const tried = await inVain()
      tried.run.again()
      await tried.run.stop()
      expect([tried.doors.length, tried.kept.place?.ticket]).toStrictEqual([3, 'ticket-1'])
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

  await describe('somebody in a run whose leader goes back to building', async () => {
    const nextLook = () => new Promise((resolve) => setTimeout(resolve, 1_100))

    await it('waits on the same line, and is in the next run with the game as it is then', async () => {
      const { line, seen, picture, doors } = await inTheGame()
      line.builds()
      expect(seen).toStrictEqual(['picture ends', 'waiting (Mia)'])
      // Said again to whoever asks for anything.
      line.builds()
      picture.isLooking = false
      await line.offers('b'.repeat(64), 2)
      picture.isLooking = true
      await until(() => seen.at(-1) === 'playing (Mia)')
      expect(seen.slice(2)).toStrictEqual(['opening (Mia)', '/kept/other.json', 'playing (Mia)'])
      expect(doors.length).toBe(1)
    })

    await it('opens the game anew also when nothing in it has changed', async () => {
      const { line, seen } = await inTheGame()
      line.builds()
      await line.offers(MARK, 2)
      await until(() => seen.at(-1) === 'playing (Mia)')
      expect(seen.slice(2)).toStrictEqual(['opening (Mia)', '/kept/game-project.json', 'playing (Mia)'])
    })

    await it('waits also when that comes while the game is still on its way or being opened', async () => {
      const { go, letIn, seen, picture } = guest()
      go()
      const line = await letIn()
      const offered = line.offers()
      line.builds()
      await offered
      picture.isLooking = true
      // Longer than it takes to look for the picture (0.1 s).
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(seen.at(-1)).toBe('waiting (Mia)')
    })

    await it('waits on when the rest of that game still arrives', async () => {
      const { go, letIn, seen, sent } = guest({ isKept: false })
      go()
      const line = await letIn()
      await line.offers()
      expect(sent.at(-1)).toBe('game/want')
      line.builds()
      seen.length = 0
      await line.brings()
      expect([seen, sent.at(-1)]).toStrictEqual([[], 'game/want'])
    })

    await it('stays there when the changed game does not open, says so, and tries the one after it', async () => {
      const { line, seen, sent, canOpen, picture } = await inTheGame()
      line.builds()
      canOpen.now = false
      await line.offers('b'.repeat(64), 2)
      expect([seen.at(-1), sent.at(-1)]).toStrictEqual(['waiting for another (Mia)', 'play/cannot'])
      line.builds()
      expect(seen.at(-1)).toBe('waiting (Mia)')
      canOpen.now = true
      picture.problem = 'too-long'
      await line.offers('c'.repeat(64), 3)
      await until(() => seen.at(-1) === 'waiting for another (Mia)')
      picture.problem = null
      await line.offers(MARK, 4)
      await until(() => seen.at(-1) === 'playing (Mia)')
      expect(sent.filter((kind) => kind === 'play/cannot').length).toBe(2)
    })

    await it('stays there, too, when no game can be had', async () => {
      const { line, seen, sent } = await inTheGame()
      line.builds()
      await line.offers('nonsense', 2)
      expect([seen.at(-1), sent.at(-1)]).toStrictEqual(['waiting for another (Mia)', 'play/cannot'])
    })

    await it('may let the screen go dark after ten minutes, and needs it again in the next run', async () => {
      const { line, seen, clock } = await inTheGame()
      line.builds()
      clock.now += AWAKE_MS
      await nextLook()
      line.builds()
      await nextLook()
      expect(seen).not.toContain('may sleep')
      clock.now += 1
      await until(() => seen.at(-1) === 'may sleep')
      await line.offers(MARK, 2)
      expect(seen.slice(3, 5)).toStrictEqual(['awake', 'opening (Mia)'])
    })

    await it('has the place kept from the last moment on, however long they have waited', async () => {
      const { line, kept, clock, seen, tickets, doors } = await inTheGame()
      line.builds()
      for (let i = 0; i < 2; i++) {
        clock.now += 9_000
        await nextLook()
      }
      expect(kept.place?.heardAt).toBe(clock.now)
      line.ends('lost')
      expect([seen.at(-1), tickets.at(-1), doors[1].onlyBack]).toStrictEqual(['searching (Mia)', 'ticket-1', true])
    })

    await it('comes back to the same page over another line', async () => {
      const { line, seen, letIn } = await inTheGame()
      line.builds()
      line.ends('lost')
      const next = await letIn()
      next.builds()
      expect(seen.slice(1)).toStrictEqual(['waiting (Mia)', 'searching (Mia)', 'waiting (Mia)'])
      await next.offers(MARK, 1)
      await until(() => seen.at(-1) === 'playing (Mia)')
    })

    await it('asks whether anybody is there when the device woke up, and looks for another way when not', async () => {
      const { line, seen, sent, clock, doors } = await inTheGame()
      line.builds()
      sent.length = 0
      clock.now += 30_000
      await until(() => sent.length > 0)
      expect(sent).toStrictEqual(['game/ask'])
      line.builds()
      clock.now += 3_000
      await nextLook()
      expect(doors.length).toBe(1)
      clock.now += 30_000
      await until(() => sent.length > 1)
      clock.now += 3_000
      await until(() => doors.length === 2)
      expect(seen.slice(-2)).toStrictEqual(['searching (Mia)', 'dropped'])
    })

    await it('says that they are out of reach, and waits on when they are there again', async () => {
      const { line, seen, doors } = await inTheGame()
      line.builds()
      line.isQuiet(true)
      await until(() => seen.at(-1) === 'searching (Mia)')
      line.isQuiet(false)
      await until(() => seen.at(-1) === 'waiting (Mia)')
      expect(doors.length).toBe(1)
    })

    await it('hears that they were let go, or that it is over for good', async () => {
      const sent = await inTheGame()
      sent.line.builds()
      sent.line.sendsAway()
      sent.line.ends('peer')
      expect([sent.seen.at(-1), sent.kept.place]).toStrictEqual(['over: sent-away (Mia)', null])
      const over = await inTheGame()
      over.line.builds()
      over.line.ends('peer')
      expect(over.seen.at(-1)).toBe('over: they-left (Mia)')
    })

    await it('says goodbye when they stop waiting', async () => {
      const { run, line, seen, kept } = await inTheGame()
      line.builds()
      await run.stop()
      expect([seen.slice(2), kept.place]).toStrictEqual([['may sleep', 'goodbye'], null])
      await nextLook()
      expect(seen.length).toBe(4)
    })

    await it('hears it is over when the first game does not open: nobody was in yet', async () => {
      const { go, letIn, seen } = guest({ opens: false })
      go()
      await (await letIn()).offers()
      expect(seen).toContain('over: no-game (Mia)')
    })
  })

  await describe('the way back to a run after the app was closed or crashed', async () => {
    const place = (over: Partial<KeptPlace> = {}): KeptPlace => ({
      code: 'k7m2p9qr',
      who: 'Mia',
      ticket: 'ticket-1',
      heardAt: 1_000_000 - 30_000,
      ...over,
    })

    await it('is written down when they are in, and now and then while the others are there', async () => {
      const { line, kept, clock } = await inTheGame()
      expect(kept.place).toStrictEqual(place({ heardAt: 1_000_000 }))
      clock.now += 9_000
      line.says()
      expect(kept.place?.heardAt).toBe(1_000_000)
      clock.now += 1_000
      line.says()
      expect(kept.place?.heardAt).toBe(1_010_000)
    })

    await it('leads to the place without a question, and says nothing of a way in for somebody new', async () => {
      const { run, target, seen, doors, tickets, letIn } = guest({ place: place() })
      expect(run.place?.who).toBe('Mia')
      run.goBack(target)
      expect([seen, tickets, doors[0].onlyBack]).toStrictEqual([['searching (Mia)'], ['ticket-1'], true])
      await letIn()
      expect(seen.slice(1)).toStrictEqual(['awake', 'coming 0 (Mia)'])
    })

    await it('is over once, for whoever comes back soon after, and for nobody the next day', async () => {
      const { run, kept, clock } = guest({ place: place() })
      expect(run.lookForPlace()).toStrictEqual({ who: 'Mia', isOver: false })
      clock.now += RETURN_MS
      expect([run.lookForPlace(), run.lookForPlace(), kept.place]).toStrictEqual([
        { who: 'Mia', isOver: true },
        null,
        null,
      ])
      const late = guest({ place: place({ heardAt: 1_000_000 - 24 * 60 * 60 * 1000 }) })
      expect([late.run.lookForPlace(), late.kept.place]).toStrictEqual([null, null])
      const turnedBack = guest({ place: place({ heardAt: 1_000_001 }) })
      expect([turnedBack.run.place, turnedBack.run.lookForPlace(), turnedBack.kept.place]).toStrictEqual([
        null,
        null,
        null,
      ])
    })

    await it('is there no longer than the others wait', async () => {
      const { run, target, clock, seen, doors } = guest({ place: place() })
      clock.now += RETURN_MS - 30_001
      expect(run.place === null).toBe(false)
      clock.now += 1
      expect(run.place).toBe(null)
      run.goBack(target)
      expect([seen, doors.length]).toStrictEqual([['over: too-late (Mia)'], 0])
    })

    await it('stays when the window goes, without a goodbye, and is gone after one', async () => {
      const closed = await inTheGame()
      closed.clock.now += 5_000
      closed.line.says()
      closed.run.suspend()
      expect([closed.seen, closed.kept.place?.heardAt]).toStrictEqual([['may sleep', 'dropped'], 1_005_000])
      const stopped = await inTheGame()
      await stopped.run.stop()
      expect([stopped.seen, stopped.kept.place]).toStrictEqual([['may sleep', 'goodbye'], null])
    })

    await it('is gone when there is nothing to go back to', async () => {
      const over = await inTheGame()
      over.line.ends('peer')
      expect(over.kept.place).toBe(null)
      over.run.suspend()
      expect(over.kept.place).toBe(null)
      const { run, target, kept, doors } = guest({ place: place() })
      run.goBack(target)
      doors[0].reject(new JoinError('too-late'))
      await settled()
      expect(kept.place).toBe(null)
    })

    await it('stays when they call off the search, or look at another game in between', async () => {
      const { run, target, kept, seen, doors, go } = guest({ place: place() })
      run.goBack(target)
      await run.stop()
      expect([seen, kept.place?.ticket, doors.length]).toStrictEqual([['searching (Mia)'], 'ticket-1', 1])
      go({ code: 'aaaabbbb', who: 'Ada' })
      doors[1].reject(new JoinError('full'))
      await settled()
      expect([seen.at(-1), kept.place?.ticket]).toStrictEqual(['over: full (Ada)', 'ticket-1'])
    })

    await it('is taken, too, by whoever picks the same game from the list', async () => {
      const { go, tickets, doors } = guest({ place: place() })
      go({ code: 'aaaabbbb' })
      go()
      expect([tickets, doors[1].onlyBack]).toStrictEqual([[undefined, 'ticket-1'], undefined])
    })
  })
}
