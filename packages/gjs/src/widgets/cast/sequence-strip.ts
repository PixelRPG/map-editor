import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { type AnimationFrame, pictureKey } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { discard, signalsOf } from '../../utils/discard.ts'
import type { GdkSpriteSetResource } from '../../sprite/index.ts'
import { CHIP_MIN_WIDTH, chipWidthForDuration } from './add-animation-dialog.model.ts'
import { framePaintable } from './frame-paintable.ts'

/** Height of a picture (px): a tall figure is drawn twice as high as it is wide. */
const CHIP_HEIGHT = 72

/**
 * The in-progress drag's payload, armed by the source (a chip, or a
 * swatch of the picker outside the strip) and read by the drop.
 */
type DragPayload = { kind: 'move'; from: number } | { kind: 'insert'; spriteId: number }

/**
 * Typed view of the signals {@link SequenceStrip} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface SequenceStripSignals extends Gtk.Box.SignalSignatures {
  'picture-selected': (index: number) => void
  'picture-moved': (from: number, gap: number) => void
  'picture-inserted': (gap: number, spriteId: number) => void
  'add-requested': () => void
  'remove-requested': () => void
  'play-toggled': () => void
}

/**
 * The pictures of an animation in playing order, ending in "+". It is
 * the timeline as well: longer pictures are wider, and the one on
 * screen is marked while the animation plays.
 *
 * A view only. It never changes the list; it says what a person asked
 * for, and the host answers with {@link setFrames} and {@link select}.
 *
 * A tap selects. With a mouse a picture can be dragged to another place;
 * on a touch screen the same movement scrolls the strip, and the buttons
 * below it move the picture. Keys on a picture: arrows select, Delete
 * removes, Space plays.
 */
