import type Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import { type BuiltRun, type Engine, finishTyping } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { installPlaytestActions, type Playtest, type PlaytestActionsContext } from '../actions/playtest-actions.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import type { BridgeNotice } from './bridge-notice.ts'
import { BuildingInRun } from './building-in-run.ts'
import type { CollabPresenceController } from './collab-presence-controller.ts'
import type { FirstSteps } from './first-steps.ts'
import { FriendOnMap, type FriendOnMapHost } from './friend-on-map.ts'
import type { FriendsInRun } from './friends-in-run.ts'
import type { GameNameQuestion } from './game-name-question.ts'
import type { LiveRefresh } from './live-refresh.ts'
import type { LiveStateService } from './live-state.service.ts'
import type { MapPlaces } from './map-places.ts'
import { Matter } from './matters.ts'
import type { PlayFromStart } from './play-from-start.ts'
import type { ProjectStore } from './project-store.ts'
import { RunEnding, type RunEndingContext } from './run-ending.ts'
import type { SoundMaker } from './sound-maker.ts'
import { TestRun, type TestRunEngine } from './test-run.ts'

/** The engine widget as a run needs it. */
type RunEngine = TestRunEngine &
  Pick<Engine, 'currentMapId' | 'getSelectedPlacements' | 'grab_focus' | 'setSelectedPlacements'> & {
    readonly excalibur: { pauseRun(): boolean; resumeRun(): boolean; followHero(playerId: string | null): void } | null
  }

export interface OwnRunHost {
  readonly window: Gtk.Window
  readonly store: Pick<ProjectStore, 'on'>
  readonly toasts: Pick<
    WindowToasts,
    'about' | 'answer' | 'dismissToasts' | 'runEnded' | 'settle' | 'showNotice' | 'showToast'
  >
  readonly places: Pick<MapPlaces, 'keep' | 'save'>
  readonly playFromStart: Pick<PlayFromStart, 'backToRun' | 'place' | 'reachMap'>
  readonly friends: Pick<FriendsInRun, 'saved' | 'sayWhoWaits'> & {
    readonly door: Pick<FriendsInRun['door'], 'hasFriendsIn' | 'runBegan' | 'runEnded'>
  }
  readonly presence: Pick<CollabPresenceController, 'catchUp'> & FriendOnMapHost['presence']
  readonly firstSteps: Pick<FirstSteps, 'runStarted'>
  readonly bridges: Pick<BridgeNotice, 'runBegan'>
  readonly gameName: Pick<GameNameQuestion, 'runEnded'>
  readonly liveState: Pick<LiveStateService, 'start' | 'stop'>
  readonly liveRefresh: Pick<LiveRefresh, 'afterTick'>
  readonly sounds: Pick<SoundMaker<Gtk.Widget>, 'stopListening'>
  /** A new one for each map. */
  engine(): RunEngine | null
  mapView(): ReturnType<FriendOnMapHost['mapView']> & {
    setPlaying(isPlaying: boolean): void
    setBuilding(who: BuiltRun | null, isRunOn: boolean): void
  }
  view: RunEndingContext['view']
  takeUp: RunEndingContext['takeUp']
  /** Show the map that is open, below whatever page is there now. */
  toMap(): void
  saveEdits(): void
  /** The question about a door that was just put down goes. */
  dropNewDoor(): void
  /** Friends who build along are told what this person does now. */
  placeChanged(): void
  /** Nobody of another device is in the run any more, and a map below another page stands still from now on. */
  builderIsAlone(): void
}

/**
 * The run at this device: its actions, its saves, building while it goes on,
 * and who hears in which order that it begins and ends. The order is held by
 * `order-of-a-run.probe.spec.ts`, in the real window.
 */
export class OwnRun {
  /** The run as the engine has it, with its saves and who plays it here. */
  readonly inEngine: TestRun
  readonly building: BuildingInRun
  readonly friendOnMap: FriendOnMap
  private readonly _ending: RunEnding
  private _actions: Playtest | null = null
  /** Who the page shows to be in a run that is built in. */
  private _shownWho: BuiltRun | null = null

