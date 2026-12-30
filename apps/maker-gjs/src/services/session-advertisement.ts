import { createHash } from 'node:crypto'

import type { SessionAdvertisement } from './lan-discovery.ts'
import type { HostingOptions } from './session-service.ts'

const hashOf = (use: string, roomId: string) => createHash('sha256').update(`pixelrpg-${use}:${roomId}`).digest('hex')

/**
 * What a hidden game is found by. Only a scrap of the hash: enough to tell the
 * few games on a network apart, and shared by millions of codes, so nobody can
 * work back from it to the one.
 */
export function roomKey(roomId: string): string {
  return hashOf('find', roomId).slice(0, 4)
}

/** What a guest shows at the host's door: that they know the code. */
export function roomPass(roomId: string): string {
  return hashOf('pass', roomId)
}

/**
 * What a shared game says about itself on the local network. One that is not
 * `visible` says neither what it is called nor who shares it: it is there for
 * whoever has the code, and in nobody's list.
 */
export function advertisementOf(opts: HostingOptions, port: number, visible: boolean): SessionAdvertisement {
  const kind = opts.kind ?? 'edit'
  if (!visible) {
    const find = roomKey(opts.roomId)
    // Of the port as well: two games with one name would go together when one ends.
    return { name: `pixelrpg-${find}-${port}`, port, txt: { version: '1', kind, find } }
  }
  const name = opts.gameName()
  return {
    name,
    port,
    txt: {
      version: '1',
      kind,
      room: opts.roomId,
      host: opts.hostDisplayName,
      project: name,
      // Of a game that is played only its host knows how many fit in.
      ...(kind === 'edit' ? { peers: '1/2' } : {}),
      started: String(Math.floor(Date.now() / 1000)),
    },
  }
}

/** What keeps a shared game announced: one publisher at a time, told again when there is something new. */
export function announcer(
  opts: HostingOptions,
  port: number,
  publisher: () => { publish(ad: SessionAdvertisement): void; close(): void },
) {
  let current: { close(): void } | null = null
  let shown: { visible: boolean; name: string } | null = null
  const close = () => {
    current?.close()
    current = null
  }
  const setVisible = (visible: boolean) => {
    close()
    const next = publisher()
    const ad = advertisementOf(opts, port, visible)
    next.publish(ad)
    current = next
    shown = { visible, name: ad.name }
  }
  return {
    setVisible,
    /** A hidden game's announcement has no name in it, so there is nothing to change. */
    renamed: () => {
      if (current && shown?.visible && shown.name !== opts.gameName()) setVisible(true)
    },
    close,
  }
}
