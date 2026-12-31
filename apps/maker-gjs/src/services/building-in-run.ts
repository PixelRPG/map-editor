import { gettext as _ } from 'gettext'

import type { WindowToasts } from '../widgets/window-toasts.ts'
import { Matter } from './matters.ts'
import { editWaitsToastText, friendsPlayOnToastText } from './run-toast-texts.ts'
import type { TestRun } from './test-run.ts'

export interface BuildingInRunHost {
  readonly run: Pick<TestRun, 'isBuilding' | 'setBuilding'>
  readonly toasts: Pick<WindowToasts, 'about' | 'settle' | 'showToast'>
  /** The map page shows the tools in the run, or a run again. */
  show(isBuilding: boolean): void
  /** Friends who build along are told what this person does now. */
  placeChanged(): void
}

/** Somebody takes the tools into a run that goes on for their friends: what the window shows and says. */
export class BuildingInRun {
  constructor(private readonly _host: BuildingInRunHost) {}

  /** Asked of the engine each time: nothing is kept here. */
  get isOn(): boolean {
    return this._host.run.isBuilding
  }

  set(isBuilding: boolean): void {
    const { run, toasts } = this._host
    run.setBuilding(isBuilding)
    this._host.show(isBuilding)
    if (isBuilding) toasts.about(Matter.BuildingInRun, () => toasts.showToast(friendsPlayOnToastText()))
    else toasts.settle(Matter.BuildingInRun)
    this._host.placeChanged()
  }

  /** The run of the friends is on this map, so no other opens. */
  mayOpenAnother(): boolean {
    if (!this.isOn) return true
    this._host.toasts.showToast(_('Stop the game first.'))
    return false
  }

  /** A change that waits for the end of the run was not made. */
  editWaits(): void {
    const { toasts } = this._host
    toasts.about(Matter.BuildingInRun, () => toasts.showToast(editWaitsToastText()))
  }
}
