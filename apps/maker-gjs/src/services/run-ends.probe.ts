/**
 * Both ends of a run nearby, for a window that a script drives
 * (`scripts/browser/run-window.mjs`, `lead-home.mjs`, `game-peer.mjs`). Scripts
 * are not type-checked, so the door and the guest are made here: whatever they
 * come to need is missed by the ordinary check, and not first at night.
 */
import type { GameProjectResource, hostDevices } from '@pixelrpg/engine'
import { BrowserDoor, type BrowserDoorOptions, RunDoor, type RunDoorContext } from '@pixelrpg/home-line'

import { homeDoor } from './home-door.ts'
import { connectLanJoinerTransport, startLanHostServer } from './lan-signalling.ts'
import { gameForBrowsers, sourceOf } from './open-game.ts'
import { PlayedGames } from './played-games.ts'
import { type KeptPlace, type PlaceStore, RunGuest, type RunGuestContext } from './run-guest.ts'
import { roomPass } from './session-advertisement.ts'
import { doorShutSentence } from './session-sentences.ts'
import type { HostingHandle, SessionBackend } from './session-service.ts'

type Guest = Parameters<Parameters<HostingHandle['onPeerConnected']>[0]>

/** The maker's `LanSessionBackend` without Avahi: a test says nothing on the network of whoever runs it. */
export class QuietHome implements Pick<SessionBackend, 'startHosting' | 'connectLan'> {
  /** There once it hosts. */
  port = 0

  constructor(private readonly address: string) {}

  async startHosting({ roomId }: { readonly roomId: string }): Promise<HostingHandle> {
    const heard: ((...guest: Guest) => void)[] = []
    const server = await startLanHostServer({
      port: 0,
      host: this.address,
      pass: roomPass(roomId),
      onPeerConnected: (...guest: Guest) => {
        for (const hear of heard) hear(...guest)
      },
    })
    this.port = server.address.port
    return {
      port: this.port,
      onPeerConnected: (hear) => void heard.push(hear),
      close: () => server.close(),
      // Nobody is told of it, so there is nothing to change.
      setVisible: () => {},
      renamed: () => {},
    }
  }

  connectLan(host: string, port: number, roomId: string) {
    return connectLanJoinerTransport(host, port, undefined, roomPass(roomId))
  }
}

export interface DrivenLeader {
  readonly engine: RunDoorContext['engine']
  readonly project: () => GameProjectResource
  readonly name: string
  /** Where the door for browsers listens. */
  readonly address: string
  /** What a browser gets; left out, there is no page. */
  readonly readPage?: BrowserDoorOptions['readPage']
  /** For apps; left out, none comes in. */
  readonly home?: Pick<SessionBackend, 'startHosting'>
  readonly open?: typeof hostDevices
}

/** The door of a run as the window makes it, for somebody who has a name already. */
export function drivenDoor({ engine, project, name, address, readPage, home, open }: DrivenLeader): RunDoor {
  const nearby = home ?? { startHosting: () => Promise.reject(new Error('no app comes in here')) }
  return new RunDoor(
    {
      engine,
      project,
      sourceOf,
      gameForBrowsers,
      gameName: () => project().data.name,
      displayName: () => name,
      askName: async () => true,
      isVisibleNearby: () => false,
      keepAwake: () => {},
      waiting: () => {},
      cannotCome: () => {},
      shutWords: doorShutSentence,
      keeper: { keep: () => {}, forget: async () => {}, breakOff: async () => {} },
    },
    new BrowserDoor({ readPage: readPage ?? (() => new Map()), findAddress: () => address }),
    (run) => homeDoor(nearby, run),
    open,
  )
}

export interface DrivenGuest extends Pick<RunGuestContext, 'open' | 'show'> {
  readonly name: string
}

/** Whoever goes into a run. Their place is kept as long as the process lives. */
export function drivenGuest({ name, open, show }: DrivenGuest): RunGuest {
  return new RunGuest({ displayName: () => name, open, show, keepAwake: () => {} }, new PlayedGames(), placeInMemory())
}

function placeInMemory(): PlaceStore {
  let place: KeptPlace | null = null
  return {
    get: () => place,
    keep: (now) => {
      place = now
    },
    forget: () => {
      place = null
    },
  }
}
