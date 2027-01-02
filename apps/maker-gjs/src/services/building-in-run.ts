import type { BuiltRun } from '@pixelrpg/gjs'

import type { WindowToasts } from '../widgets/window-toasts.ts'
import { Matter } from './matters.ts'
import { friendsPlayOnToastText, nextRunToastText } from './run-toast-texts.ts'
import type { TestRun } from './test-run.ts'

export interface BuildingInRunHost {
  readonly run: Pick<TestRun, 'hasMap' | 'isBuilding' | 'setBuilding'>
  readonly toasts: Pick<WindowToasts, 'about' | 'settle' | 'showNotice' | 'showToast'>
  /** Say that the game has to be stopped first. */
  sayStopFirst(): void
  /** Whether somebody of another device is in the run. */
  areFriendsIn(): boolean
  /** The map page shows the tools in the run, or a run again (`null`). */
  show(who: BuiltRun | null): void
}

/** Somebody takes the tools into a run that goes on: what the window shows and says. */
export class BuildingInRun {
  constructor(private readonly _host: BuildingInRunHost) {}

  /** Asked of the engine each time: nothing is kept here. */
  get isOn(): boolean {
    return this._host.run.isBuilding
  }

  /** For whom the run goes on that is built in; `null` when none is. */
  get who(): BuiltRun | null {
    if (!this.isOn) return null
    return this._host.areFriendsIn() ? 'with-friends' : 'alone'
  }

  set(isBuilding: boolean): void {
    this._host.run.setBuilding(isBuilding)
    this.show()
  }

  /** Show and say how it is now. */
  show(): void {
    const { toasts } = this._host
    const { who } = this
    this._host.show(who)
    if (who === 'with-friends') toasts.about(Matter.BuildingInRun, () => toasts.showToast(friendsPlayOnToastText()))
    else toasts.settle(Matter.BuildingInRun, Matter.StopFirst)
  }

  /** The friends play on where they are. Only a map that was made meanwhile does not open: none of them has it. */
  mayOpen(mapId: string): boolean {
    return (this.who === 'with-friends' && this._host.run.hasMap(mapId)) || this.mayChangeMaps()
  }

  /** Maps come and go for friends with the next run. Alone one does everything in the same world. */
  mayChangeMaps(): boolean {
    if (this.who !== 'with-friends') return true
    this._host.sayStopFirst()
    return false
  }

  /** Said once in a run for each, so there has to be time to read it. */
  waitsForNextRun(what: 'picture' | 'sound' | 'map'): void {
    const { toasts } = this._host
    toasts.about(Matter.BuildingInRun, () => toasts.showNotice(nextRunToastText(what)))
  }
}
