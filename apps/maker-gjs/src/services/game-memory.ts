import type { SaveSlotId } from '@pixelrpg/engine'
import type { Engine } from '@pixelrpg/gjs'

import type { MemoryWriter } from '../widgets/scene-editor/memory-writer.ts'
import { LiveRefresh } from './live-refresh.ts'
import { type LiveState, LiveStateService } from './live-state.service.ts'

/** What of the engine of the open map has to do with what a run remembers. */
export type RememberingEngine = Pick<
  Engine,
  | 'getRuntimeSnapshot'
  | 'loadSlot'
  | 'requestSave'
  | 'setBagItem'
  | 'setEquipped'
  | 'setFlag'
  | 'setFrameProbe'
  | 'setGold'
>

export interface GameMemoryHost {
  /** The one of the map on the screen; each map may bring another. */
  engine(): RememberingEngine | null
  /** A save could not be opened. */
  notLoaded(): void
}

/**
 * What the running game remembers, between the engine and the Game memory
 * page: read anew when something changed, and written where somebody changes it
 * there. Only during a run.
 */
export class GameMemory {
  readonly live: LiveStateService
  readonly refresh: LiveRefresh

  constructor(private readonly _host: GameMemoryHost) {
    this.live = new LiveStateService(() => this._read())
    this.refresh = new LiveRefresh(() => this.live.refresh())
  }

  /** Let `page` show what is remembered and write into the run. */
  serve(page: MemoryWriter): void {
    const engine = () => this._host.engine()
    page.setLiveState(this.live)
    page.flagWriter = (flag, value, thing) => void engine()?.setFlag(flag, value, thing ?? undefined)
    page.bagWriter = (playerId, itemId, qty) => engine()?.setBagItem(playerId, itemId, qty)
    page.goldWriter = (playerId, amount) => engine()?.setGold(playerId, amount)
    page.equipWriter = (playerId, slot, itemId) => engine()?.setEquipped(playerId, slot, itemId)
    page.saveWriter = (slotId) => engine()?.requestSave(slotId)
    page.saveLoader = (slotId) => void this._load(slotId)
    page.probeSwitch = (on) => engine()?.setFrameProbe(on) ?? null
  }

  private _read(): LiveState | null {
    const snap = this._host.engine()?.getRuntimeSnapshot()
    return snap
      ? {
          flags: snap.flags,
          thingFlags: snap.thingFlags,
          placementStates: snap.placementStates,
          players: snap.players,
          bags: snap.bags,
          gold: snap.gold,
          equipped: snap.equipped,
          localPlayerId: snap.localPlayerId,
          saves: snap.saves,
        }
      : null
  }

  /** "Load" on the page. */
  private async _load(slotId: SaveSlotId): Promise<void> {
    if (await this._host.engine()?.loadSlot(slotId)) this._host.notLoaded()
  }
}
