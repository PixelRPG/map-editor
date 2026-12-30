import { describe, expect, it } from '@gjsify/unit'
import { JoinError, type LineWay, makeTransportPair, type SignallingTransport } from '@pixelrpg/engine'

import { homeDoor, wayHome } from './home-door.ts'
import type { HostingOptions } from './session-service.ts'

export default async () => {
  await describe('the door of a game that is played, in the same network', async () => {
    await it('is announced as one to play, under the code of the room, until it is closed', async () => {
      const hosted: HostingOptions[] = []
      const came: Array<[LineWay, string | undefined]> = []
      let knock: (transport: SignallingTransport, from?: string) => void = () => {}
      let closed = 0
      const door = homeDoor(
        {
          startHosting: async (opts) => {
            hosted.push(opts)
            return {
              port: 4711,
              onPeerConnected: (cb) => {
                knock = cb
              },
              setVisible: () => {},
              renamed: () => {},
              close: async () => void closed++,
            }
          },
        },
        { gameName: () => 'Meadow', hostDisplayName: 'Mia', publishLocally: false },
      )
      const reachable: boolean[] = []
      const open = await door('ukiu8fi3', {
        onPeerConnected: (transport, from) => came.push([transport, from]),
        onReachable: (is) => reachable.push(is),
      })
      const [{ roomId, kind, hostDisplayName, publishLocally }] = hosted
      expect([roomId, kind, hostDisplayName, publishLocally]).toStrictEqual(['ukiu8fi3', 'play', 'Mia', false])
      const { hostTransport } = makeTransportPair()
      knock(hostTransport, '10.0.0.2')
      expect(came.length === 1 && came[0][0] === hostTransport && came[0][1]).toBe('10.0.0.2')
      open.close()
      expect([reachable, closed]).toStrictEqual([[true], 1])
    })

    await it('is in the list again after a rest only where it was in it before', async () => {
      const shownAfter = async (publishLocally: boolean) => {
        const shown: boolean[] = []
        const handle = { port: 4711, onPeerConnected: () => {}, renamed: () => {}, close: async () => {} }
        const startHosting = async () => ({ ...handle, setVisible: (is: boolean) => void shown.push(is) })
        const door = homeDoor({ startHosting }, { gameName: () => 'Meadow', hostDisplayName: 'Mia', publishLocally })
        const open = await door('ukiu8fi3', { onPeerConnected: () => {} })
        open.rest?.(true)
        open.rest?.(false)
        return shown
      }
      expect(await shownAfter(true)).toStrictEqual([false, true])
      expect(await shownAfter(false)).toStrictEqual([false, false])
    })

    await it('the guest dials the device that was found, and hears when nobody is there', async () => {
      const { joinerTransport } = makeTransportPair()
      const dialled: unknown[] = []
      const service = { address: '10.0.0.7', port: 4711 }
      const connectLan = async (...to: unknown[]) => {
        dialled.push(to)
        return joinerTransport
      }
      const way = wayHome({ connectLan }, service)
      expect((await way('ukiu8fi3')) === joinerTransport).toBe(true)
      expect(dialled).toStrictEqual([['10.0.0.7', 4711, 'ukiu8fi3']])
      const nobody = wayHome({ connectLan: () => Promise.reject(new Error('refused')) }, service)
      const problem = await nobody('ukiu8fi3').catch((error: unknown) => error instanceof JoinError && error.problem)
      expect(problem).toBe('not-found')
    })
  })
}
