import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type { PlayPlace } from '../services/play-from-start.ts'
import { addAction } from './action-registry.ts'

/** What the playtest toggle needs from the window. */
export interface PlaytestActionsContext {
  /** Write unsaved edits before runtime so a crash mid-playtest can't lose work. */
  saveEdits(): void
  /**
   * Begin or end the run on the active scene; the tools go and come with it. `asSeveral`: with those
   * who played the last such run, or the question who plays along.
   */
  setRuntimeMode(playing: boolean, asSeveral: boolean): void
  /** Pause the run, or go on with it. */
  togglePause(): void
  /** Swap the FloatingPlay pill's icon + label. */
  setViewPlaying(playing: boolean): void
  /** Whether somebody of another device is in the run that is on. */
  friendsAreIn(): boolean
  /** Whether the person here has the tools in a run that is on (`TestRun.isBuilding`). */
  isBuilding(): boolean
  /**
   * Whoever is at this device takes the tools into the run that is on, and the friends play on;
   * or puts them away and plays again. Also `false` after a run that ended while they built.
   */
  setBuilding(isBuilding: boolean): void
  /** Where `win.play` begins a run now; `null` where there is nothing to play. */
  playPlace(): PlayPlace | null
  /**
   * Make sure there is a map a new game can begin on, opening the start map
   * from the other pages. `false` when no game is to begin.
   */
  reachStartMap(): Promise<boolean>
  /**
   * Begin a new game with nothing of the last one left, on the open map or,
   * during a run, where that began (decision 14 of the merged concept). A playtest that
   * starts the same way every time is what makes it a test — the cost, stated
   * rather than hidden, is that a door the child just unlocked is locked
   * again. `false` when none began.
   */
  newGame(asSeveral: boolean): Promise<boolean>
}

/** What the window has of a run besides its actions. */
export interface Playtest {
  play: Gio.SimpleAction
  playAsSeveral: Gio.SimpleAction
  /** Begin a run in another way, like from a save. `start` says whether one began. */
  begin(start: () => Promise<boolean>): Promise<boolean>
  /** Whether somebody plays at this device: a run is on, and they did not take the tools into it. */
  isPlayedHere(): boolean
  /** Stop as a person means it, by a key or in the menu of the game: `win.play` in a run that is played here. */
  leaveRun(): void
  /** Who is in the run changed: one that is built in ends when the last friend left. */
  friendsChanged(): void
}

/**
 * `win.play` — the playtest toggle. Stateful boolean: the FloatingPlay
 * button activates it, `activate` flips the state and `change-state`
 * forwards into the engine, whose `PlayerSystem` reveals and drives the
 * player actor in runtime and hides it again in editor mode. Its key works
 * on every page, so on one without an open map it does what that page offers.
 *
 * Its state says that a run is on, not that somebody plays here. With friends in
 * from other devices, Stop ends nothing for them: the person here gets the tools
 * and the friends play on (`setBuilding`), and Play puts the tools away again.
 * `win.stop-for-all` is the way to end such a run, and it ends by itself when the
 * last friend left: alone, building in a run is what Stop always was.
 */
export function installPlaytestActions(group: Gio.SimpleActionGroup, ctx: PlaytestActionsContext): Playtest {
  const play = Gio.SimpleAction.new_stateful('play', null, GLib.Variant.new_boolean(false))
  const running = () => play.get_state()?.get_boolean() ?? false
  const isBuilding = () => running() && ctx.isBuilding()
  const stopForAll = new Gio.SimpleAction({ name: 'stop-for-all', enabled: false })
  const build = (now: boolean) => {
    stopForAll.set_enabled(now)
    ctx.setBuilding(now)
  }
  const stop = () => play.change_state(GLib.Variant.new_boolean(false))
  play.connect('activate', () => {
    if (!running() && ctx.playPlace() === 'from-start') group.activate_action('play-from-start', null)
    else if (!running()) play.change_state(GLib.Variant.new_boolean(true))
    else if (isBuilding()) build(false)
    else if (ctx.friendsAreIn()) build(true)
    else stop()
  })
  const turn = (isPlaying: boolean, asSeveral = false) => {
    if (isPlaying && ctx.playPlace() !== 'here') return
    const wasBuilding = isBuilding()
    play.set_state(GLib.Variant.new_boolean(isPlaying))
    if (isPlaying) ctx.saveEdits()
    ctx.setRuntimeMode(isPlaying, asSeveral)
    // After the run is over: the hero is not brought back for its last moment.
    if (wasBuilding) build(false)
    ctx.setViewPlaying(isPlaying)
  }
  play.connect('change-state', (_action, value) => turn(value!.get_boolean()))
  addAction(group, play)

  /** ■ beside the tools of somebody who builds in a run: it ends for the friends, too, who wait for the next one. */
  stopForAll.connect('activate', stop)
  addAction(group, stopForAll)

  /** The game hears the same key itself; this is for a run whose focus is beside it. */
  const pause = new Gio.SimpleAction({ name: 'pause' })
  pause.connect('activate', () => {
    if (running() && !isBuilding()) ctx.togglePause()
  })
  addAction(group, pause)

  const begin = async (start: () => Promise<boolean>) => {
    // A new game is one for everybody, and whoever begins it plays.
    if (isBuilding()) build(false)
    ctx.saveEdits()
    play.set_state(GLib.Variant.new_boolean(true))
    const begun = await start().catch((error: unknown) => {
      console.error('[playtest] a new game could not begin:', error)
      return false
    })
    if (begun) ctx.setViewPlaying(true)
    else if (running()) play.change_state(GLib.Variant.new_boolean(false))
    return begun
  }
  const beginAnew = (asSeveral = false) => begin(() => ctx.newGame(asSeveral))

  /** ↺ Restart. */
  const restart = new Gio.SimpleAction({ name: 'restart' })
  restart.connect('activate', () => void beginAnew())
  addAction(group, restart)

  /** ▶ from the spawn point with nothing remembered: on the Game page and in the Full-view split menu. */
  const playFromStart = new Gio.SimpleAction({ name: 'play-from-start' })
  playFromStart.connect('activate', () => void ctx.reachStartMap().then((there) => there && beginAnew()))
  addAction(group, playFromStart)

  /** On the open map, elsewhere from the start. Off until the window says that the game is for several. */
  const playAsSeveral = new Gio.SimpleAction({ name: 'play-as-several', enabled: false })
  playAsSeveral.connect('activate', () => {
    if (!running() && ctx.playPlace() === 'here') turn(true, true)
    else void ctx.reachStartMap().then((there) => there && beginAnew(true))
  })
  addAction(group, playAsSeveral)

  return {
    play,
    playAsSeveral,
    begin,
    isPlayedHere: () => running() && !ctx.isBuilding(),
    leaveRun: () => {
      if (running() && !ctx.isBuilding()) play.activate(null)
    },
    friendsChanged: () => {
      if (isBuilding() && !ctx.friendsAreIn()) stop()
    },
  }
}
