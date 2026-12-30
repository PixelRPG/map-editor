/** The leader's end of a run on several devices. GJS only: the door says its words in the language of the app. */

import { describe, expect, it } from '@gjsify/unit'
import {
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
  reachesApps = true,
} = {}) {
  const seen: string[] = []
  const led: unknown[] = []
  const given: number[] = []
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
    doorKeeps: (guests: readonly GuestSeat[]) => seen.push(`keeps ${guests.map(({ seat }) => seat).join()}`),
    lead: (_line: DeviceLine, options?: Parameters<Engine['together']['lead']>[1]) => {
      seen.push(`leads ${options?.name}`)
      led.push([options?.place, options?.isBack])
      sentAway = options?.onSentAway ?? sentAway
      return () => {}
    },
  }
  let sentAway = () => {}
  let stands: DoorNow | null = null
  const ctx = {
    engine: () => ({ together, releaseMap: (id: string) => (plays ? plays.releaseMap(id) : seen.push(`map ${id}`)) }),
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
  } as unknown as RunDoorContext
  const gives: Array<() => Promise<unknown>> = []
  const browsers = {
    open: async () => Promise.reject(new Error('unused')),
    way: { address: '192.168.0.2:4280' },
    wayWith: (code: string) => ({ address: '192.168.0.2:4280', square: [code] }),
    give: (_line: DeviceLine, game: () => Promise<unknown>) => gives.push(game),
  } as unknown as ConstructorParameters<typeof RunDoor>[1]
  const backend = { startHosting: async () => Promise.reject(new Error('unused')) }
  const open = async (options: HostDevicesOptions) => {
    room = options
    await opened?.promise
    if (fails) throw fails
    return {
      code: 'k7m2p9qr',
      guests: [],
      giveUp: (seat: number) => given.push(seat),
      close: () => seen.push('closed'),
    } as unknown as DeviceRoom
  }
  const door = new RunDoor(ctx, browsers, backend, open, () => reachesApps)
  return {
    door,
    seen,
    led,
    given,
    gives,
    stands: () => stands,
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
      const events = new LineEvents<{ message: unknown; ended: unknown }>()
      const line = {
        events,
        otherName: name,
        send: ({ kind }: { kind: string }) => seen.push(kind),
        leave: async () => {
          seen.push(`goodbye ${name}`)
          events.emit('ended', { by: 'me' })
        },
      } as unknown as DeviceLine
      room?.onDevice(line, guest)
      return {
        goes: () => events.emit('ended', { by: 'peer' }),
        says: (kind: string) => events.emit('message', { kind, payload: {} }),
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
      await door.runEnded()
      expect([isOffered(), seen]).toStrictEqual([false, []])
    })

    await it('opens with the name of the person here, and says the code', async () => {
      const { door, seen, pick, room } = person()
      door.runBegan()
      await pick()
      expect(seen).toStrictEqual(['opening', 'map garden', 'open'])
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
      await door.runEnded()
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
      comes(null)
      fox.goes()
      expect(seen).toStrictEqual(['awake', 'leads Fox', 'awake', 'leads null'])
      sendAway()
      expect(seen.slice(4)).toStrictEqual(['goodbye null', 'may sleep'])
    })

    await it('has the seat of the run wait as long as the one at the door, and gives both up together', async () => {
      const { door, seen, led, given, pick, comes, room, sendAway } = person()
      door.runBegan()
      await pick()
      comes('Fox', { seat: 2, isBack: false })
      comes('Fox', { seat: 2, isBack: true })
      expect(led).toStrictEqual([
        [2, false],
        [2, true],
      ])
      room()?.onGuests?.([{ seat: 2, isHere: false }])
      expect(seen.at(-1)).toBe('keeps 2')
      sendAway()
      expect(given).toStrictEqual([2])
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

    await it('says goodbye to everybody when the run stops', async () => {
      const { door, seen, pick, comes } = person()
      door.runBegan()
      await pick()
      comes('Fox')
      seen.length = 0
      await door.runEnded()
      expect(seen).toStrictEqual(['closed', 'goodbye Fox', 'may sleep'])
    })

    await it('that opens after the run has stopped is closed again', async () => {
      const { door, seen, pick, slow } = person()
      const go = slow()
      door.runBegan()
      await pick()
      await door.runEnded()
      go()
      await settled()
      expect(seen).toStrictEqual(['opening', 'closed'])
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
