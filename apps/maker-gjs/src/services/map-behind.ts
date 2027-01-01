import type Gtk from '@girs/gtk-4.0'

import { askToEndForFriends, type EndForFriends } from '../widgets/friends-question.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import type { DoorVerbs } from './door-verbs.ts'
import type { EngineController } from './engine-controller.ts'
import type { MapLists } from './map-lists.ts'
import type { MapPlaces } from './map-places.ts'
import { Matter } from './matters.ts'
import type { OwnRun } from './own-run.ts'

export interface MapBehindHost {
  readonly window: Gtk.Widget
  readonly engines: Pick<EngineController, 'dispose' | 'engine'>
  readonly places: Pick<MapPlaces, 'reset'>
  readonly lists: Pick<MapLists, 'catchUp'>
  readonly toasts: Pick<WindowToasts, 'settle'>
  doors(): Pick<DoorVerbs, 'arrivals' | 'newDoor'>
  run(): Pick<OwnRun, 'goBehind' | 'isOn' | 'stop'>
  /** Whether friends play in the run from devices of their own. */
  areFriendsIn(): boolean
  saveEdits(): void
  /** What could be undone or opened a moment ago may not be there any more. */
  somethingChanged(): void
}

/**
 * What becomes of the map when another page comes over it. Without a run its engine goes, and the next map gets a
 * new one. With a run the engine stays below the page: for friends who play in it the world goes on, and for whoever
 * builds alone it stands still, because nobody draws it (`WorldAndMap` decides which). Nothing here remembers that a
 * run lies there; the engine and the page that is open say so.
 */
export class MapBehind {
  constructor(private readonly _host: MapBehindHost) {}

  /** Another page is about to come over the map. */
  leave(): void {
    const { places, lists, toasts } = this._host
    const { arrivals, newDoor } = this._host.doors()
    // The engine's half of a pick goes with its scene, the banner does not.
    arrivals.abandon()
    // Each of these is about the map that was left.
    toasts.settle(Matter.EmptyMap, Matter.ThingInHand, Matter.PieceInHand, Matter.NotErased)
    newDoor.drop()
    if (!this._host.run().goBehind()) {
      this.end()
      return
    }
    this._host.saveEdits()
    // World moves the camera of the map below it, and that is not where somebody left it.
    places.reset()
    lists.catchUp()
  }

  /** Resolves with whether their game may end for this. Asked only while somebody is in it. */
  askForFriends(why: EndForFriends): Promise<boolean> {
    return askToEndForFriends(this._host.window, why)
  }

  /** {@link end}, for a new game on the map the game starts on. `false`: friends play, and the person keeps that. */
  async endForStart(): Promise<boolean> {
    if (this._host.areFriendsIn() && !(await this.askForFriends('from-start'))) return false
    this.end()
    return true
  }

  /** The run, if one is on, and the engine with it. Whoever calls it has asked about the friends in it. */
  end(): void {
    const { engines, places, lists } = this._host
    const run = this._host.run()
    if (engines.engine || run.isOn) {
      // Painted tiles live in the engine until they are saved.
      this._host.saveEdits()
      // While the engine is there: the door asks it who the friends are, for the next run.
      run.stop()
      places.reset()
      engines.dispose()
      lists.catchUp()
    }
    this._host.somethingChanged()
  }
}
