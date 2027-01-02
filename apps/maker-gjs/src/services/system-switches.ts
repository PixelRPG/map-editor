import { BUILT_IN_GAME_SYSTEMS, effectiveGameSystems, gameSystemUses } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { BroughtSystems } from './brought-systems.ts'
import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

export interface SystemSwitchesHost {
  readonly store: Pick<ProjectStore, 'data' | 'mapDatas' | 'setGameSystemEnabled'>
  /** Say that a part of the game is there now, with its Undo. */
  reportTurnedOn(label: string, offer: UndoOffer): void
}

/** The parts of the open game (`docs/concepts/game-systems.md`) that are switched from somewhere else than their list. */
export class SystemSwitches {
  /** What an action switched on goes again with it. */
  private readonly _brought = new BroughtSystems({
    isOn: (id) => this.isOn(id),
    set: (id, on) => this.set(id, on),
    isUsed: (id) => this._isUsed(id),
  })

  constructor(private readonly _host: SystemSwitchesHost) {}

  isOn(id: string): boolean {
    return effectiveGameSystems(this._host.store.data ?? {}).some((on) => on.id === id)
  }

  set(id: string, on: boolean): void {
    this._host.store.setGameSystemEnabled(id, on)
  }

  /** Somebody wants what needs this one: switch it on and say so. */
  use(id: string): void {
    const system = BUILT_IN_GAME_SYSTEMS[id]
    if (!system || !this._host.store.data || this.isOn(id)) return
    this.set(id, true)
    this.bring(id)
    // At once, in the dialog of a scene too: later nobody knows which step it was.
    this._host.reportTurnedOn(_(system.editor.label), {
      undo: () => this.set(id, false),
      left: () => this.isOn(id),
    })
  }

  /** It was switched on for something that needs it. */
  bring(id: string): void {
    this._brought.bring(id)
  }

  /** Something in the game changed. */
  refresh(): void {
    this._brought.refresh()
  }

  /** Another game. */
  clear(): void {
    this._brought.clear()
  }

  private _isUsed(id: string): boolean {
    const { data } = this._host.store
    const maps = this._host.store.mapDatas()
    return data !== null && gameSystemUses(BUILT_IN_GAME_SYSTEMS[id], { project: data, maps }, 'what-stops').length > 0
  }
}
