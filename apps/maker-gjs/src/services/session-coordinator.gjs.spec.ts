/** What a person reads while they join. GJS only: the coordinator owns a dialog. */

import { describe, expect, it, on } from '@gjsify/unit'

import type { LanDiscoveryEvent } from './lan-discovery-parse.ts'
import { SessionCoordinator, type SessionCoordinatorContext } from './session-coordinator.ts'
import type { SessionBackend, SessionEnd, SessionService } from './session-service.ts'

const GAME = { name: 'Demo', host: '', address: '10.0.0.7', port: 9999, txt: { room: 'abc', project: 'Demo' } }

/** A window that notes what it is asked to show, on a network where nobody answers. */
function person({ named = true } = {}) {
  const seen: string[] = []
  const buttons: { label: string; press: () => void }[] = []
  const list = new Set<string>()
  let hears: (event: LanDiscoveryEvent) => void = () => {}
  const nobody = async (): Promise<never> => {
    throw new Error('refused')
  }
  const backend: SessionBackend = {
    answerMs: 0,
    startBrowsing: (onEvent) => {
      hears = onEvent
    },
    stopBrowsing() {},
    startHosting: nobody,
    connectLan: nobody,
    connectRelay: nobody,
  }
  const ctx = {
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
    openSharedCopy: async () => false,
    saveOpenGame: () => false,
    addDiscoveredService: ({ name }: { name: string }) => list.add(name),
    removeDiscoveredService: (name: string) => list.delete(name),
    leaveGame: (join: () => Promise<boolean>) => join(),
    setStoreCollabSession() {},
    setConnectionIndicator() {},
    setPresenceSession() {},
  } as unknown as SessionCoordinatorContext
  const sessions = new SessionCoordinator(ctx, backend)
  sessions.start()
  const service = (
    sessions as unknown as { _svc: Pick<SessionService, 'getState'> & { emit(name: string, what: object): void } }
  )._svc
  return { sessions, seen, buttons, service, list, hear: (event: LanDiscoveryEvent) => hears(event) }
}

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

    await describe('a shared game that is over', async () => {
      await it('offers the way back with the same code where the connection broke', async () => {
        const { service, seen, buttons } = person()
        service.emit('sandbox-project-ready', { roomId: 'ukiu8fi3', sandboxProjectPath: '/nowhere/game-project.json' })
        await wait()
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

      await it('tells a host for a moment who left, and until it is read who got lost', async () => {
        const { service, seen } = person()
        service.emit('guest-left', { by: 'peer', peerName: 'Ada' })
        service.emit('guest-left', { by: 'lost', peerName: 'Ben' })
        expect(seen).toStrictEqual(['+ Ada left.', '! The connection to Ben broke. The same code lets them in again.'])
      })
    })
  })
}
