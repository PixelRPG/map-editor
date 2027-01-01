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
  /** Pause the run, or go on with it; whoever builds alone in it holds the world. */
  togglePause(): void
  /** Swap the FloatingPlay pill's icon + label. */
  setViewPlaying(playing: boolean): void
  /** Whether somebody of another device is in the run that is on. */
  friendsAreIn(): boolean
  /** Whether the person here has the tools in a run that is on (`TestRun.isBuilding`). */
  isBuilding(): boolean
  /** Whether the run that is on has come to its end, and no friend waits in it: Stop ends it then. */
  isRunOver(): boolean
  /** Stop and Play in a run that goes on: whoever is at this device takes the tools into it, or puts them away. */
  changeHands(isBuilding: boolean): void
  /** The friends in a run that is built in wait for the next Play. */
  letFriendsWait(): void
  /** Who is in the run that is built in changed. */
  friendsChanged(): void
  isWorldHeld(): boolean
  /** Whoever builds alone holds the world, or lets it go on. */
  holdWorld(isHeld: boolean): void
  /** The map shows itself as the game begins, or the world as it is by now. */
  showBeginning(isShown: boolean): void
  /** Where `win.play` begins a run now; `null` where there is nothing to play. */
  playPlace(): PlayPlace | null
  /** Show the map of the run again that lies below another page; `null` when the map is in front. */
  backToRun(): Promise<boolean> | null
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
  /** Who is in the run changed: one that is built in is the builder's alone when the last friend left. */
  friendsChanged(): void
  /** Hold the world one builds alone in, or let it go on. `false` where there is none to hold. */
  toggleHold(): boolean
}

/**
 * `win.play` — the playtest toggle. Stateful boolean: the FloatingPlay
 * button activates it, `activate` flips the state and `change-state`
 * forwards into the engine, whose `PlayerSystem` reveals and drives the
 * player actor in runtime and hides it again in editor mode. Its key works
 * on every page, so on one without an open map it does what that page offers.
 *
 * Its state says that a run is on, not that somebody plays here. Stop ends nothing:
 * the person here gets the tools, the world goes on with whoever is in it from other
 * devices (`changeHands`), and Play puts the tools away again. Only a game that
 * has come to its end is over with Stop. From another page Play leads back into the world that goes on, and
 * `win.play-from-start` is the way to a new one.
 *
 * `win.stop-for-all` sends the friends to wait for the next Play, and the builder goes on alone.
 */
export function installPlaytestActions(group: Gio.SimpleActionGroup, ctx: PlaytestActionsContext): Playtest {
  const play = Gio.SimpleAction.new_stateful('play', null, GLib.Variant.new_boolean(false))
  const running = () => play.get_state()?.get_boolean() ?? false
  const isBuilding = () => running() && ctx.isBuilding()
  const stopForAll = new Gio.SimpleAction({ name: 'stop-for-all', enabled: false })
  const hold = Gio.SimpleAction.new_stateful('hold-world', null, GLib.Variant.new_boolean(false))
  hold.set_enabled(false)
  const beginning = Gio.SimpleAction.new_stateful('show-beginning', null, GLib.Variant.new_boolean(false))
  beginning.set_enabled(false)
  const look = (atBeginning: boolean) => {
    beginning.set_enabled(isBuilding())
    beginning.set_state(GLib.Variant.new_boolean(atBeginning))
    ctx.showBeginning(atBeginning)
  }
  /** What can be done in a run that is built in follows from who is in it. */
  const sync = () => {
    // With Play the switch goes back: after the next Stop one sees the world one was just in.
    look(isBuilding() && beginning.get_state()!.get_boolean())
    stopForAll.set_enabled(isBuilding() && ctx.friendsAreIn())
    hold.set_enabled(isBuilding() && !ctx.friendsAreIn())
    hold.set_state(GLib.Variant.new_boolean(ctx.isWorldHeld()))
  }
  const build = (now: boolean) => {
    ctx.changeHands(now)
    sync()
  }
  const stop = () => play.change_state(GLib.Variant.new_boolean(false))
  const fromStart = () => group.activate_action('play-from-start', null)
  /** Put the tools away, on any page: the world goes on, so Play leads back into it. */
  const playOn = () => {
    const way = ctx.backToRun()
    if (way === null) build(false)
    else void way.then((isThere) => (isThere ? isBuilding() && build(false) : fromStart()))
  }
  play.connect('activate', () => {
    if (!running() && ctx.playPlace() === 'from-start') fromStart()
    else if (!running()) play.change_state(GLib.Variant.new_boolean(true))
    else if (isBuilding()) playOn()
    else if (ctx.isRunOver()) stop()
    else build(true)
  })
  const turn = (isPlaying: boolean, asSeveral = false) => {
    if (isPlaying && ctx.playPlace() !== 'here') return
    play.set_state(GLib.Variant.new_boolean(isPlaying))
    if (isPlaying) ctx.saveEdits()
    ctx.setRuntimeMode(isPlaying, asSeveral)
    ctx.setViewPlaying(isPlaying)
    sync()
  }
  play.connect('change-state', (_action, value) => turn(value!.get_boolean()))
  addAction(group, play)

  /** ■ beside the tools of somebody who builds in a run with friends. */
  stopForAll.connect('activate', () => ctx.letFriendsWait())
  addAction(group, stopForAll)

  /** ⏸ beside Play for somebody who builds alone. */
  hold.connect('activate', () => {
    ctx.holdWorld(!ctx.isWorldHeld())
    sync()
  })
  addAction(group, hold)

  /** In the view menu, as long as one builds in a run: outside of one the map is as the game begins anyway. */
  beginning.connect('change-state', (_action, value) => look(value!.get_boolean()))
  addAction(group, beginning)

  /** The game hears the same key itself; this is for a run whose focus is beside it. */
  const pause = new Gio.SimpleAction({ name: 'pause' })
  pause.connect('activate', () => {
    if (running()) ctx.togglePause()
  })
  addAction(group, pause)

  const begin = async (start: () => Promise<boolean>) => {
    ctx.saveEdits()
    play.set_state(GLib.Variant.new_boolean(true))
    const begun = await start().catch((error: unknown) => {
      console.error('[playtest] a new game could not begin:', error)
      return false
    })
    if (begun) ctx.setViewPlaying(true)
    else if (running()) play.change_state(GLib.Variant.new_boolean(false))
    sync()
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
      if (!isBuilding()) return
      ctx.friendsChanged()
      sync()
    },
    toggleHold: () => {
      if (!hold.get_enabled()) return false
      hold.activate(null)
      return true
    },
  }
}
