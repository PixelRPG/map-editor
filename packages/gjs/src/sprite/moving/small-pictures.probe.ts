/** The widget half of `small-pictures.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { type Picture, pictureOf } from '@pixelrpg/drawing'
import type { SpriteSetData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { discardOnceGone } from '../../utils/discard.ts'
import { textureOf } from '../../widgets/cast/drawing-picture.ts'
import { movingPicture } from '../../widgets/editor/moving-picture.ts'
import { InGameView } from '../../widgets/picture/in-game-view.ts'
import { MovementChoice } from '../../widgets/picture/movement-choice.ts'
import type { GroundOfPicture } from '../../widgets/picture/picture-moves.ts'
import { MovingCard } from '../../widgets/picture/moving-card.ts'
import { WalkButton, type WalkMoment } from '../../widgets/picture/walk-button.ts'
import { GdkSpriteSetResource } from '../resource/GdkSpriteSetResource.ts'
import { stepsClock } from './clock.ts'

export { hasDisplay } from '../../widgets/editor/pixel-probe.ts'

const STEP_MS = 100
const SIDE = 16
/** Longer than the clock looks for a page that slides in, and then several steps. */
const WHILE_MS = 500

/** Something small that moves, and what it shows now. */
interface Small {
  readonly widget: Gtk.Widget
  now(): unknown
  tap?(): void
}

const plain = (colour: string): Picture =>
  pictureOf({ rows: Array<string>(SIDE).fill('c'.repeat(SIDE)), colours: { c: colour } })
const STEPS = ['#aa2222', '#22aa22', '#2222aa'].map((colour) => ({ picture: plain(colour), ms: STEP_MS }))

function childOf<W extends Gtk.Widget>(root: Gtk.Widget, isIt: (one: Gtk.Widget) => one is W): W | null {
  if (isIt(root)) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = childOf(child, isIt)
    if (found) return found
  }
  return null
}

function rowOfThePicker(): Small {
  const data = {
    id: 'bell',
    name: 'Bell',
    spriteWidth: 4,
    spriteHeight: 4,
    columns: 2,
    rows: 1,
    sprites: [0, 1].map((id) => ({ id, col: id, row: 0 })),
  } as unknown as SpriteSetData
  const texture = textureOf({ data: new Uint8Array(128).fill(90), width: 8, height: 4 })
  const frames = [0, 1].map((spriteId) => ({ spriteId, duration: STEP_MS }))
  const image = movingPicture(GdkSpriteSetResource.fromTexture(data, texture), frames, 48)
  return { widget: image, now: () => image.get_paintable() }
}

function walkOnTheButton(steps: readonly WalkMoment[] = STEPS): Small & { button: WalkButton } {
  const view = new InGameView()
  const button = new WalkButton({ child: new Gtk.Label({ label: 'Walk' }) })
  const inside = view as unknown as { _moment: unknown }
  // Another list each time, as the page reads it.
  button.setWalk(() => [...steps], view)
  return { button, widget: button, now: () => inside._moment, tap: () => button.emit('clicked') }
}

/** Nobody drew a step of this walk yet. */
export function walkToDraw() {
  const steps: WalkMoment[] = []
  const { button, ...small } = walkOnTheButton(steps)
  return {
    small,
    draw() {
      steps.push(...STEPS)
      button.readAgain()
    },
  }
}

/** The steps somebody drew, on the last card, or with `ground` those of a whole pond. */
function cardsOfTheChoice(ground?: GroundOfPicture): Small {
  const choice = new MovementChoice({
    picture: STEPS[0].picture,
    moves: {
      read: () => ({ way: ground ? 'flows' : 'own', speed: 'usual' }),
      choose: () => {},
      own: () => (ground ? [] : STEPS),
      ground,
    },
    around: { tile: { width: SIDE, height: SIDE }, ground: null, hero: null },
    isGround: false,
  })
  const buttons = childOf(choice, (one) => one instanceof Gtk.FlowBox)
  const card = buttons && childOf(buttons.get_last_child() as Gtk.Widget, (one) => one instanceof MovingCard)
  return { widget: choice, now: () => card?.picture }
}

const POND: GroundOfPicture = {
  name: 'Pond',
  isOwn: false,
  isWhole: () => true,
  setWhole: () => {},
  standing: () => 0,
  sample: () => Array<Picture>(9).fill(STEPS[2].picture),
}

export const cardsOfAPond = () => cardsOfTheChoice(POND)

export const SMALL = {
  'a row of the animation picker': rowOfThePicker,
  'the walk on the drawing page': () => walkOnTheButton(),
  'the cards of a movement': () => cardsOfTheChoice(),
} as const

const settings = () => Gtk.Settings.get_default() as Gtk.Settings

/** The computer has more urgent things to do than what waits for an idle moment, but draws. Answers how to end it. */
export function keepBusy(): () => void {
  const source = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE - 50, () => GLib.SOURCE_CONTINUE)
  return () => void GLib.source_remove(source)
}

/** What the clock holds: what is on it after its page is gone would stay for ever. */
export const onTheClock = (): number => (stepsClock as unknown as { all: ReadonlySet<unknown> }).all.size

/** One of them at the top of a page that scrolls. */
export async function openSmall(make: () => Small, { isInPopover = false, isMoving = true } = {}) {
  Adw.init()
  const animations = settings().gtk_enable_animations
  settings().gtk_enable_animations = isMoving
  const small = make()
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
  const anchor = new Gtk.Label({ label: 'Below it', heightRequest: 2000, valign: Gtk.Align.END })
  const popover = isInPopover ? new Gtk.Popover({ child: small.widget, autohide: false }) : null
  if (!popover) box.append(small.widget)
  box.append(anchor)
  const scroller = new Gtk.ScrolledWindow({ child: box })
  const window = new Adw.Window({ content: scroller, defaultWidth: 360, defaultHeight: 300 })
  window.present()
  await until(() => anchor.get_mapped() && anchor.get_width() > 0)
  popover?.set_parent(scroller)
  popover?.popup()
  await until(() => small.widget.get_mapped() && small.widget.get_width() > 0)
  /** How often it shows something else in a while. That nothing happens can only be waited for. */
  const changes = async () => {
    let [count, last] = [0, small.now()]
    const end = Date.now() + WHILE_MS
    await until(() => {
      const now = small.now()
      if (now !== last) count++
      last = now
      return Date.now() > end
    })
    return count
  }
  return {
    small,
    /** Until nothing is left for the clock to do. */
    sleeps: () => until(() => !stepsClock.isGoing).then(() => !stepsClock.isGoing),
    isThere: () => small.widget.get_mapped(),
    /** Whether it begins to move, or moves on. */
    async moves() {
      const first = small.now()
      await until(() => small.now() !== first)
      return small.now() !== first
    },
    /** Whether it comes to rest and stays so. */
    async stands() {
      return (await this.sleeps()) && (await changes()) === 0
    },
    scrollTo: (y: number) => scroller.get_vadjustment().set_value(y),
    lessMotion: (isWanted: boolean) => {
      settings().gtk_enable_animations = !isWanted
    },
    openDialog() {
      const dialog = new Adw.Dialog({ child: new Gtk.Label({ label: 'Over it' }) })
      dialog.present(window)
      return () => dialog.force_close()
    },
    close() {
      discardOnceGone(small.widget)
      popover?.unparent()
      window.destroy()
      settings().gtk_enable_animations = animations
    },
  }
}
