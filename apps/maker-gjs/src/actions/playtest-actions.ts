import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type { PlayPlace } from '../services/play-from-start.ts'
import { addAction } from './action-registry.ts'

/** What the playtest toggle needs from the window. */
export interface PlaytestActionsContext {
  /** Write unsaved edits before runtime so a crash mid-playtest can't lose work. */
  saveEdits(): void
  /**
   * Swap `EditorModeComponent` ↔ `RuntimeModeComponent` on the active scene. `asSeveral`: with those
   * who played the last such run, or the question who plays along.
   */
  setRuntimeMode(playing: boolean, asSeveral: boolean): void
  /** Pause the run, or go on with it. */
  togglePause(): void
  /** Swap the FloatingPlay pill's icon + label. */
  setViewPlaying(playing: boolean): void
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

/**
 * `win.play` — the playtest toggle. Stateful boolean: the FloatingPlay
 * button activates it, `activate` flips the state and `change-state`
 * forwards into the engine, whose `PlayerSystem` reveals and drives the
 * player actor in runtime and hides it again in editor mode. Its key works
 * on every page, so on one without an open map it does what that page offers.
 */
export function installPlaytestActions(
  group: Gio.SimpleActionGroup,
  ctx: PlaytestActionsContext,
): {
  play: Gio.SimpleAction
  playAsSeveral: Gio.SimpleAction
  /** Begin a run in another way, like from a save. `start` says whether one began. */
  begin(start: () => Promise<boolean>): Promise<boolean>
} {
  const play = Gio.SimpleAction.new_stateful('play', null, GLib.Variant.new_boolean(false))
  const running = () => play.get_state()?.get_boolean() ?? false
  play.connect('activate', () => {
    if (!running() && ctx.playPlace() === 'from-start') group.activate_action('play-from-start', null)
    else play.change_state(GLib.Variant.new_boolean(!running()))
  })
  const turn = (isPlaying: boolean, asSeveral = false) => {
    if (isPlaying && ctx.playPlace() !== 'here') return
    play.set_state(GLib.Variant.new_boolean(isPlaying))
    if (isPlaying) ctx.saveEdits()
    ctx.setRuntimeMode(isPlaying, asSeveral)
    ctx.setViewPlaying(isPlaying)
  }
  play.connect('change-state', (_action, value) => turn(value!.get_boolean()))
  addAction(group, play)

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

  return { play, playAsSeveral, begin }
}
