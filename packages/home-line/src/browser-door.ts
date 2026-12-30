import type { BrowserWay } from '@pixelrpg/engine'
import {
  type AtTheDoor,
  type DeviceLine,
  type DoorSign,
  giveGameThere,
  type OpenDoor,
  WireDoor,
} from '@pixelrpg/engine/line'

import { cameraSquare } from './camera-square.ts'
import type { GameFiles } from './game-files.ts'
import { homeAddress } from './home-address.ts'
import { HomeServer, type HomeServerOptions } from './home-server.ts'
import type { ServedFile } from './served-file.ts'

/** Four digits are quickly typed, and it is always the first one unless another app has it. */
const PORTS = [4280, 4281, 4282, 4283, 4284] as const

/** Why nobody can come in with a browser. */
export type NoBrowserWay = 'no-home' | 'failed'

export interface BrowserDoorOptions {
  /** The page of this very app, so that both ends are always of the same version. Read when the door opens. */
  readonly readPage: () => ReadonlyMap<string, ServedFile>
  readonly findAddress?: () => string | null
  readonly ports?: HomeServerOptions['ports']
  readonly lastFilesMs?: number
}

/**
 * The door for whoever has only a browser: this app gives them the page, the
 * game and the line. The server is there while the door is open or somebody is
 * in, and no longer.
 */
export class BrowserDoor {
  private readonly door = new WireDoor()
  private server: HomeServer | null = null
  private isOpen = false
  private problem: NoBrowserWay = 'failed'
  /** Where it was the last time: a page that is still open there finds it again. */
  private lastPort: number | null = null

  constructor(private readonly options: BrowserDoorOptions) {}

  /** What somebody types into their browser, or why that leads nowhere. */
  get way(): { readonly address: string } | { readonly lacks: NoBrowserWay } {
    return this.server ? { address: this.server.address } : { lacks: this.problem }
  }

  /** The same, and the picture that spares them the typing: `code` stands in it, so whoever sees it can knock. */
  wayWith(code: string): BrowserWay | { readonly lacks: NoBrowserWay } {
    const { way } = this
    // In capitals, or the square needs more and so smaller fields. The page takes the code either way.
    return 'lacks' in way ? way : { ...way, square: cameraSquare(`HTTP://${way.address}/${code.toUpperCase()}`) }
  }

  /** For `hostDevices`. */
  readonly open: OpenDoor = Object.assign(
    async (roomId: string, on: AtTheDoor) => {
      this.server ??= this.serve()
      const room = await this.door.open(roomId, on)
      this.isOpen = true
      return {
        close: () => {
          room.close()
          this.isOpen = false
          this.closeWhenEmpty()
        },
      }
    },
    { isWholeLine: true as const },
  )

  /** What the page may say of the game before anybody said Yes, to whoever has the code. */
  tells(sign: () => DoorSign | null): void {
    this.door.sign = sign
  }

  /** Whoever is at the other end of `line` finds the game here, as `game` has it then, once they ask for it. */
  give(line: DeviceLine, game: () => Promise<GameFiles>): void {
    giveGameThere(line, async () => {
      const { projectFile, files } = await game()
      if (!this.server) throw new Error('nobody can ask for it here')
      return `${this.server.share(files)}${projectFile}`
    })
  }

  /** The game is changed now: what was given of it is played no more. */
  takeBack(): void {
    this.server?.takeBack()
  }

  private serve(): HomeServer {
    const { readPage, findAddress = homeAddress, ports = PORTS, lastFilesMs } = this.options
    const address = findAddress()
    this.problem = address === null ? 'no-home' : 'failed'
    if (address === null) throw new Error('this device is in no home network')
    const server = HomeServer.open({
      address,
      ports: this.lastPort === null ? ports : [this.lastPort, ...ports],
      lastFilesMs,
      page: readPage(),
      onWire: (wire, from) => this.door.came(wire, from),
      onWireGone: () => this.closeWhenEmpty(),
    })
    this.lastPort = server.port
    return server
  }

  private closeWhenEmpty(): void {
    if (this.isOpen || !this.server || this.server.wires > 0) return
    this.server.close()
    this.server = null
  }
}
