import {
  type DeviceLine,
  type DeviceRoom,
  type Engine,
  type GameProjectResource,
  hostDevices,
  JoinError,
} from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { scopedLogger } from './collab-log.ts'
import { GameGiver, sourceOf } from './game-over-line.ts'
import { homeDoor } from './home-door.ts'
import { LanSessionBackend } from './lan-session-backend.ts'
import { cannotConnectSentence } from './session-sentences.ts'
import type { SessionBackend } from './session-service.ts'

const log = scopedLogger('run-door')

/** So many can have a device of their own: a game is for four at the most. */
const MAX_DEVICES = 3

/** What a run needs of the window to let other devices in. */
export interface RunDoorContext {
  engine(): Pick<Engine, 'together' | 'releaseMap'> | null
  project(): GameProjectResource | null
  gameName(): string
  /** What the person here is called. */
  displayName(): string
  /** Ask for it, the first time only. `false`: they went back. */
  askName(): Promise<boolean>
  /** Whether devices nearby see the game without its code. */
  isVisibleNearby(): boolean
  /** Nobody touches this device for a while, and its screen has to stay on. */
  keepAwake(isNeeded: boolean): void
}

/**
 * Lets other devices into the run that is played here, for as long as it goes
 * on. The row for it is in the game (`OtherDevicesSystem`); only when somebody
 * picks it is anything opened or said on the network.
 */
export class RunDoor {
  private room: DeviceRoom | null = null
  private readonly lines = new Set<DeviceLine>()
  /** Counts the runs, so a door that opens too late is closed again. */
  private run = 0
  private isOn = false

  constructor(
    private readonly ctx: RunDoorContext,
    private readonly backend: Pick<SessionBackend, 'startHosting'> = new LanSessionBackend(),
    private readonly open: typeof hostDevices = hostDevices,
  ) {}

  /** A run is on. One that is begun anew is the same for whoever is in. */
  runBegan(): void {
    if (this.isOn) return
    this.isOn = true
    this.ctx.engine()?.together.offerDoor(() => void this.openDoor())
  }

  /** Back to building: everybody hears a goodbye. Resolves when it is said. */
  async runEnded(): Promise<void> {
    this.isOn = false
    this.run++
    this.ctx.engine()?.together.offerDoor(null)
    this.room?.close()
    this.room = null
    // Also a second time: whoever closes the window waits for a goodbye under way.
    await Promise.all([...this.lines].map((line) => line.leave()))
  }

  private async openDoor(): Promise<void> {
    const { ctx, run } = this
    const together = ctx.engine()?.together
    const project = ctx.project()
    if (!together || !project) return
    together.doorIs({ at: 'opening' })
    try {
      if (!(await ctx.askName())) {
        if (run === this.run) together.doorIs({ at: 'failed', why: _('First you need a name. Go back and try again.') })
        return
      }
      if (run !== this.run) return
      const giver = new GameGiver(this.sourceOf(project))
      const isListed = ctx.isVisibleNearby()
      const who = { gameName: () => ctx.gameName(), hostDisplayName: ctx.displayName(), publishLocally: isListed }
      const room = await this.open({
        session: 'play',
        name: ctx.displayName(),
        iceServers: [],
        door: homeDoor(this.backend, who),
        guests: MAX_DEVICES,
        onKnock: (knock) => ctx.engine()?.together.knock(knock),
        onDevice: (line, guest) => this.letIn(line, guest, giver),
        onGuests: (guests) => ctx.engine()?.together.doorKeeps(guests),
        onFailed: (error) => log.info(`somebody did not come in: ${error.problem}`),
      })
      if (run !== this.run) {
        room.close()
        return
      }
      this.room = room
      together.doorIs({ at: 'open', code: room.code, isListed })
    } catch (error) {
      log.warn('the door did not open', error)
      const lacks = error instanceof JoinError && error.problem === 'unsupported'
      const why = lacks ? cannotConnectSentence() : _('That did not work. Go back and try again.')
      if (run === this.run) together.doorIs({ at: 'failed', why })
    }
  }

  private letIn(line: DeviceLine, { seat, isBack }: { seat: number; isBack: boolean }, giver: GameGiver): void {
    const together = this.ctx.engine()?.together
    if (!together || !this.isOn) {
      void line.leave()
      return
    }
    this.lines.add(line)
    this.ctx.keepAwake(true)
    line.events.on('ended', () => {
      this.lines.delete(line)
      if (this.lines.size === 0) this.ctx.keepAwake(false)
    })
    giver.give(line)
    const onSentAway = () => {
      void line.leave()
      this.room?.giveUp(seat)
    }
    together.lead(line, { name: line.otherName, place: seat, isBack, onSentAway })
  }

  /** What is painted is in the maps only once the engine has given it back. */
  private sourceOf(project: GameProjectResource) {
    const source = sourceOf(project)
    return {
      ...source,
      pack: () => {
        const engine = this.ctx.engine()
        for (const { id } of project.data.maps) engine?.releaseMap(id)
        return source.pack()
      },
    }
  }
}
