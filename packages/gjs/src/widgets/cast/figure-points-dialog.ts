import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import {
  editedPoints,
  type Facing,
  pointsOf,
  type SetPoint,
  setPointIn,
  type SheetPoints,
  type SpriteSetData,
  withSetPoints,
} from '@pixelrpg/engine'
import { gettext as _, pgettext } from 'gettext'

import type { GdkSpriteSetResource } from '../../sprite/index.ts'
import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import { enterPressesBlue } from '../common/enter-presses.ts'
import { pixelsOf } from './drawing-picture.ts'
import { drawnSides } from './figure-points.model.ts'
import { PointCanvas, type PointedSide } from './point-canvas.ts'

/** A figure whose hand and head somebody puts right. */
export interface PointedFigure {
  readonly sides: readonly PointedSide[]
  /** What was put right before. */
  readonly points?: SheetPoints
}

/** How the page of a figure reads and keeps where its hand and head are. */
export interface FigurePointsHost {
  /** Whether anybody wears the sheet who holds things. */
  isAsked(spriteSetId: string): boolean
  read(spriteSetId: string): Promise<PointedFigure | null>
  /** From what the page began with to what it says now, so that a friend's points stay. */
  change(spriteSetId: string, from: SheetPoints | undefined, to: SheetPoints | undefined): void
  /** Calls `tell` whenever somebody else put the sheet right; answers with how to end it. */
  watch(spriteSetId: string, tell: (points: SheetPoints | undefined) => void): () => void
}

/**
 * The sides of the figure on `sheet` with what the game guesses about them; `null` while there is nothing to
 * look at. `data`: what the project says of it now, for the pictures of a sheet are kept from before an edit.
 */
export function pointedFigure(
  sheet: GdkSpriteSetResource | null,
  data: Pick<SpriteSetData, 'characterAnimations' | 'points'> | null | undefined = sheet?.data,
): PointedFigure | null {
  const { characterAnimations = [], points } = data ?? {}
  const pixels = new Map<unknown, Parameters<typeof pointsOf>[0]>()
  const sides = drawnSides(characterAnimations).flatMap(({ facing, spriteId, isMirrored }): PointedSide[] => {
    const sprite = sheet?.getSprite(spriteId)
    const texture = sprite?.sourceTexture
    if (!sprite || !texture) return []
    const { x, y, width, height } = sprite
    let seen = pixels.get(texture)
    if (!seen) {
      const { data: bytes, stride } = pixelsOf(texture)
      seen = { words: new Uint32Array(Uint8Array.from(bytes).buffer), width: (stride ?? 4 * texture.get_width()) / 4 }
      pixels.set(texture, seen)
    }
    const guess = pointsOf(seen, { x, y, width, height }, facing, isMirrored)
    if (!guess) return []
    const picture = sprite.createPaintable({ keepAspectRatio: true, mirrored: isMirrored })
    return [{ facing, width, height, picture, guess }]
  })
  return sides.length > 0 ? { sides, ...(points && { points }) } : null
}

/**
 * Where the hand and the head of a figure are, seen from each side somebody drew. The dots begin where the
 * game takes them to be; only what is moved is kept, and "As guessed" gives it back to the game.
 * What a friend or an assistant puts right meanwhile is shown at once, but for a dot that was moved here.
 */