  constructor(private readonly _host: OwnRunHost) {
    const { engine, friends, places, toasts } = _host
    this.inEngine = new TestRun(engine, (text) => friends.saved(text))
    this.building = new BuildingInRun({
      run: this.inEngine,
      toasts,
      sayStopFirst: () => this._sayStopFirst(),
      areFriendsIn: () => friends.door.hasFriendsIn,
      show: (who) => {
        this._shownWho = who
        _host.mapView().setBuilding(who, this.isOn)
      },
    })
    this.friendOnMap = new FriendOnMap({ toasts, presence: _host.presence, engine, mapView: () => _host.mapView() })
    this._ending = new RunEnding({
      view: () => _host.view(),
      playing: () => this.isPlayedHere,
      shownMapId: () => engine()?.currentMapId ?? null,
      selection: () => engine()?.getSelectedPlacements() ?? [],
      select: (ids) => engine()?.setSelectedPlacements(ids),
      keepView: (mapId) => places.keep(mapId),
      takeUp: (mapId) => _host.takeUp(mapId),
    })
  }

  /** The actions of a run, and what they know of it; `null` until the window has its actions. */
  get actions(): Playtest | null {
    return this._actions
  }

  /**
   * Whether a run is on, also one somebody builds in. Asked of the action:
   * Restart is on the way back to its map before the engine runs.
   */
  get isOn(): boolean {
    return this._actions?.play.get_state()?.get_boolean() ?? false
  }

  /**
   * Whether the map belongs to a run: somebody plays on it, here or from another device.
   * Whoever builds alone in the world that goes on has the map back, and every page with it.
   */
  get hasTheMap(): boolean {
    return this.isOn && this.building.who !== 'alone'
  }

  /** Whether something has to wait until the game is stopped, and says so. */
  waitsForStop(): boolean {
    if (this.hasTheMap) this._sayStopFirst()
    return this.hasTheMap
  }

  /** The same for what friends take in while they play: whoever builds does it at once. */
  waitsForTools(): boolean {
    return this.building.who === null && this.waitsForStop()
  }

  /** On another page the button that stops it is out of sight, so this leads there. It ends nothing itself. */
  private _sayStopFirst(): void {
    const { toasts, toMap, view } = this._host
    const words = _('Stop the game first.')
    toasts.about(Matter.StopFirst, () =>
      view() === 'map' ? toasts.showToast(words) : toasts.answer(words, _('To the map'), toMap),
    )
  }

  /** Whether the person here plays, and has no tools. */
  get isPlayedHere(): boolean {
    return this._actions?.isPlayedHere() ?? false
  }

  /** Put the actions of a run into the window's group. */
  install(group: Gio.SimpleActionGroup): Playtest {
    this._actions = installPlaytestActions(group, this._context())
    return this._actions
  }

  /** Another game: nobody knows who plays that one. Called in its place among those who listen for it. */
  followGame(): void {
    this._host.store.on('project-changed', () => this.inEngine.forgetCompany())
  }

  /**
   * Another page comes over the map. Whoever plays gets the tools first, as with Stop, which ends a game that is
   * over. Answers whether there is a world that stays below the page.
   */
  goBehind(): boolean {
    const isAlive = () => this.isOn && this.inEngine.isAlive
    if (isAlive()) this.leave()
    return isAlive()
  }

  /** End the run, whoever is in it. */
  stop(): void {
    this._actions?.play.change_state(GLib.Variant.new_boolean(false))
  }

  /** Stop as a person means it: a back out of the run, or "Quit" in its pause menu. */
  leave(): void {
    this._actions?.leaveRun()
  }

  /**
   * Whoever pauses wants the game's menu next, so the keyboard goes there too. Whoever builds alone
   * holds the world with the same key; with friends in there is nothing to hold from here.
   */
  togglePause(): boolean {
    if (this._host.view() !== 'map') return false
    if (this.building.isOn) return this._actions?.toggleHold() ?? false
    const engine = this._host.engine()
    const toggled = !!engine && (engine.excalibur?.pauseRun() || engine.excalibur?.resumeRun() || false)
    if (toggled) engine.grab_focus()
    return toggled
  }

