/** The leader's end of a run on several devices. */

import { describe, expect, it } from '@gjsify/unit'
import {
  applyGameSystemsSet,
  type DeviceLine,
  type DeviceRoom,
  type DoorNow,
  type Engine,
  type GameProjectResource,
  type GuestSeat,
  type HostDevicesOptions,
  JoinError,
  LineEvents,
  type Knock,
  type MapScene,
  RETURN_MS,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE, open as openGame } from '@pixelrpg/engine/played-project'
import { until } from '@pixelrpg/engine/until'

import type { BrokenRun, KeptRun } from './kept-run.ts'
import { RunDoor, type RunDoorContext, type ShutWhy, type WaitingPlayer } from './run-door.ts'

/** What the engine has to let somebody go on with the run on another map; no door does it yet. */
interface Elsewhere {
  playElsewhere(mapId: string, playerIds: string[], at: { tileX: number; tileY: number }): Promise<boolean>
  mapElsewhere(mapId: string): MapScene | undefined
}

const nowhere = (): never => {
  throw new Error('nowhere')
}

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** `reachesApps`: what WebRTC needs is installed. Said here, for it is not on every machine that runs this. */
function person({
  named = true,
  fails = null as Error | null,
  plays = null as Engine | null,
  /** Who plays is really in the run of `plays`; only the row that opens the door is made up. */
  isLed = false,
  reachesApps = true,
  hasRoom = true,
} = {}) {
  const seen: string[] = []
  const led: unknown[] = []
  const given: number[] = []
  const waits: string[] = []
  const lost: Array<string | null> = []
  let atDoor: GuestSeat[] = []
  let offered: (() => void) | null = null
  let offers = 0
  let room: HostDevicesOptions | null = null
  let opened: PromiseWithResolvers<void> | null = null
  const together = {
    offerDoor: (open: (() => void) | null) => {
      offered = open
      if (open) offers++
    },
    doorIs: (now: DoorNow | null) => {
      stands = now
      seen.push(now?.at === 'failed' ? `failed: ${now.why}` : (now?.at ?? 'nothing'))
    },
    knock: (knock: Knock | null) => seen.push(`knock ${knock?.name ?? null}`),
    doorKeeps: (guests: readonly GuestSeat[]) => keeps.push(guests.map(({ seat }) => seat).join()),
    expects: (players: ReadonlyMap<number, string>) => follow.push(Object.fromEntries(players)),
    waitFor: ({ place, name, playerId, silentMs = 0 }: Parameters<Engine['together']['waitFor']>[0]) => {
      expected.push([place, name, playerId, Math.round(silentMs / 1000)])
      return true
    },
    playerAt: (place: number) => (hasRoom ? `player-${place + 1}` : null),
    lead: (_line: DeviceLine, options?: Parameters<Engine['together']['lead']>[1]) => {
      seen.push(`leads ${options?.name}`)
      led.push([options?.place, options?.isBack ?? options?.isAwaited])
      sentAway = options?.onSentAway ?? sentAway
      return () => seen.push(`leads ${options?.name} no more`)
    },
  }
  const withRun = (run: Engine['together']) => ({
    ...together,
    lead: run.lead.bind(run),
    doorKeeps: run.doorKeeps.bind(run),
    expects: run.expects.bind(run),
    playerAt: run.playerAt.bind(run),
  })
  const keeps: string[] = []
  /** Whether friends were in the run, each time the door said that it may be another answer now. */
  const friendsIn: boolean[] = []
  const expected: unknown[] = []
  /** Who may follow into a run, one entry for each. */
  const follow: unknown[] = []
  let wishes = 0
  let look: (() => KeptRun | null) | null = null
  let forgets: PromiseWithResolvers<void> | null = null
  let sentAway = () => {}
  let stands: DoorNow | null = null
  const ctx = {
    engine: () => ({
      together: isLed && plays ? withRun(plays.together) : together,
      wishSave: () => wishes++,
      releaseMap: (id: string) => (plays ? plays.releaseMap(id) : seen.push(`map ${id}`)),
    }),
    project: () =>
      ({
        path: '/nowhere/game-project.json',
        data: { id: 'garden-1', maps: plays?.gameProjectResource?.data.maps ?? [{ id: 'garden' }] },
      }) as unknown as GameProjectResource,
    // There is no such game here.
    sourceOf: () => ({ pack: async () => nowhere(), read: () => null }),
    gameForBrowsers: async () => nowhere(),
    gameName: () => 'Garden',
    displayName: () => 'Mia',
    askName: async () => named,
    isVisibleNearby: () => true,
    keepAwake: (isNeeded: boolean) => seen.push(isNeeded ? 'awake' : 'may sleep'),
    waiting: (players: readonly WaitingPlayer[]) => {
      const now = players.map(({ seat, name, isHere }) => `${seat} ${name}${isHere ? '' : ' away'}`).join()
      if (now !== (waits.at(-1) ?? '')) waits.push(now)
    },
    friendsChanged: () => friendsIn.push(door.hasFriendsIn),
    cannotCome: (name: string | null) => lost.push(name),
    shutWords: (why: ShutWhy) => why,
    keeper: {
      keep: (now: () => KeptRun | null) => {
        look = now
      },
      forget: async () => {
        look = null
        await forgets?.promise
      },
      breakOff: async () => {
        seen.push(`kept for the next app: ${look?.()?.friends.map(({ name }) => name)}`)
        await forgets?.promise
      },
    },
  } as unknown as RunDoorContext
  const gives: Array<() => Promise<unknown>> = []
  let takenBack = 0
  const signs: Array<() => unknown> = []
  const browsers = {
    open: async () => Promise.reject(new Error('unused')),
    wayWith: (code: string) => ({ address: '192.168.0.2:4280', square: [code] }),
    give: (_line: DeviceLine, game: () => Promise<unknown>) => gives.push(game),
    takeBack: () => takenBack++,
    tells: (sign: () => unknown) => signs.push(sign),
  } as unknown as ConstructorParameters<typeof RunDoor>[1]
  const open = async (options: HostDevicesOptions) => {
    room = options
    await opened?.promise
    if (fails) throw fails
    return {
      code: 'k7m2p9qr',
      get guests() {
        return atDoor
      },
      get tickets() {
        return atDoor.map(({ seat }) => ({ seat, ticket: `ticket-${seat}` }))
      },
      giveUp: (seat: number) => {
        given.push(seat)
        nowAtDoor(atDoor.filter((one) => one.seat !== seat || one.isHere))
      },
      rest: (isResting: boolean) => seen.push(isResting ? 'door rests' : 'door opens again'),
      close: () => seen.push('closed'),
    } as unknown as DeviceRoom
  }
  const door = new RunDoor(
    ctx,
    browsers,
    () => async () => nowhere(),
    open,
    () => reachesApps,
  )
  const nowAtDoor = (guests: GuestSeat[]) => {
    atDoor = guests
    room?.onGuests?.(guests)
  }
  return {
    door,
    seen,
    led,
    given,
    gives,
    takenBack: () => takenBack,
    sign: () => signs.at(-1)?.(),
    stands: () => stands,
    waits,
    lost,
    keeps,
    friendsIn,
    expected,
    follow,
    wishes: () => wishes,
    /** It takes time to delete what was kept, until the returned function is called. */
    slowToForget: () => {
      forgets = Promise.withResolvers<void>()
      return forgets.resolve
    },
    /** What would be on the disk now. */
    kept: () => look?.() ?? null,
    isOffered: () => offered !== null,
    offers: () => offers,
    room: () => room as HostDevicesOptions | null,
    sendAway: () => sentAway(),
    /** The door takes its time from now on, until the returned function is called. */
    slow: () => {
      opened = Promise.withResolvers<void>()
      return opened.resolve
    },
    async pick() {
      offered?.()
      await settled()
    },
    comes(name: string | null, guest = { seat: 1, isBack: false }) {
      const events = new LineEvents<{ message: unknown; ended: { by: string } }>()
      const others = () => atDoor.filter(({ seat }) => seat !== guest.seat)
      nowAtDoor([...others(), { seat: guest.seat, isHere: true }])
      // The door hears of the end first.
      events.on('ended', ({ by }) =>
        nowAtDoor(by === 'lost' ? [...others(), { seat: guest.seat, isHere: false }] : others()),
      )
      const line = {
        events,
        otherName: name,
        send: ({ kind }: { kind: string }) => seen.push(kind),
        sendFast: () => {},
        leave: async () => {
          seen.push(`goodbye ${name}`)
          events.emit('ended', { by: 'me' })
        },
      } as unknown as DeviceLine
      room?.onDevice(line, guest)
      return {
        goes: () => events.emit('ended', { by: 'peer' }),
        breaks: () => events.emit('ended', { by: 'lost' }),
        says: (kind: string, payload: object = {}) => events.emit('message', { kind, payload }),
      }
    },
  }
}

