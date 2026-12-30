/** The leader's end of a run on several devices. GJS only: the door says its words in the language of the app. */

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
} from '@pixelrpg/engine'
import { DOM_AVAILABLE, open as openGame } from '@pixelrpg/engine/played-project'
import { until } from '@pixelrpg/engine/until'

import { RunDoor, type RunDoorContext } from './run-door.ts'

/** What the engine has to let somebody go on with the run on another map; no door does it yet. */
interface Elsewhere {
  playElsewhere(mapId: string, playerIds: string[], at: { tileX: number; tileY: number }): Promise<boolean>
  mapElsewhere(mapId: string): MapScene | undefined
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
    expects: () => {},
    playerAt: () => null,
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
  let sentAway = () => {}
  let stands: DoorNow | null = null
  const ctx = {
    engine: () => ({
      together: isLed && plays ? withRun(plays.together) : together,
      releaseMap: (id: string) => (plays ? plays.releaseMap(id) : seen.push(`map ${id}`)),
    }),
    project: () =>
      ({
        path: '/nowhere/game-project.json',
        data: { maps: plays?.gameProjectResource?.data.maps ?? [{ id: 'garden' }] },
      }) as unknown as GameProjectResource,
    gameName: () => 'Garden',
    displayName: () => 'Mia',
    askName: async () => named,
    isVisibleNearby: () => true,
    keepAwake: (isNeeded: boolean) => seen.push(isNeeded ? 'awake' : 'may sleep'),
    waiting: (players) => {
      const now = players.map(({ seat, name, isHere }) => `${seat} ${name}${isHere ? '' : ' away'}`).join()
      if (now !== (waits.at(-1) ?? '')) waits.push(now)
    },
    cannotCome: (name) => lost.push(name),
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
  const backend = { startHosting: async () => Promise.reject(new Error('unused')) }
  const open = async (options: HostDevicesOptions) => {
    room = options
    await opened?.promise
    if (fails) throw fails
    return {
      code: 'k7m2p9qr',
      get guests() {
        return atDoor
      },
      giveUp: (seat: number) => {
        given.push(seat)
        nowAtDoor(atDoor.filter((one) => one.seat !== seat || one.isHere))
      },
      rest: (isResting: boolean) => seen.push(isResting ? 'door rests' : 'door opens again'),
      close: () => seen.push('closed'),
    } as unknown as DeviceRoom
  }
  const door = new RunDoor(ctx, browsers, backend, open, () => reachesApps)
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
      expect(await words({ named: false })).toBe('failed: First you need a name. Go back and try again.')
      expect(await words({ fails: new Error('no port') })).toBe('failed: That did not work. Go back and try again.')
      expect(await words({ fails: new JoinError('unsupported') })).toContain('GStreamer')
      // Neither a browser nor an app: what an app lacks is what one can do something about.
      expect(await words({ fails: new Error('no port'), reachesApps: false })).toContain('cannot connect')
    })
  })
}