  /** The engine opened a map. `false` where that is only the echo of what the window opened: whoever builds goes through no door. */
  mapOpened(): boolean {
    if (!this.isPlayedHere) return false
    this._ending.opened()
    return true
  }

  private _context(): PlaytestActionsContext {
    const { _host: host } = this
    return {
      saveEdits: () => this._save(),
      setRuntimeMode: (isPlaying, asSeveral) => {
        if (isPlaying) host.dropNewDoor()
        // The run shows what is being typed, too.
        if (isPlaying) finishTyping(host.window)
        this.inEngine.setPlaying(isPlaying, asSeveral)
      },
      togglePause: () => void this.togglePause(),
      setViewPlaying: (isPlaying) => {
        // It ended while they built, or begins anew, and whoever begins it plays.
        if (this._shownWho) this.building.show()
        host.mapView().setPlaying(isPlaying)
        if (isPlaying) this._hasBegun()
        else this._hasEnded()
        host.placeChanged()
      },
      friendsAreIn: () => host.friends.door.hasFriendsIn,
      isBuilding: () => this.building.isOn,
      isRunOver: () => !host.friends.door.hasFriendsIn && this.inEngine.isOver,
      changeHands: (isBuilding) => this._changeHands(isBuilding),
      letFriendsWait: () => host.friends.door.runEnded(),
      friendsChanged: () => this._friendsChanged(),
      isWorldHeld: () => this.inEngine.isHeld,
      holdWorld: (isHeld) => this.inEngine.hold(isHeld),
      showBeginning: (isShown) => this.inEngine.showBeginning(isShown),
      playPlace: () => host.playFromStart.place(),
      backToRun: () => host.playFromStart.backToRun(),
      reachStartMap: () => host.playFromStart.reachMap(),
      newGame: (asSeveral) => {
        // Restart does not pass through "stopped": the old run's held toasts go here.
        host.toasts.runEnded()
        host.bridges.runBegan()
        finishTyping(host.window)
        return this.inEngine.beginAnew(asSeveral)
      },
    }
  }

  private _save(): void {
    const { _host: host } = this
    host.saveEdits()
    // The run may end on another map, and this one opens again where it is now.
    host.places.save()
    this._ending.begins()
  }

  /** Stop and Play in a world that goes on: for everybody around it the same as an end and a beginning. */
  private _changeHands(isBuilding: boolean): void {
    const { _host: host } = this
    if (!isBuilding) {
      this._save()
      host.dropNewDoor()
      finishTyping(host.window)
    }
    this.building.set(isBuilding)
    if (isBuilding) this._toolsAreBack()
    else this._hasBegun()
    host.placeChanged()
  }

  /** The last friend left, or was sent to wait: whoever builds does so alone from now on. */
  private _friendsChanged(): void {
    if (this._shownWho !== 'with-friends' || this.building.who !== 'alone') return
    this.building.show()
    this._host.friends.door.runEnded()
    this._host.friends.sayWhoWaits()
    this.inEngine.friendsLeft()
    this._host.builderIsAlone()
  }

  private _hasBegun(): void {
    const { _host: host } = this
    host.sounds.stopListening()
    // What was said about the editor would lie over the game.
    host.toasts.dismissToasts()
    host.firstSteps.runStarted()
    host.bridges.runBegan()
    host.liveState.start()
    host.friends.door.runBegan()
    host.liveRefresh.afterTick()
  }

  private _hasEnded(): void {
    this._host.liveState.stop()
    this.friendOnMap.runEnded()
    this._toolsAreBack()
  }

  /** After the run, or in the middle of one that goes on without the person here. */
  private _toolsAreBack(): void {
    const { _host: host } = this
    // Nobody comes in while one builds alone, and whoever was in waits for the next Play.
    if (this.building.who !== 'with-friends') host.friends.door.runEnded()
    host.toasts.runEnded()
    host.friends.sayWhoWaits()
    this._ending.ended()
    host.gameName.runEnded()
    // After the map is the person's again.
    queueMicrotask(() => host.presence.catchUp())
  }
}
