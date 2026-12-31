/** What a person reads while they join. GJS only: the coordinator owns a dialog. */

import { describe, expect, it, on } from '@gjsify/unit'

import GLib from '@girs/glib-2.0'
import { JoinError } from '@pixelrpg/engine'

import type { LanDiscoveryEvent } from './lan-discovery-parse.ts'
import type { RunTarget } from './run-guest.ts'
import { roomKey } from './session-advertisement.ts'
import { SessionCoordinator, type SessionCoordinatorContext } from './session-coordinator.ts'
import type { SessionBackend, SessionEnd, SessionService } from './session-service.ts'
import type { SharedCopies } from './shared-copies.ts'
import { SharingCodes } from './sharing-codes.ts'
import type { WayBack } from './way-back.ts'

/** The project file of a friend's game on this computer. */
const COPY = '/shared/demo/game-project.json'
const GAME = { name: 'Demo', host: '', address: '10.0.0.7', port: 9999, txt: { room: 'abc', project: 'Demo' } }

/** A window that notes what it is asked to show, on a network where nobody answers. */
function person({
  named = true,
  open = null as string | null,
  opens = false,
  stores = true,
  disk = '',
  map = null as string | null,
  own = true,
  /** GStreamer has no part for a line to another device. */
  lacks = false,
  otherVersion = false,
} = {}) {
  const seen: string[] = []
  const buttons: { label: string; press: () => void }[] = []
  const list = new Set<string>()
  /** The codes this person shared with. */
  const codes: string[] = []
  const targets: RunTarget[] = []
  let isLooking = false
  let hears: (event: LanDiscoveryEvent) => void = () => {}
  const nobody = async (): Promise<never> => {
    throw new Error('refused')
  }
  const backend: SessionBackend = {
    answerMs: 0,
    startBrowsing: (onEvent) => {
      hears = onEvent
      isLooking = true
    },
    stopBrowsing: () => {
      isLooking = false
    },
    startHosting: async ({ roomId }) => {
      codes.push(roomId)
      return { port: 1, onPeerConnected() {}, setVisible() {}, renamed() {}, close: async () => {} }
    },
    connectLan: nobody,
    connectRelay: () => (otherVersion ? Promise.reject(new JoinError('other-version')) : nobody()),
    checkSupport: () => {
      if (lacks) throw new JoinError('unsupported')
    },
  }
  const ctx = {
    getProjectPath: () => open,
    getProjectName: () => 'Demo',
    getEngine: () => null,
    isEngineComing: () => false,
    askName: async () => named,
    gameShared: () => {},
    getIdentity: () => ({ setPeerId() {}, connect() {}, displayName: 'Tom', colour: '#3584e4' }),
    showToast: (message: string) => {
      seen.push(`+ ${message}`)
      return () => void seen.push(`- ${message}`)
    },
    showNotice: (message: string, button?: { label: string; press: () => void }) => {
      seen.push(`! ${message}`)
      if (button) buttons.push(button)
    },
    showGameNotice: (message: string, button: { label: string; press: () => void }) => {
      seen.push(`! ${message}`)
      buttons.push(button)
    },
    getParticipants: () => [
      { peerId: 'ai', name: 'AI', isAI: true },
      { peerId: 'ben', name: 'Ben', isAI: false },
    ],
    openSharedCopy: async () => opens,
    getMapInView: () => map,
    showMap: (id: string) => {
      const isThere = id === 'cave'
      if (isThere) seen.push(`on ${id}`)
      return isThere
    },
    saveOpenGame: () => false,
    playAlong: async (target: RunTarget) => {
      targets.push(target)
      seen.push(`plays ${target.code} of ${target.who}`)
      return true
    },
    storeEdits: () => stores,
    addDiscoveredService: ({ name }: { name: string }) => list.add(name),
    removeDiscoveredService: (name: string) => list.delete(name),
    leaveGame: (join: () => Promise<boolean>) => join(),
    setStoreCollabSession() {},
    setConnectionIndicator() {},
    setPresenceSession() {},
    showWayBack: (back: WayBack | null) => seen.push(back ? `~ ${back.who}` : '~'),
  } as unknown as SessionCoordinatorContext
  const root = disk || GLib.dir_make_tmp('pixelrpg-session-XXXXXX')
  const copies = {
    wayBack: (path: string) =>
      path === COPY ? { code: 'ukiu8fi3', who: 'Ada', game: 'Demo', alone: seen.includes('alone') } : null,
    goAlone: () => seen.push('alone'),
    settle: () => ({ gone: [], own: own ? { path: COPY, name: 'Demo', version: 1 } : null }),
    joined() {},
    sameAsHostNow: async (path: string) => seen.push(`= ${path}`),
  } as unknown as SharedCopies
  const sessions = new SessionCoordinator(ctx, backend, copies, new SharingCodes(() => `${root}/codes.json`))
  sessions.start()
  const service = (
    sessions as unknown as { _svc: Pick<SessionService, 'getState'> & { emit(name: string, what: object): void } }
  )._svc
  const hear = (event: LanDiscoveryEvent) => hears(event)
  return { root, sessions, seen, targets, looks: () => isLooking, buttons, codes, service, list, hear }
}