export function presentFigurePoints(
  parent: Gtk.Widget,
  { sides, points }: PointedFigure,
  host: {
    save(from: SheetPoints | undefined, to: SheetPoints | undefined): void
    watch(tell: (points: SheetPoints | undefined) => void): () => void
  },
): Adw.Dialog {
  const dialog = new Adw.Dialog({ title: _('Hand and head'), contentWidth: 400 })
  let [began, now] = [points, points]
  let which: SetPoint = 'hand'

  const canvases = sides.map((side) => new PointCanvas(side))
  const guessed = new Gtk.Button({
    name: 'guessed',
    label: _('As guessed'),
    halign: Gtk.Align.CENTER,
    cssClasses: ['pill'],
  })
  const hint = new Gtk.Label({ wrap: true, justify: Gtk.Justification.CENTER })
  const words = {
    hand: { name: _('Hand'), hint: _('Things are held here.') },
    head: { name: _('Head'), hint: _('Hats sit here, and what somebody carries.') },
  }
  const show = () => {
    hint.set_label(`${words[which].hint} ${_('Drag the dot or use the arrow keys.')}`)
    for (const canvas of canvases) {
      const { facing, width, guess } = canvas.side
      canvas.showPoint(which, withSetPoints(guess, now, { facing, width })[which])
      const name = `${words[which].name}, ${sideName(facing, sides)}`
      canvas.update_property([Gtk.AccessibleProperty.LABEL], [name])
    }
    showGuessed()
  }
  const showGuessed = () => guessed.set_sensitive(sides.some(({ facing }) => now?.[facing]?.[which] !== undefined))

  const kinds = new Adw.ToggleGroup({ homogeneous: true, halign: Gtk.Align.CENTER })
  for (const name of ['hand', 'head'] as const) kinds.add(new Adw.Toggle({ name, label: words[name].name }))
  kinds.set_active_name(which)
  signalsOf(kinds).connect(kinds, 'notify::active-name', () => {
    which = kinds.get_active_name() === 'head' ? 'head' : 'hand'
    show()
  })

  const pictures = new Adw.WrapBox({ childSpacing: 12, lineSpacing: 12, align: 0.5 })
  for (const canvas of canvases) {
    signalsOf(canvas).connect(canvas, 'moved', () => {
      now = setPointIn(now, canvas.side.facing, which, canvas.place)
      showGuessed()
    })
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })
    box.append(canvas)
    box.append(new Gtk.Label({ label: sideName(canvas.side.facing, sides), cssClasses: ['caption'] }))
    pictures.append(box)
  }
  signalsOf(guessed).connect(guessed, 'clicked', () => {
    // The button goes grey under the finger; the keyboard goes on at the first picture.
    canvases[0]?.grab_focus()
    for (const { facing } of sides) now = setPointIn(now, facing, which, null)
    show()
  })

  const page = new Gtk.Box({
    orientation: Gtk.Orientation.VERTICAL,
    spacing: 18,
    marginTop: 12,
    marginBottom: 24,
    marginStart: 12,
    marginEnd: 12,
  })
  for (const part of [kinds, hint, pictures, guessed]) page.append(part)

  const cancel = new Gtk.Button({ name: 'cancel', label: _('Cancel') })
  const save = new Gtk.Button({ name: 'save', label: _('Save'), cssClasses: ['suggested-action'] })
  signalsOf(cancel).connect(cancel, 'clicked', () => dialog.close())
  signalsOf(save).connect(save, 'clicked', () => {
    host.save(began, now)
    dialog.close()
  })
  // No title: on a phone it is cut off between the two buttons, and the switch below says the same.
  const header = new Adw.HeaderBar({ showStartTitleButtons: false, showEndTitleButtons: false, showTitle: false })
  header.pack_start(cancel)
  header.pack_end(save)
  const scrolls = new Gtk.ScrolledWindow({
    child: page,
    hscrollbarPolicy: Gtk.PolicyType.NEVER,
    propagateNaturalHeight: true,
  })
  const view = new Adw.ToolbarView({ content: scrolls })
  view.add_top_bar(header)
  dialog.set_child(view)
  show()
  const stop = host.watch((others) => {
    now = editedPoints(others, began, now)
    began = others
    show()
  })
  signalsOf(dialog).connect(dialog, 'closed', stop)
  discardWhenClosed(enterPressesBlue(dialog)).present(parent)
  return dialog
}

function sideName(facing: Facing, sides: readonly PointedSide[]): string {
  if (facing === 'down') return pgettext('side of a figure', 'Front')
  if (facing === 'up') return pgettext('side of a figure', 'Back')
  const areBoth = sides.filter((side) => side.facing === 'left' || side.facing === 'right').length > 1
  if (!areBoth) return pgettext('side of a figure', 'Side')
  return facing === 'left' ? _('Left') : _('Right')
}