export default async () => {
  await describe('a run that is kept in case the app goes away', async () => {
    const FOX = { seat: 1, ticket: 'ticket-1', name: 'Fox', playerId: 'player-2' }

    await it('begins with the first who comes in, and ends when nobody waits for the next run any more', async () => {
      const { door, pick, comes, kept, wishes } = person()
      door.runBegan()
      await pick()
      expect([kept(), wishes()]).toStrictEqual([null, 0])
      const fox = comes('Fox')
      expect(kept()).toStrictEqual({
        gamePath: '/nowhere/game-project.json',
        projectId: 'garden-1',
        gameName: 'Garden',
        code: 'k7m2p9qr',
        friends: [FOX],
        isBuilding: false,
      })
      // So that they are in the save as well.
      expect(wishes()).toBe(1)
      fox.breaks()
      expect(kept()?.friends).toStrictEqual([FOX])
      door.runEnded()
      // They wait for the next one, as who they were.
      expect([kept()?.isBuilding, kept()?.friends]).toStrictEqual([true, [FOX]])
      door.letGo(1)
      expect(kept()).toBe(null)
      door.runBegan()
      await pick()
      comes('Fox')
      door.runEnded()
      door.runBegan()
      expect([kept()?.isBuilding, kept()?.friends, wishes()]).toStrictEqual([false, [FOX], 3])
      door.runBegan()
      expect(wishes()).toBe(4)
      await door.close()
      expect(kept()).toBe(null)
    })

    await it('is off the disk before the app may go', async () => {
      const { door, slowToForget } = person()
      door.runBegan()
      const isDone = slowToForget()
      let isClosed = false
      const closing = door.close().then(() => {
        isClosed = true
      })
      await settled()
      expect(isClosed).toBe(false)
      isDone()
      await closing
    })

    await it('breaks off without a word when the system ends the app, in a run and while they build', async () => {
      for (const isBuilding of [false, true]) {
        const { door, pick, comes, kept, seen, slowToForget } = person()
        door.runBegan()
        await pick()
        const fox = comes('Fox')
        if (isBuilding) door.runEnded()
        seen.length = 0
        const isWritten = slowToForget()
        let isDone = false
        const going = door.breakOff().then(() => {
          isDone = true
        })
        await settled()
        expect(isDone).toBe(false)
        isWritten()
        await going
        // The window takes its run and its game down on the way out.
        door.runEnded()
        await door.close()
        fox.goes()
        expect(seen.filter((one) => one !== 'may sleep')).toStrictEqual(['kept for the next app: Fox'])
        expect(kept()).toBe(null)
      }
    })

    await it('stays when whoever was in says goodbye, for the run goes on', async () => {
      const { door, pick, comes, kept } = person()
      door.runBegan()
      await pick()
      comes('Fox').goes()
      expect(kept()?.friends).toStrictEqual([])
      door.runEnded()
      expect(kept()).toBe(null)
    })
  })

  await describe('a run that goes on after the app went away', async () => {
    const FOX = { seat: 1, ticket: 'ticket-1', name: 'Fox', playerId: 'player-2' }
    const OWL = { seat: 3, ticket: 'ticket-3', name: 'Owl', playerId: 'player-3' }
    const broken = (agoMs: number) =>
      ({ code: 'abcd2345', friends: [FOX, OWL], aliveAt: Date.now() - agoMs }) as unknown as BrokenRun

    await it('opens the same door for whoever still looks for it, with their hero and seat', async () => {
      const { door, seen, room, expected, keeps, comes, led, kept, wishes } = person()
      door.runBegan()
      await door.goOn(broken(20_000))
      expect(expected).toStrictEqual([
        [1, 'Fox', 'player-2', 20],
        [3, 'Owl', 'player-3', 20],
      ])
      expect([room()?.code, room()?.kept]).toStrictEqual(['abcd2345', [FOX, OWL]])
      expect([seen.at(-1), kept() !== null, keeps.length]).toStrictEqual(['open', true, 1])
      comes('Fox', { seat: 1, isBack: true })
      expect([led, wishes()]).toStrictEqual([[[1, true]], 0])
    })

    await it('keeps no seat for somebody who only looked on, but lets them in again', async () => {
      const { door, room, expected } = person()
      const looks = { ...FOX, playerId: null }
      door.runBegan()
      await door.goOn({ ...broken(1000), friends: [looks, OWL] })
      expect(expected).toStrictEqual([[3, 'Owl', 'player-3', 1]])
      expect(room()?.kept).toStrictEqual([looks, OWL])
    })

    await it('waits for them between two runs, too, and its door is not opened anew', async () => {
      const { door, seen, waits, pick } = person()
      door.runBegan()
      await door.goOn(broken(1000))
      await pick()
      expect(seen.filter((one) => one === 'opening').length).toBe(1)
      door.runEnded()
      expect(waits).toStrictEqual(['1 Fox away,3 Owl away'])
    })

    await it('knows who they were in the run after it, also when there was no room for them in this one', async () => {
      const { door, follow } = person({ hasRoom: false })
      door.runBegan()
      await door.goOn(broken(1000))
      door.runEnded()
      door.runBegan()
      expect(follow.at(-1)).toStrictEqual({ 1: 'player-2', 3: 'player-3' })
    })

    await it('keeps those who are not back yet, so it can break off once more', async () => {
      const { door, slow, kept } = person()
      const opens = slow()
      door.runBegan()
      const going = door.goOn(broken(1000))
      expect(kept()).toStrictEqual({
        gamePath: '/nowhere/game-project.json',
        projectId: 'garden-1',
        gameName: 'Garden',
        code: 'abcd2345',
        friends: [FOX, OWL],
        isBuilding: false,
      })
      opens()
      await going
      expect(kept() !== null).toBe(true)
    })

    await it('waits for nobody when they do not look any more, and has the same code for them', async () => {
      const { door, room, expected, keeps, kept, pick, seen } = person()
      door.runBegan()
      await door.goOn(broken(RETURN_MS))
      expect([room()?.code, room()?.kept, expected.length, keeps]).toStrictEqual(['abcd2345', [], 2, ['']])
      expect(kept()?.friends).toStrictEqual([])
      // Whoever asks for the door once more gets the one they know.
      await pick()
      expect([seen.at(-1), room()?.code]).toStrictEqual(['open', 'abcd2345'])
      expect(seen.filter((one) => one === 'opening').length).toBe(2)
    })

    await it('waits for nobody when the door does not open, which can be tried once more with the same code', async () => {
      const failing = person({ fails: new Error('no network') })
      failing.door.runBegan()
      await failing.door.goOn(broken(1000))
      expect([failing.keeps, failing.seen.at(-1)?.startsWith('failed')]).toStrictEqual([[''], true])
      await failing.pick()
      expect(failing.room()?.code).toBe('abcd2345')
      // Without anybody in the run is still worth keeping.
      expect(failing.kept()?.code).toBe('abcd2345')
    })

    await it('has a door of its own again once the game is closed', async () => {
      const { door, pick, room } = person()
      door.runBegan()
      await door.goOn(broken(1000))
      await door.close()
      door.runBegan()
      await pick()
      expect([room()?.code, room()?.kept]).toStrictEqual([undefined, undefined])
    })
  })

  await describe('the door of a run', async () => {
    await it('is offered while a run is on, and nothing is opened before somebody wants it', async () => {
      const { door, seen, isOffered, room } = person()
      door.runBegan()
      door.runBegan()
      expect([isOffered(), room(), seen]).toStrictEqual([true, null, []])
      door.runEnded()
      expect([isOffered(), seen]).toStrictEqual([false, []])
    })

    await it('opens with the name of the person here, and says the code', async () => {
      const { door, seen, pick, room, sign } = person()
      door.runBegan()
      await pick()
      expect(seen).toStrictEqual(['opening', 'map garden', 'open'])
      expect(sign()).toStrictEqual({ who: 'Mia', game: 'Garden' })
      expect([room()?.name, room()?.session, room()?.iceServers]).toStrictEqual(['Mia', 'play', []])
    })

    await it('says that only browsers can come in where nothing is there for a line to an app', async () => {
      for (const reachesApps of [true, false]) {
        const { door, stands, pick } = person({ reachesApps })
        door.runBegan()
        await pick()
        const now = stands()
        expect(now?.at === 'open' && now.isListed).toBe(reachesApps ? true : null)
      }
    })

    await it('says what somebody without the app opens, and lays the game out for all of them once', async () => {
      const { door, seen, stands, pick, comes, gives } = person()
      door.runBegan()
      await pick()
      const now = stands()
      expect(now?.at === 'open' && now.browser).toStrictEqual({ address: '192.168.0.2:4280', square: ['k7m2p9qr'] })
      // While the page for whoever comes stands still, and what was painted is in it.
      expect(seen).toStrictEqual(['opening', 'map garden', 'open'])
      for (const name of ['Fox', 'Owl']) comes(name)
      seen.length = 0
      // There is no such game here, so it is tried once more, for both together.
      await settled()
      const problems = await Promise.allSettled(gives.map((game) => game()))
      expect(problems.map(({ status }) => status)).toStrictEqual(['rejected', 'rejected'])
      expect(seen).toStrictEqual(['map garden'])
    })

    await it('opens anew when it is asked for once more, until somebody has come', async () => {
      const { door, seen, pick, comes } = person()
      door.runBegan()
      await pick()
      seen.length = 0
      await pick()
      expect(seen).toStrictEqual(['closed', 'opening', 'map garden', 'open'])
      comes('Fox').goes()
      seen.length = 0
      await pick()
      expect(seen).toStrictEqual([])
      // Whoever was in the run before does not hold the door of the next one.
      door.runEnded()
      door.runBegan()
      await pick()
      expect(seen.at(-1)).toBe('open')
    })

    await it('stays the same when the run is begun anew', async () => {
      const { door, seen, pick, comes, offers } = person()
      door.runBegan()
      await pick()
      comes('Fox')
      seen.length = 0
      door.runBegan()
      expect([offers(), seen]).toStrictEqual([1, []])
    })

    await it('leads whoever comes, keeps the screen on for them, and lets them go', async () => {
      const { door, seen, pick, comes, sendAway } = person()
      door.runBegan()
      await pick()
      seen.length = 0
      const fox = comes('Fox')
      comes(null, { seat: 2, isBack: false })
      fox.goes()
      expect(seen).toStrictEqual(['leads Fox', 'awake', 'leads null'])
      sendAway()
      expect(seen.slice(3)).toStrictEqual(['goodbye null', 'may sleep'])
    })

    await it('has the seat of the run wait as long as the one at the door, and gives both up together', async () => {
      const { door, keeps, led, given, pick, comes, sendAway } = person()
      door.runBegan()
      await pick()
      comes('Fox', { seat: 2, isBack: false }).breaks()
      expect(keeps.at(-1)).toBe('2')
      comes('Fox', { seat: 2, isBack: true })
      expect(led).toStrictEqual([
        [2, false],
        [2, true],
      ])
      sendAway()
      expect([given, keeps.at(-1)]).toStrictEqual([[2], ''])
    })

    await it('gives away what was painted as well', async () => {
      const { door, seen, pick, comes } = person()
      door.runBegan()
      await pick()
      const fox = comes('Fox')
      seen.length = 0
      fox.says('game/ask')
      await until(() => seen.length === 2)
      // There is no such game here, so what follows is that it cannot be had.
      expect(seen).toStrictEqual(['map garden', 'game/offer'])
    })

    await it('gives the game away while somebody plays on a second map, and that map plays on', async () => {
      if (!DOM_AVAILABLE) return
      const { engine, frame } = await openGame(({ cave }) => {
        cave.layers[0].sprites = [{ x: 1, y: 1, spriteSetId: 'terrain', spriteId: 0, solid: true }]
      })
      engine.setSeats([
        { playerId: 'local', source: { kind: 'keyboard', part: 'whole' } },
        { playerId: 'player-2', source: { kind: 'line', name: 'Fox' } },
      ])
      engine.setRuntimeMode(true)
      frame(2)
      const { loader } = engine as unknown as { loader: Elsewhere }
      expect(await loader.playElsewhere('cave', ['player-2'], { tileX: 3, tileY: 3 })).toBe(true)
      const cave = loader.mapElsewhere('cave')
      const isWall = () => cave?.mapResource.getTileMapForPlane('ground')?.getTile(1, 1)?.isSolid
      expect(isWall()).toBe(true)
      const { door, seen, pick, comes } = person({ plays: engine })
      door.runBegan()
      await pick()
      const fox = comes('Bear')
      seen.length = 0
      fox.says('game/ask')
      await until(() => seen.includes('game/offer'))
      frame(5)
      expect(isWall()).toBe(true)
      expect(loader.mapElsewhere('cave') === cave).toBe(true)
    })

    await it('says goodbye to everybody when the game is closed, in a run and after one', async () => {
      const { door, seen, pick, comes } = person()
      door.runBegan()
      await pick()
      comes('Fox')
      seen.length = 0
      await door.close()
      expect(seen).toStrictEqual(['closed', 'may sleep', 'goodbye Fox'])
      const { door: later, seen: heard, waits, pick: pickLater, comes: comesLater } = person()
      later.runBegan()
      await pickLater()
      comesLater('Fox')
      later.runEnded()
      heard.length = 0
      await later.close()
      expect([heard, waits]).toStrictEqual([
        ['closed', 'goodbye Fox'],
        ['1 Fox', ''],
      ])
    })

    await it('that opens after the run has stopped is closed again', async () => {
      const { door, seen, pick, slow } = person()
      const go = slow()
      door.runBegan()
      await pick()
      door.runEnded()
      go()
      await settled()
      expect(seen).toStrictEqual(['opening', 'closed'])
    })

    await it('stays for those who are in when the run stops, and says that the game is being built', async () => {
      const { door, seen, waits, keeps, pick, comes, isOffered } = person()
      door.runBegan()
      await pick()
      comes('Fox')
      comes('Owl', { seat: 2, isBack: false }).breaks()
      seen.length = 0
      door.runEnded()
      expect(seen).toStrictEqual(['door rests', 'leads Fox no more', 'play/building', 'may sleep'])
      // The run that is over keeps no seat, and nobody is called away in it.
      expect([waits, keeps.at(-1), isOffered()]).toStrictEqual([['1 Fox,2 Owl away'], '', false])
    })

    await it('says whether friends are in the run, also one whose line is away, and tells when that may be another answer', async () => {
      const { door, friendsIn, pick, comes } = person()
      door.runBegan()
      await pick()
      expect([door.hasFriendsIn, friendsIn.includes(true)]).toStrictEqual([false, false])
      const fox = comes('Fox')
      expect([door.hasFriendsIn, friendsIn.at(-1)]).toStrictEqual([true, true])
      comes('Owl', { seat: 2, isBack: false }).breaks()
      fox.goes()
      // The place of Owl is kept, and the run goes on for them when they are back.
      expect([door.hasFriendsIn, friendsIn.at(-1)]).toStrictEqual([true, true])
      door.runEnded()
      // They wait for the next run now, which is no run to build in.
      expect([door.hasFriendsIn, friendsIn.at(-1)]).toStrictEqual([false, false])
    })

    await it('says that nobody is in any more when the last friend left', async () => {
      const { door, friendsIn, pick, comes } = person()
      door.runBegan()
      await pick()
      comes('Fox').goes()
      expect([door.hasFriendsIn, friendsIn.at(-1)]).toStrictEqual([false, false])
    })

    await it('closes when the run stops and nobody was in', async () => {
      const { door, seen, pick, comes } = person()
      door.runBegan()
      await pick()
      comes('Fox').goes()
      seen.length = 0
      door.runEnded()
      expect(seen).toStrictEqual(['closed'])
    })

    await it('gives nothing of the game away while it is built, and all of it for the next run', async () => {
      const { door, seen, led, waits, pick, comes, isOffered } = person()
      door.runBegan()
      await pick()
      const owl = comes('Owl', { seat: 2, isBack: false })
      const fox = comes('Fox')
      fox.says('game/ask')
      owl.says('game/ask')
      await until(() => seen.filter((what) => what === 'game/offer').length === 2)
      door.runEnded()
      seen.length = 0
      fox.says('game/ask')
      fox.says('game/want')
      await settled()
      expect(seen).toStrictEqual(['play/building', 'play/building'])
      seen.length = led.length = 0
      door.runBegan()
      // Once for the apps and once for the browsers.
      const what = ['door opens again', 'map garden', 'map garden', 'open', 'leads Fox', 'leads Owl', 'awake']
      expect(seen).toStrictEqual(what)
      expect([led, waits.at(-1), isOffered()]).toStrictEqual([
        [
          [1, true],
          [2, true],
        ],
        '',
        true,
      ])
      await until(() => seen.filter((what) => what === 'game/offer').length === 2)
    })

    await it('has the same code and square in the next run, and is not opened anew while somebody waited', async () => {
      const { door, seen, pick, comes, stands } = person()
      door.runBegan()
      await pick()
      const before = stands()
      comes('Fox')
      door.runEnded()
      door.runBegan()
      expect(stands()).toStrictEqual(before)
      seen.length = 0
      await pick()
      expect(seen).toStrictEqual([])
    })

    await it('has everybody be who they were in the next run, whoever is back first', async () => {
      if (!DOM_AVAILABLE) return
      const { engine, data, frame } = await openGame()
      applyGameSystemsSet(data, { ...data.gameSystems, 'game-ui': { enabled: true, config: { players: 4 } } })
      engine.projectChanged()
      await engine.loadMap('room')
      const { door, pick, comes } = person({ plays: engine, isLed: true })
      const begin = () => {
        engine.setRuntimeMode(true)
        door.runBegan()
        frame(2)
      }
      const end = () => {
        engine.setRuntimeMode(false)
        door.runEnded()
        frame(2)
      }
      const asks = (guest: ReturnType<typeof comes>) => {
        guest.says('play/look-on', { plays: true })
        frame(2)
      }
      const who = () =>
        engine.seats.flatMap(({ playerId, source }) => (source.kind === 'line' ? [`${source.name} ${playerId}`] : []))
      begin()
      await pick()
      const fox = comes('Fox', { seat: 1, isBack: false })
      asks(fox)
      const bear = comes('Bear', { seat: 2, isBack: false })
      asks(bear)
      const asBefore = ['Bear player-3', 'Fox player-2']
      expect(who().sort()).toStrictEqual(asBefore)

      end()
      begin()
      asks(bear)
      expect(who()).toStrictEqual(['Bear player-3'])
      asks(fox)
      expect(who().sort()).toStrictEqual(asBefore)

      // Fox gets lost while the game is built, and is back in the middle of the run after it.
      end()
      fox.breaks()
      begin()
      asks(bear)
      expect(who()).toStrictEqual(['Bear player-3'])
      asks(comes('Fox', { seat: 1, isBack: true }))
      expect(who().sort()).toStrictEqual(asBefore)
      await door.close()
      engine.setRuntimeMode(false)
    })

    await it('gives nothing to browsers either: what they had is taken back, and they get the game of the next run', async () => {
      const { door, seen, pick, comes, gives, takenBack } = person()
      door.runBegan()
      await pick()
      comes('Fox')
      expect(takenBack()).toBe(0)
      door.runEnded()
      expect(takenBack()).toBe(1)
      seen.length = 0
      let isAnswered = false
      const asked = gives[0]().catch(() => {
        isAnswered = true
      })
      await settled()
      expect([isAnswered, seen]).toStrictEqual([false, []])
      door.runBegan()
      await asked
      // There is no such game here, but it was looked for once, for everybody.
      expect([isAnswered, seen.filter((what) => what === 'map garden').length]).toStrictEqual([true, 1])
    })

    await it('tells somebody who is back while the game is built as soon as they ask', async () => {
      const { door, seen, led, waits, pick, comes } = person()
      door.runBegan()
      await pick()
      comes('Fox').breaks()
      door.runEnded()
      seen.length = led.length = 0
      const fox = comes('Fox', { seat: 1, isBack: true })
      // Nobody knows yet whether they listen.
      expect([seen, led, waits]).toStrictEqual([[], [], ['1 Fox away', '1 Fox']])
      fox.says('game/ask')
      await settled()
      expect(seen).toStrictEqual(['play/building'])
    })

    await it('lets go of one who waits, also of one who is away, and closes behind the last', async () => {
      const { door, seen, given, waits, pick, comes } = person()
      door.runBegan()
      await pick()
      comes('Fox')
      comes('Owl', { seat: 2, isBack: false }).breaks()
      door.runEnded()
      seen.length = 0
      door.letGo(1)
      await settled()
      expect([seen, waits.at(-1)]).toStrictEqual([['play/sent-away', 'goodbye Fox'], '2 Owl away'])
      door.letGo(2)
      expect([given, seen.at(-1), waits.at(-1)]).toStrictEqual([[1, 2], 'closed', ''])
    })

    await it('closes when the last who waits goes, or is not waited for any longer', async () => {
      const { door, seen, pick, comes, room } = person()
      door.runBegan()
      await pick()
      const fox = comes('Fox')
      door.runEnded()
      fox.breaks()
      expect(seen).not.toContain('closed')
      room()?.onGuests?.([])
      expect(seen).not.toContain('closed')
      fox.goes()
      expect(seen.at(-1)).toBe('closed')
    })

    await it('hears once who cannot come along, and has them wait for the run after', async () => {
      const { door, seen, lost, waits, pick, comes } = person()
      door.runBegan()
      await pick()
      const fox = comes('Fox')
      door.runEnded()
      fox.says('play/cannot')
      expect(lost).toStrictEqual([])
      door.runBegan()
      seen.length = 0
      fox.says('play/cannot')
      fox.says('play/cannot')
      expect([lost, seen, waits.at(-1)]).toStrictEqual([['Fox'], ['leads Fox no more'], ''])
      door.runEnded()
      expect(waits.at(-1)).toBe('1 Fox')
    })

    await it('says why it stays shut', async () => {
      const words = async (what: Parameters<typeof person>[0]) => {
        const { door, seen, pick } = person(what)
        door.runBegan()
        await pick()
        return seen.at(-1)
      }
      expect(await words({ named: false })).toBe('failed: nameless')
      expect(await words({ fails: new Error('no port') })).toBe('failed: other')
      expect(await words({ fails: new JoinError('unsupported') })).toBe('failed: unsupported')
      // Neither a browser nor an app: what an app lacks is what one can do something about.
      expect(await words({ fails: new Error('no port'), reachesApps: false })).toBe('failed: unsupported')
    })
  })
}
