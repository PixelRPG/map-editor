import { type Command, type MapResource, tilePropertiesAt } from '@pixelrpg/engine'
import type { CoachStore } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { WindowToasts } from '../widgets/window-toasts.ts'
import { BridgeNotice } from './bridge-notice.ts'
import { type GroundOnWater, GroundOnWaterHint } from './ground-on-water.ts'
import { mendOldBridges } from './old-bridges.ts'
import type { ProjectStore } from './project-store.ts'
import { oldBridgeToastText } from './run-toast-texts.ts'
import { starterOf } from './starter-names.ts'
import type { SystemSwitches } from './system-switches.ts'
import type { UndoOffer } from './undo-toasts.ts'
import { SWIMMING, WaterHint } from './water-hint.ts'
import { sayWhatWaterDoes } from './water-words.ts'

export interface WaterAndBridgesHost {
  readonly store: Pick<ProjectStore, 'mapDatas' | 'resource' | 'sheets'>
  readonly systems: Pick<SystemSwitches, 'isOn' | 'set' | 'use'>
  readonly toasts: Pick<WindowToasts, 'offer' | 'showNotice' | 'showRunToast' | 'showToast' | 'showWrappingUndoToast'>
  /** What this person was told already. */
  readonly tips: Pick<CoachStore, 'isSeen' | 'markSeen'>
  /** The map on the screen: the window's own copy gets the paint later. */
  mapOnScreen(mapId: string): MapResource | null
  reportBridgesOpen(offer: UndoOffer): void
}

/** Tells an author why their hero stops at water or before a bridge, and changes it with one tap. */
export class WaterAndBridges {
  /** Of a run. */
  readonly bridgeNotice: BridgeNotice
  private readonly _ofWater: WaterHint
  private readonly _ofGround: GroundOnWaterHint

  constructor(private readonly _host: WaterAndBridgesHost) {
    const { store, systems, toasts, tips } = _host
    const canSwim = () => systems.isOn(SWIMMING)
    const swimming = {
      isOn: canSwim,
      turnOn: () => systems.use(SWIMMING),
      turnOff: () => systems.set(SWIMMING, false),
    }
    this._ofWater = new WaterHint(tips, {
      tile: (mapId, tileX, tileY) => {
        const map = _host.mapOnScreen(mapId)
        return map ? tilePropertiesAt(map, tileX, tileY) : undefined
      },
      canSwim,
      say: (isSwimming) => sayWhatWaterDoes(isSwimming, swimming, toasts),
    })
    this._ofGround = new GroundOnWaterHint({
      map: (mapId) => _host.mapOnScreen(mapId),
      canSwim,
      say: (ground) => this._offerToWalkOn(ground),
    })
    this.bridgeNotice = new BridgeNotice({
      store,
      starterOf,
      say: (isBridge) =>
        toasts.showRunToast(oldBridgeToastText(isBridge), (words) =>
          // It is said once in a run, to somebody who has both hands on the game.
          toasts.offer(words, _('Fix'), () => this._openOldBridges(), 10),
        ),
    })
  }

  /** A command was done on the open map; `origin` = by somebody else. */
  commandDone(mapId: string, command: Command, origin?: string): void {
    this._ofWater.commandDone(mapId, command, origin)
    this._ofGround.commandDone(mapId, command, origin)
  }

  /** The run that is on has the change at once: its walls follow the sheet. */
  private _openOldBridges(): void {
    const offer = mendOldBridges(this._host.store, starterOf)
    if (offer) this._host.reportBridgesOpen(offer)
  }

  private _offerToWalkOn({ spriteSetId, tileIds }: GroundOnWater): void {
    const { store, toasts } = this._host
    const press = () => {
      const offer = store.sheets.setTileBridges(spriteSetId, tileIds, true)
      if (offer) toasts.showWrappingUndoToast(_('Now your hero can walk over it.'), offer)
    }
    // A short button, so that the question keeps the room on a phone.
    toasts.showNotice(_('Water under it stops your hero. Should it be a bridge?'), { label: _('Yes'), press }, 24)
  }
}