/** What “Stop sharing” in Together does. */
const stopSharing = (sessions: SessionCoordinator) =>
  (sessions as unknown as { _together: { _stopShare(): Promise<void> } })._together._stopShare()
const wait = () => new Promise((resolve) => setTimeout(resolve, 20))

export default async () => {
  await on('Gjs', async () => {
    await describe('joining a game nobody shares', async () => {
      await it('takes the hopeful words down before it says that nobody is there', async () => {
        const { sessions, seen } = person()
        expect(await sessions.joinByRoomId('ukiu8fi3')).toBe(false)
        expect(seen).toStrictEqual([
          '+ Joining…',
          '- Joining…',
          '! No game found with this code. Are you on the same network?',
        ])
      })

      await it('leaves the way there to Together where that is open: a message would cover its Cancel', async () => {
        const { sessions, seen } = person()
        Object.defineProperty((sessions as unknown as { _together: object })._together, 'isOpen', { value: true })
        await sessions.joinByRoomId('ukiu8fi3')
        expect(seen).toStrictEqual(['! No game found with this code. Are you on the same network?'])
      })

      await it('knocks nowhere before the person said what to call them', async () => {
        const { sessions, seen } = person({ named: false })
        expect(await sessions.joinByRoomId('ukiu8fi3')).toBe(false)
        expect(seen).toStrictEqual([])
      })

      await it('says so and takes it out of the list', async () => {
        const { sessions, seen, list, hear } = person()
        sessions.setBrowsing(true)
        hear({ kind: 'resolved', service: GAME })
        expect([...list]).toStrictEqual(['Demo'])
        await sessions.joinLan(GAME)
        expect(seen[seen.length - 1]).toBe('! This game is not shared any more.')
        expect([...list]).toStrictEqual([])
      })
    })

    await describe('a game that somebody plays', async () => {
      const PLAYED = { ...GAME, txt: { room: 'k7m2p9qr', project: 'Demo', host: 'Mia', kind: 'play' } }

      await it('is in the list, and a press plays along instead of building', async () => {
        const { sessions, seen, list, hear } = person()
        sessions.setBrowsing(true)
        hear({ kind: 'resolved', service: PLAYED })
        expect([...list]).toStrictEqual(['Demo'])
        expect(await sessions.joinLan(PLAYED)).toBe(true)
        expect(seen).toStrictEqual(['plays k7m2p9qr of Mia'])
      })

      await it('is found by its code, however that is written', async () => {
        const { sessions, seen, hear } = person()
        sessions.setBrowsing(true)
        hear({ kind: 'resolved', service: PLAYED })
        expect(await sessions.joinByRoomId('K7M2P9QR')).toBe(true)
        expect(seen.at(-1)).toBe('plays k7m2p9qr of Mia')
        expect(seen.some((line) => line.startsWith('!'))).toBe(false)
      })

      await it('is found by its code, too, when it is not listed', async () => {
        const { sessions, seen, hear } = person()
        sessions.setBrowsing(true)
        hear({ kind: 'resolved', service: { ...PLAYED, txt: { kind: 'play', find: roomKey('k7m2p9qr') } } })
        expect(await sessions.joinByRoomId('K7M2P9QR')).toBe(true)
        expect(seen.at(-1)).toBe('plays k7m2p9qr of null')
      })

      await it('is looked for on the network as long as somebody searches it, and not longer', async () => {
        const { sessions, targets, hear, looks } = person()
        sessions.setBrowsing(true)
        hear({ kind: 'resolved', service: PLAYED })
        await sessions.joinLan(PLAYED)
        // The start page is gone, and nobody looks any more.
        sessions.setBrowsing(false)
        expect(looks()).toBe(false)
        const search = targets[0].search()
        expect([looks(), search.door()]).toStrictEqual([true, null])
        hear({ kind: 'resolved', service: { ...PLAYED, address: '10.0.0.9' } })
        expect(search.door()).not.toBe(null)
        search.stop()
        expect(looks()).toBe(false)
      })

      await it('is found again by whoever has a place in it and only knows its code', async () => {
        const { sessions, hear } = person()
        const target = sessions.runOf({ code: 'k7m2p9qr', who: 'Mia' })
        expect([
          target.code,
          target.who,
          await target.door('k7m2p9qr').catch((err: JoinError) => err.problem),
        ]).toStrictEqual(['k7m2p9qr', 'Mia', 'not-found'])
        const search = target.search()
        expect(search.door()).toBe(null)
        hear({ kind: 'resolved', service: { ...PLAYED, txt: { kind: 'play', find: roomKey('k7m2p9qr') } } })
        expect(search.door()).not.toBe(null)
        search.stop()
      })

      await it('is not knocked at before the person said what to call them', async () => {
        const { sessions, seen } = person({ named: false })
        expect(await sessions.joinLan(PLAYED)).toBe(false)
        expect(seen).toStrictEqual([])
      })
    })

    await describe('a device that cannot open a line', async () => {
      const SENTENCE =
        '! This device cannot connect to others. Ask somebody who knows their way around it.\n(For them: “webrtc” or “nice” is missing in GStreamer.)'

      await it('says what is missing to whoever joins', async () => {
        const { sessions, seen } = person({ lacks: true })
        expect(await sessions.joinByRoomId('ukiu8fi3')).toBe(false)
        expect(seen).toStrictEqual(['+ Joining…', '- Joining…', SENTENCE])
      })

      await it('says it to whoever shares, and not behind Together', async () => {
        const { sessions, seen, codes } = person({ lacks: true })
        const together = (sessions as unknown as { _together: { close(): void; share(): Promise<boolean> } })._together
        together.close = () => void seen.push('Together closes')
        expect(await together.share()).toBe(false)
        expect(seen).toStrictEqual(['Together closes', SENTENCE])
        expect(codes).toStrictEqual([])
      })
    })

    await describe('two people with different versions of the app', async () => {
      await it('tells whoever joins what to do', async () => {
        const { sessions, seen } = person({ otherVersion: true })
        expect(await sessions.joinByRoomId('ukiu8fi3')).toBe(false)
        expect(seen[seen.length - 1]).toBe('! Your two Makers do not match. Update both of them, then try again.')
      })

      await it('tells whoever shares, too, and not where it failed for another reason', async () => {
        const { service, seen } = person()
        service.emit('guest-failed', { problem: 'other-version' })
        service.emit('guest-failed', { problem: 'failed' })
        expect(seen).toStrictEqual([
          '! Somebody wanted to join, but your two Makers do not match. Update both of them, then try again.',
          '! Somebody could not get into your game. Try it once more.',
        ])
      })
    })

    await describe('a guest who is in again', async () => {
      await it('sees the game and not Together, and reads that their own version stays', async () => {
        const { sessions, service, seen } = person({ opens: true })
        const together = (sessions as unknown as { _together: { close(): void } })._together
        together.close = () => void seen.push('Together closes')
        Object.assign(service, { copyOpened: () => true })
        service.emit('sandbox-project-ready', { sandboxProjectPath: COPY })
        await wait()
        expect(seen).toStrictEqual([
          'Together closes',
          '! You are in! Your own version stays: “Demo (your version)”. You find it on the start page.',
        ])
      })
    })

    await describe('a guest who goes back after a break', async () => {
      const goesBack = async (map: string | null, own = false) => {
        const one = person({ open: COPY, opens: true, map, own })
        const joining = Promise.withResolvers<void>()
        Object.assign(one.service, { copyOpened: () => true, joinByRoomId: () => joining.promise })
        one.sessions.gameChanged()
        one.sessions.goBack()
        await wait()
        one.service.emit('sandbox-project-ready', { sandboxProjectPath: COPY })
        joining.resolve()
        await wait()
        return one.seen.filter((words) => /^(on|!)/.test(words))
      }

      await it('is on the map they were on', async () => {
        expect(await goesBack('cave')).toStrictEqual(['on cave', '! You are building with Ada again.'])
        expect(await goesBack('cave', true)).toStrictEqual([
          'on cave',
          '! You are in! Your own version stays: “Demo (your version)”. You find it on the start page.',
        ])
      })

      await it('is asked to open one where theirs is gone, or none was open', async () => {
        for (const map of ['gone', null])
          expect(await goesBack(map)).toStrictEqual(['! You are in! Open a map and build together.'])
      })
    })

    await describe('a guest whose game is another one than the host’s', async () => {
      await it('gets it anew with one press', async () => {
        const { sessions, service, seen } = person({ open: COPY })
        Object.assign(service, {
          leaveSession: async () => {
            seen.push('leaves')
            service.emit('session-ended', { role: 'joiner', by: 'me', peerName: 'Ada' })
          },
        })
        sessions.gameChanged()
        await sessions.getAnew()
        await wait()
        const said = seen.filter((words) => /^(leaves|[+!])/.test(words))
        // Nothing in between: “You left” would be wrong for somebody who is on the way in.
        expect(said.slice(0, 2)).toStrictEqual(['leaves', '+ Joining…'])
      })
    })

    await describe('the copy of a guest', async () => {
      await it('counts as the host’s game each time both have the same, once it is on disk', async () => {
        for (const stores of [true, false]) {
          const { service, seen } = person({ opens: true, stores })
          const inStep = () => (service.emit as (name: string) => void)('in-step')
          inStep()
          service.emit('sandbox-project-ready', { sandboxProjectPath: COPY })
          await wait()
          expect(seen).toStrictEqual([])
          inStep()
          expect(seen).toStrictEqual(stores ? [`= ${COPY}`] : [])
        }
      })
    })

    await describe('a shared game that is over', async () => {
      await it('offers the way back with the same code where the connection broke', async () => {
        const { sessions, service, seen, buttons } = person({ open: COPY })
        sessions.gameChanged()
        const ends = (by: SessionEnd['by'], role: SessionEnd['role'] = 'joiner') =>
          service.emit('session-ended', { role, by, peerName: 'Ada' })
        ends('me')
        ends('peer')
        ends('lost', 'host')
        expect(buttons).toStrictEqual([])
        ends('lost')
        expect(buttons.map(({ label }) => label)).toStrictEqual(['Join again'])
        buttons[0].press()
        await wait()
        expect(seen).toContain('+ Joining…')
        ends('slow')
        expect(buttons.map(({ label }) => label)).toStrictEqual(['Join again', 'Join again'])
      })

      await it('keeps the way back in sight, and says when the friend shares again', async () => {
        const { sessions, seen, hear } = person({ open: COPY })
        sessions.gameChanged()
        expect(seen).toStrictEqual(['~ Ada'])
        hear({ kind: 'resolved', service: { ...GAME, txt: { room: 'other', project: 'Demo', host: 'Ada' } } })
        await wait()
        expect(seen).toStrictEqual(['~ Ada', '! Ada is sharing “Demo” again.'])
      })

      await it('does not take a game that the friend only plays for one to build in', async () => {
        const { sessions, seen, hear } = person({ open: COPY })
        sessions.gameChanged()
        hear({
          kind: 'resolved',
          service: { ...GAME, txt: { room: 'k7m2p9qr', project: 'Demo', host: 'Ada', kind: 'play' } },
        })
        await wait()
        expect(seen).toStrictEqual(['~ Ada'])
      })

      await it('says whose game it is that nobody shares now', async () => {
        const { service, sessions, seen, buttons } = person({ open: COPY })
        sessions.gameChanged()
        service.emit('session-ended', { role: 'joiner', by: 'lost', peerName: 'Ada' })
        buttons[0].press()
        await wait()
        expect(seen).toContain('! Ada is not sharing this game right now. Are you in the same Wi-Fi?')
        // Out again, so the way back is in sight again.
        expect(seen.filter((words) => words.startsWith('~'))).toStrictEqual(['~ Ada', '~', '~ Ada'])
      })

      await it('lets friends in with the same code again until somebody stops sharing', async () => {
        const { sessions, codes } = person({ open: `${GLib.get_tmp_dir()}/game-project.json` })
        await sessions.startHosting()
        await sessions.leave()
        await sessions.startHosting()
        expect(codes[1]).toBe(codes[0])
        await stopSharing(sessions)
        await sessions.startHosting()
        expect(codes[2]).not.toBe(codes[0])
      })

      await it('tells a host who opens the game again after a crash who was in it, once', async () => {
        const open = `${GLib.dir_make_tmp('pixelrpg-game-XXXXXX')}/game-project.json`
        const play = async (disk = '') => {
          const host = person({ open, disk })
          await host.sessions.startHosting()
          Object.assign(host.service, {
            getState: () => ({ kind: 'connected', role: 'host', collab: { setEngine() {} } }),
          })
          host.sessions.refreshTogether()
          return host
        }
        const start = (disk: string) => {
          const again = person({ open, disk })
          again.sessions.gameChanged()
          return again
        }
        const { root } = await play()
        const { seen, buttons, codes } = start(root)
        expect(seen).toStrictEqual(['! You were building here with Ben.'])
        expect(start(root).seen).toStrictEqual([])
        expect(buttons.map(({ label }) => label)).toStrictEqual(['Share again'])
        buttons[0].press()
        await wait()
        expect(codes.length).toBe(1)
        expect(seen[1]).toBe('+ You are sharing again.')

        // Ben left by himself.
        const { service } = await play(root)
        service.emit('session-ended', { role: 'host', by: 'peer', peerName: 'Ben', goesOn: true })
        expect(start(root).seen).toStrictEqual([])
        // The line broke first: he wants to come back.
        const { service: lost } = await play(root)
        lost.emit('session-ended', { role: 'host', by: 'lost', peerName: 'Ben', goesOn: true })
        expect(start(root).seen).toStrictEqual(['! You were building here with Ben.'])
        // Nobody is to come any more.
        await stopSharing((await play(root)).sessions)
        expect(start(root).seen).toStrictEqual([])
      })

      await it('tells a host for a moment who left, and until it is read who got lost', async () => {
        const { service, seen } = person()
        service.emit('guest-left', { by: 'peer', peerName: 'Ada' })
        service.emit('guest-left', { by: 'lost', peerName: 'Ben' })
        expect(seen).toStrictEqual(['+ Ada left.', '! The connection to Ben broke. The same code lets them in again.'])
      })
    })
  })
}
