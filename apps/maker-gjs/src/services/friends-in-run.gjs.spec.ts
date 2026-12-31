/** How the parts of a run with friends are tied together. The network, the disk and the dialog are stand-ins. */

import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'
import { SignalScope } from '@pixelrpg/gjs/signal-scope'
import type { BrokenRun, RunDoorContext, WaitingPlayer } from '@pixelrpg/home-line'

import { FriendsInRun, type FriendsInRunHost, type FriendsInRunParts } from './friends-in-run.ts'

const BROKEN = {
  gamePath: '/games/garden/game-project.json',
  save: { mapName: 'meadow' },
  company: [{ playerId: 'p2' }],
} as unknown as BrokenRun

const waiting = (...names: Array<string | null>): WaitingPlayer[] =>
  names.map((name, seat) => ({ seat, name, isHere: true }))

function setUp({ broken = null as BrokenRun | null, isGoingOn = true } = {}) {
  const log: string[] = []
  const say = (what: string) => void log.push(what)
  const answer = <T>(what: string, given: T): T => {
    log.push(what)
    return given
  }
  const state = {
    isAtStart: true,
    here: undefined as readonly object[] | undefined,
    /** `null`: the actions of a run are not there yet. */
    playtest: {
      begin: async (start: () => Promise<boolean>) => {
        say('begin')
        return start()
      },
      friendsChanged: () => say('friends changed'),
    } as object | null,
  }
  let gameChanged = () => {}
  let ctx = {} as RunDoorContext
  let whoIsHere: () => unknown = () => null
  const chips: string[][] = []
  const page = { setWaiting: (friends: Array<{ words: string }>) => void chips.push(friends.map(({ words }) => words)) }
  const door = {
    waiting: [] as WaitingPlayer[],
    hasFriendsIn: false,
    close: async () => say('close the door'),
    breakOff: async () => say('break off'),
    goOn: async (run: BrokenRun) => say(`door goes on with ${run.save.mapName}`),
    letGo: () => {},
    runBegan: () => {},
    runEnded: () => {},
  }
  const keeper = {
    find: async () => broken,
    take: async () => true,
    giveBack: async () => say('give back'),
    tidy: async () => say('tidy'),
    saved: (text: string | null) => say(`keep ${text}`),
    keep: () => {},
    forget: async () => {},
    breakOff: async () => {},
  }
  const host = {
    window: {},
    store: {
      on: (event: string, heard: () => void) => {
        if (event === 'project-changed') gameChanged = heard
      },
    },
    projects: { load: async (path: string) => answer(`load ${path}`, 'opened') },
    session: { refreshTogether: () => say('refresh Together') },
    toasts: {
      sayWhoWaits: (words: string | null) => say(`waits: ${words}`),
      showRunToast: (words: string, show: (words: string) => void) => {
        say(`in the run: ${words}`)
        show(words)
      },
      showNotice: (words: string) => say(`notice: ${words}`),
      showToast: say,
    },
    awake: { set: (isNeeded: boolean) => say(`awake ${isNeeded}`) },
    run: () => ({
      whoIsHere: state.here,
      goOn: async ({ mapName }: { mapName: string }, company: readonly object[]) =>
        answer(`run goes on at ${mapName} with ${company.length}`, isGoingOn),
    }),
    playtest: () => state.playtest,
    engine: () => null,
    gameName: () => 'Garden',
    identity: () => ({ displayName: 'Ben', visibleNearby: true }),
    askName: async () => true,
    pages: () => [page, page],
    isAtStart: () => state.isAtStart,
    reachMap: async () => true,
  } as unknown as FriendsInRunHost
  const parts = {
    door: (given: RunDoorContext) => {
      ctx = given
      return door
    },
    keeper: (given: () => unknown) => {
      whoIsHere = given
      return keeper
    },
    ask: async () => answer('ask', true),
  } as unknown as FriendsInRunParts
  const friends = new FriendsInRun(host, parts)
  const signals = new SignalScope()
  return { friends, log, state, door, ctx, chips, signals, whoIsHere, changeGame: () => gameChanged() }
}

