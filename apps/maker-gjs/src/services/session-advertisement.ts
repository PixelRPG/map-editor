import { createHash } from 'node:crypto'

import type { SessionAdvertisement } from './lan-discovery.ts'
import type { HostingOptions } from './session-service.ts'

/**
 * What a hidden game is found by. The code itself stays off the network:
 * nobody can read it there and come in without having been told.
 */
export function roomKey(roomId: string): string {
  return createHash('sha256').update(`pixelrpg-room:${roomId}`).digest('hex').slice(0, 32)
}

/**
 * What a shared game says about itself on the local network. One that is not
 * `visible` says neither what it is called nor who shares it: it is there for
 * whoever has the code, and in nobody's list.
 */
export function advertisementOf(opts: HostingOptions, port: number, visible: boolean): SessionAdvertisement {
  if (!visible) {
    const find = roomKey(opts.roomId)
    return { name: `pixelrpg-${find.slice(0, 12)}`, port, txt: { version: '1', kind: 'edit', find } }
  }
  return {
    name: opts.sessionName,
    port,
    txt: {
      version: '1',
      kind: 'edit',
      room: opts.roomId,
      host: opts.hostDisplayName,
      project: opts.projectName,
      peers: '1/2',
      started: String(Math.floor(Date.now() / 1000)),
    },
  }
}