export class SequenceStrip extends Gtk.Box {
  private _chips: Gtk.ToggleButton[] = []
  private _shown: string[] = []
  private _spriteSet: GdkSpriteSetResource | null = null
  private _selected = -1
  private _hadChipFocus = false
  private _dragPayload: DragPayload | null = null
  private _addButton: Gtk.Button

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgSequenceStrip',
        Signals: {
          'picture-selected': { param_types: [GObject.TYPE_INT] },
          // Drag-and-drop: the second argument of a move and the first of
          // an insert count GAPS (0 = before the first picture).
          'picture-moved': { param_types: [GObject.TYPE_INT, GObject.TYPE_INT] },
          'picture-inserted': { param_types: [GObject.TYPE_INT, GObject.TYPE_INT] },
          'add-requested': {},
          'remove-requested': {},
          'play-toggled': {},
        },
      },
      SequenceStrip,
    )
  }

  declare connect: GObject.SignalMethods<this, SequenceStripSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, SequenceStripSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, SequenceStripSignals>['emit']

  constructor() {
    super()
    this._addButton = new Gtk.Button({
      iconName: 'list-add-symbolic',
      tooltipText: _('Add a picture'),
      cssClasses: ['sequence-chip', 'sequence-add'],
      widthRequest: CHIP_MIN_WIDTH,
    })
    signalsOf(this._addButton).connect(this._addButton, 'clicked', () => this.emit('add-requested'))
    this._addDropTarget(this._addButton, () => this._chips.length)
    this.append(this._addButton)

    const keys = new Gtk.EventControllerKey()
    // Before the focused button: it would take Space as a click.
    keys.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
    signalsOf(this).connect(keys, 'key-pressed', (_k, keyval: number, _code: number, state: Gdk.ModifierType) =>
      this._onKey(keyval, state),
    )
    this.add_controller(keys)
  }

  /** Where the pictures come from; `null` shows empty chips. */
  setSpriteSet(spriteSet: GdkSpriteSetResource | null): void {
    this._spriteSet = spriteSet
    // Drawn again by the next `setFrames`: the same ids are other pictures now.
    this._shown = []
  }

  /**
   * Show this list. Chips are kept and re-dressed rather than rebuilt, so
   * a tapped button keeps its focus, and typing through a list does not
   * leave a pile of dead widgets for the collector.
   */
  setFrames(frames: readonly AnimationFrame[]): void {
    // The focused chip may be one that goes; `select` then hands the focus on.
    this._hadChipFocus = this._focusedChip() >= 0
    while (this._chips.length > frames.length) {
      const chip = this._chips.pop()
      if (chip) discard(this, chip)
    }
    while (this._chips.length < frames.length) this._addChip()
    this._chips.forEach((chip, i) => {
      const picture = chip.get_child() as Gtk.Picture
      picture.set_size_request(chipWidthForDuration(frames[i].duration), CHIP_HEIGHT)
      if (this._shown[i] === pictureKey(frames[i])) return
      picture.set_paintable(framePaintable(this._spriteSet, frames[i]))
    })
    this._shown = frames.map(pictureKey)
  }

  /** Mark the selected picture (`-1` = none) and take the keyboard focus along. */
  select(index: number): void {
    const hadFocus = this._hadChipFocus || this._focusedChip() >= 0
    this._hadChipFocus = false
    this._selected = index
    this._chips.forEach((chip, i) => {
      chip.set_active(i === index)
    })
    if (hadFocus) this.focusSelected()
  }

  /** Put the focus on the selected picture, or on "+" when there is none. */
  focusSelected(): void {
    this.selectedWidget.grab_focus()
  }

  /** What has to be on screen: the selected picture, or "+". */
  get selectedWidget(): Gtk.Widget {
    return this._chips[this._selected] ?? this._addButton
  }

  /** Mark the picture that is on screen while the animation plays; `-1` clears it. */
  setPlaying(index: number): void {
    this._chips.forEach((chip, i) => {
      if (i === index) chip.add_css_class('playing')
      else chip.remove_css_class('playing')
    })
  }

  /** The host's picker began to drag a sprite: a drop now inserts it. */
  armInsert(spriteId: number): void {
    this._dragPayload = { kind: 'insert', spriteId }
  }

  /** The picker's drag ended without a drop. */
  disarm(): void {
    this._dragPayload = null
  }

  private _addChip(): void {
    const index = this._chips.length
    const chip = new Gtk.ToggleButton({
      child: new Gtk.Picture({ contentFit: Gtk.ContentFit.CONTAIN, canShrink: true }),
      tooltipText: _('Picture %d').replace('%d', String(index + 1)),
      cssClasses: ['flat', 'sequence-chip'],
    })
    // One of the group is always pressed, so a tap on it cannot let go of it.
    if (this._chips[0]) chip.set_group(this._chips[0])
    signalsOf(chip).connect(chip, 'clicked', () => this.emit('picture-selected', index))
    chip.add_controller(this._buildDragSource(index, chip))
    this._addDropTarget(chip, (x) => (x > chip.get_width() / 2 ? index + 1 : index))
    this.insert_child_after(chip, this._chips[index - 1] ?? null)
    this._chips.push(chip)
  }

  private _buildDragSource(index: number, chip: Gtk.ToggleButton): Gtk.DragSource {
    const source = new Gtk.DragSource({ actions: Gdk.DragAction.MOVE })
    signalsOf(chip).connect(source, 'prepare', () => {
      // A finger scrolls. In a strip that fits, a swipe would move a picture by accident.
      if (source.get_current_event_device()?.get_source() === Gdk.InputSource.TOUCHSCREEN) return null
      this._dragPayload = { kind: 'move', from: index }
      const value = new GObject.Value()
      value.init(GObject.TYPE_INT)
      value.set_int(index)
      return Gdk.ContentProvider.new_for_value(value)
    })
    signalsOf(chip).connect(source, 'drag-begin', () => {
      const paintable = (chip.get_child() as Gtk.Picture).get_paintable()
      if (paintable) source.set_icon(paintable, 0, 0)
    })
    signalsOf(chip).connect(source, 'drag-end', () => this.disarm())
    return source
  }

  /** Accept a drop on `widget`; `gapAt` says before which picture it lands. */
  private _addDropTarget(widget: Gtk.Widget, gapAt: (x: number) => number): void {
    const target = new Gtk.DropTarget({ actions: Gdk.DragAction.COPY | Gdk.DragAction.MOVE })
    // A swatch carries a string, a chip its number; the armed payload decides.
    target.set_gtypes([GObject.TYPE_STRING, GObject.TYPE_INT])
    const ownGap = gapAt(0)
    const mark = (gap: number | null) => {
      widget.remove_css_class('drop-before')
      widget.remove_css_class('drop-after')
      if (gap !== null) widget.add_css_class(gap > ownGap ? 'drop-after' : 'drop-before')
    }
    const hover = (_t: Gtk.DropTarget, x: number) => {
      if (!this._dragPayload) return 0 as Gdk.DragAction
      mark(gapAt(x))
      return this._dragPayload.kind === 'insert' ? Gdk.DragAction.COPY : Gdk.DragAction.MOVE
    }
    signalsOf(widget).connect(target, 'enter', hover)
    signalsOf(widget).connect(target, 'motion', hover)
    signalsOf(widget).connect(target, 'leave', () => mark(null))
    signalsOf(widget).connect(target, 'drop', (_t: Gtk.DropTarget, _value: unknown, x: number) => {
      mark(null)
      const payload = this._dragPayload
      this._dragPayload = null
      if (!payload) return false
      if (payload.kind === 'insert') this.emit('picture-inserted', gapAt(x), payload.spriteId)
      else this.emit('picture-moved', payload.from, gapAt(x))
      return true
    })
    widget.add_controller(target)
  }

  private _focusedChip(): number {
    return this._chips.findIndex((chip) => chip.is_focus())
  }

  private _onKey(keyval: number, state: Gdk.ModifierType): boolean {
    const held = state & Gtk.accelerator_get_default_mod_mask()
    const focused = this._focusedChip()
    if (focused < 0) return false
    if (held === Gdk.ModifierType.ALT_MASK) return this._onMoveKey(keyval, focused)
    if (held) return false
    switch (keyval) {
      case Gdk.KEY_Left:
        if (focused > 0) this.emit('picture-selected', focused - 1)
        return true
      case Gdk.KEY_Right:
        if (focused === this._chips.length - 1) this._addButton.grab_focus()
        else this.emit('picture-selected', focused + 1)
        return true
      case Gdk.KEY_Delete:
      case Gdk.KEY_BackSpace:
        this.emit('remove-requested')
        return true
      case Gdk.KEY_space:
        this.emit('play-toggled')
        return true
      default:
        return false
    }
  }

  /** Alt and an arrow take the picture along, as the mouse does. */
  private _onMoveKey(keyval: number, from: number): boolean {
    if (keyval !== Gdk.KEY_Left && keyval !== Gdk.KEY_Right) return false
    const gap = keyval === Gdk.KEY_Left ? from - 1 : from + 2
    if (gap >= 0 && gap <= this._chips.length) this.emit('picture-moved', from, gap)
    return true
  }
}

GObject.type_ensure(SequenceStrip.$gtype)