export default async () => {
  await describe('Friends in the run', async () => {
    await it('shows on every page who waits', async () => {
      const { ctx, chips, log } = setUp()
      ctx.waiting(waiting('Mia', null))
      const words = ['Mia is waiting for the next game', 'Somebody is waiting for the next game']
      expect(chips).toStrictEqual([words, words])
      expect(log).toStrictEqual(['refresh Together'])
    })

    await it('takes back what it said of them when nobody waits any more', async () => {
      const { ctx, chips, log } = setUp()
      ctx.waiting([])
      expect(chips).toStrictEqual([[], []])
      expect(log).toStrictEqual(['waits: null', 'refresh Together'])
    })

    await it('says who waits when it is asked to, and nothing where nobody does', async () => {
      const { friends, door, log } = setUp()
      friends.sayWhoWaits()
      expect(log).toStrictEqual([])
      door.waiting = waiting('Mia')
      friends.sayWhoWaits()
      expect(log).toStrictEqual(['waits: Mia is waiting. Press Play and it goes on for everybody.'])
    })

    await it('closes the door when another game is open', async () => {
      const { friends, log, changeGame } = setUp()
      friends.followGame()
      changeGame()
      expect(log).toStrictEqual(['close the door'])
    })

    await it('says goodbye when a person closes the app, and breaks off when the system does', async () => {
      const { friends, log } = setUp()
      await friends.goodbye(true)
      await friends.goodbye(false)
      expect(log).toStrictEqual(['close the door', 'break off'])
    })

    await it('keeps what the run saves, with those who play at this device then', async () => {
      const { friends, state, log, whoIsHere } = setUp()
      friends.saved('a save')
      friends.saved(null)
      expect(log).toStrictEqual(['keep a save', 'keep null'])
      expect(whoIsHere()).toBeUndefined()
      state.here = [{ playerId: 'p1' }, { playerId: 'p2' }]
      expect(whoIsHere()).toBe(state.here)
    })

    await it('hands on what the door says to the screen and to the actions of a run', async () => {
      const { ctx, state, log } = setUp()
      ctx.keepAwake(true)
      ctx.friendsChanged?.()
      ctx.cannotCome('Mia')
      const words = 'Mia cannot come along: the game does not start there.'
      expect(log).toStrictEqual(['awake true', 'friends changed', `in the run: ${words}`, `notice: ${words}`])
      state.playtest = null
      ctx.friendsChanged?.()
      expect(log.length).toBe(4)
    })

    await it('tidies up when the first page is there, and asks nothing where no run broke off', async () => {
      const { friends, signals, log } = setUp()
      friends.start(signals)
      signals.disconnectAll()
      await Promise.resolve()
      expect(log).toStrictEqual(['tidy'])
    })

    await it('looks for old runs every hour while the window is there, however often it comes up', async () => {
      const { friends, signals, log } = setUp()
      const { setInterval, clearInterval } = globalThis
      const timers = new Map<number, () => void>()
      Object.assign(globalThis, {
        setInterval: (look: () => void, ms: number) => {
          timers.set(ms, look)
          return ms
        },
        clearInterval: (ms: number) => timers.delete(ms),
      })
      try {
        friends.start(signals)
        expect([...timers.keys()]).toStrictEqual([60 * 60 * 1000])
        log.length = 0
        for (const look of timers.values()) look()
        expect(log).toStrictEqual(['tidy'])
        signals.disconnectAll()
        expect(timers.size).toBe(0)
        friends.start(signals)
        expect(timers.size).toBe(1)
        signals.disconnectAll()
      } finally {
        Object.assign(globalThis, { setInterval, clearInterval })
      }
    })

    await it('asks whether a run goes on only after the first page came up', async () => {
      const { friends, signals, log } = setUp({ broken: BROKEN })
      friends.offerToPlayOn()
      await Promise.resolve()
      expect(log).toStrictEqual([])
      friends.start(signals)
      signals.disconnectAll()
      await until(() => log.includes('door goes on with meadow'))
      expect(log).toStrictEqual([
        'tidy',
        'ask',
        `load ${BROKEN.gamePath}`,
        'begin',
        'run goes on at meadow with 1',
        'door goes on with meadow',
      ])
    })

    await it('asks later when somebody left the first page meanwhile', async () => {
      const { friends, signals, state, log } = setUp({ broken: BROKEN })
      state.isAtStart = false
      friends.start(signals)
      signals.disconnectAll()
      state.isAtStart = true
      friends.offerToPlayOn()
      await until(() => log.includes('door goes on with meadow'))
      expect(log.filter((what) => what === 'ask').length).toBe(1)
    })

    await it('says so when the run did not go on, and keeps it for another time', async () => {
      const sorry = 'That did not work. You can try it again the next time you open the app.'
      for (const hasActions of [true, false]) {
        const { friends, signals, state, log } = setUp({ broken: BROKEN, isGoingOn: false })
        if (!hasActions) state.playtest = null
        friends.start(signals)
        signals.disconnectAll()
        await until(() => log.includes(sorry))
        expect(log.slice(-2)).toStrictEqual(['give back', sorry])
        expect(log).not.toContain('door goes on with meadow')
      }
    })
  })
}
