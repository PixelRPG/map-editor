import { type DoorTo, JoinError, type OpenDoor } from '@pixelrpg/engine'

import type { DiscoveredService } from './lan-discovery-parse.ts'
import type { HostingOptions, SessionBackend } from './session-service.ts'

/**
 * The door of a game that is played, for devices in the same network: the way
 * two apps find each other to build, announced as `play`. It opens and closes
 * with the room of `hostDevices`, and only as long is the game on the network.
 */
export function homeDoor(
  backend: Pick<SessionBackend, 'startHosting'>,
  who: Pick<HostingOptions, 'gameName' | 'hostDisplayName' | 'publishLocally'>,
): OpenDoor {
  return async (roomId, { onPeerConnected, onReachable }) => {
    const handle = await backend.startHosting({ ...who, roomId, kind: 'play' })
    handle.onPeerConnected(onPeerConnected)
    onReachable?.(true)
    return {
      close: () => void handle.close(),
      rest: (isResting) => handle.setVisible(!isResting && (who.publishLocally ?? true)),
    }
  }
}

/** The guest's way to it. */
export function wayHome(
  backend: Pick<SessionBackend, 'connectLan'>,
  { address, port }: Pick<DiscoveredService, 'address' | 'port'>,
): DoorTo {
  return (roomId) =>
    backend.connectLan(address, port, roomId).catch((err: unknown) => {
      throw new JoinError('not-found', err)
    })
}
