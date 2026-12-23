import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { AnimationFrame, CharacterAnimation } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import type { GdkSpriteSetResource } from '../../sprite/index.ts'
import { chipWidthForDuration, DEFAULT_DURATION_MS, SEQUENCE_THUMB_SIZE } from './add-animation-dialog.model.ts'
import { AnimationDraft } from './animation-draft.ts'

/**
 * The in-progress drag's payload, armed by the source (a sequence chip or
 * a draggable picker swatch outside the strip) and read by a gap
 * drop-zone. `move` reorders the frame at `from`; `insert` adds a new
 * frame for `spriteId`.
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
  'frames-changed': () => void
  'duration-changed': () => void
}

/**
 * Horizontal strip of the animation's frame sequence, a view on the
 * {@link AnimationDraft} it holds while the dialog is open.
 *
 * Each frame renders as a chip: the sprite thumbnail (click selects; drag
 * onto a caret gap reorders) over a −/ms/+ duration stepper. Chip width
 * scales with the frame's duration so the strip reads as a timeline. A
 * caret gap is interleaved around every chip (gap `i` sits before frame
 * `i`), acting as a drop-zone that inserts a dragged picker swatch or
 * moves a dragged chip to that index.
 *
 * Emits `frames-changed` on a structural edit (append / remove / insert /
 * reorder / undo) and `duration-changed` when a stepper retimes one frame in
 * place — the host distinguishes them because a retime must not reset
 * playback position. Selecting a frame changes nothing and emits nothing.
 */
export class SequenceStrip extends Gtk.Box {
  private _draft = new AnimationDraft()
  private _spriteSet: GdkSpriteSetResource | null = null
  private _defaultDuration = DEFAULT_DURATION_MS
  private _dragPayload: DragPayload | null = null
  private _chips: Gtk.Button[] = []

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgSequenceStrip',
        Properties: {
          'default-duration': GObject.ParamSpec.int(
            'default-duration',
            'Default duration',
            'Duration (ms) a newly appended or inserted frame starts at',
            GObject.ParamFlags.READWRITE,
            1,
            10000,
            DEFAULT_DURATION_MS,
          ),
        },
        Signals: {
          // A frame was added, removed or reordered — the sequence's
          // shape changed, so playback restarts from the first frame.
          'frames-changed': {},
          // One frame was retimed in place; the sequence's shape is
          // unchanged, so the host retimes without seeking.
          'duration-changed': {},
        },
      },
      SequenceStrip,
    )
  }

  declare connect: GObject.SignalMethods<this, SequenceStripSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, SequenceStripSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, SequenceStripSignals>['emit']

  constructor() {
    // Orientation / spacing / alignment are declared in
    // `add-animation-dialog.blp`, where this strip is instantiated.
    super()
    this._rebuild()
  }

  get defaultDuration(): number {
    return this._defaultDuration ?? DEFAULT_DURATION_MS
  }

  // notify-only: read per USE, not per build — `_defaultDuration` seeds
  // the duration of frames appended or dropped from here on. Existing
  // chips carry their own duration, so a change deliberately does not
  // retime them; `_rebuild`'s `?? this._defaultDuration` is a fallback
  // for a frame that somehow has none, not a build-time capture.
  set defaultDuration(value: number) {
    if (this._defaultDuration === value) return
    this._defaultDuration = value
    this.notify('default-duration')
  }

  get frames(): readonly AnimationFrame[] {
    return this._draft.frames
  }

  /** The animation as it stands, under the id it is to be saved as. */
  buildAnimation(id: string): CharacterAnimation {
    return this._draft.build(id)
  }

  /** Index of the selected frame, `-1` when there is none. */
  get selectedIndex(): number {
    return this._draft.selected
  }

  get canUndo(): boolean {
    return this._draft.canUndo
  }

  /** Per-frame durations (ms) in sequence order — the timeline's model. */
  get durations(): number[] {
    return this._draft.durations
  }

  get frameCount(): number {
    return this._draft.frameCount
  }

  /** Start over on `animation` (`null` = an empty one). Silent — no signal is emitted. */
  open(animation: CharacterAnimation | null): void {
    this._draft = new AnimationDraft(animation)
    this._rebuild()
  }

  /** Sprite source for chip thumbnails; `null` renders empty chips. */
  setSpriteSet(spriteSet: GdkSpriteSetResource | null): void {
    this._spriteSet = spriteSet
    this._rebuild()
  }

  /** Append a sprite at the default duration (the picker's click path). */
  appendFrame(spriteId: number): void {
    this._announce(this._draft.append(spriteId, this._defaultDuration))
  }

  /** Take the selected frame out of the sequence. */
  removeSelected(): void {
    this._announce(this._draft.remove())
  }

  /** Take the last change back. */
  undo(): void {
    this._announce(this._draft.undo())
  }

  /** Set every frame's duration to `duration` ("Apply default to all"). */
  applyDurationToAll(duration: number): void {
    if (!this._draft.setAllDurations(duration)) return
    this._rebuild()
    this.emit('duration-changed')
  }

  /**
   * Arm an INSERT for the next gap drop — called by the host when a
   * draggable picker swatch starts its drag, so a caret drop adds a new
   * frame there instead of appending.
   */
  armInsert(spriteId: number): void {
    this._dragPayload = { kind: 'insert', spriteId }
  }

  /** Drop the armed payload (the picker's drag ended without a caret drop). */
  disarm(): void {
    this._dragPayload = null
  }

  /** Rebuild the chips and announce the change, if there was one. */
  private _announce(changed: boolean): void {
    if (!changed) return
    this._rebuild()
    this.emit('frames-changed')
  }

  private _rebuild(): void {
    // Drop existing chips before re-adding so removal + append produce
    // the same widget shape (no append-only growth).
    let child = this.get_first_child()
    while (child) {
      const next = child.get_next_sibling()
      this.remove(child)
      child = next
    }

    // Interleave a caret gap around every chip: gap 0, chip 0, gap 1, …,
    // chip n-1, gap n. Each gap is a drop-zone that inserts/moves a frame
    // AT that position (see `_buildGap`).
    this._chips = []
    this.append(this._buildGap(0))
    this._draft.frames.forEach((frame, i) => {
      this.append(this._buildChip(frame, i))
      this.append(this._buildGap(i + 1))
    })
  }

  private _select(index: number): void {
    if (!this._draft.select(index)) return
    this._chips.forEach((chip, i) => {
      if (i === index) chip.add_css_class('selected')
      else chip.remove_css_class('selected')
    })
  }

  /**
   * Build one caret gap. A thin drop-zone that accepts either a dragged
   * picker swatch (insert a new frame here) or a dragged chip (move the
   * frame here) — `gapIndex` is the insertion index. Highlights while a
   * drag hovers so the drop position reads as a caret.
   */
  private _buildGap(gapIndex: number): Gtk.Widget {
    const gap = new Gtk.Box({ cssClasses: ['timeline-caret'], valign: Gtk.Align.FILL })
    gap.set_size_request(8, -1)
    const drop = new Gtk.DropTarget({ actions: Gdk.DragAction.COPY | Gdk.DragAction.MOVE })
    // Accept both a picker swatch (string tile id) + a chip (int index); the
    // payload side-channel decides what to do, matching the repo's DnD style.
    drop.set_gtypes([GObject.TYPE_STRING, GObject.TYPE_INT])
    drop.connect('enter', () => {
      gap.add_css_class('drop-active')
      return this._dragPayload?.kind === 'insert' ? Gdk.DragAction.COPY : Gdk.DragAction.MOVE
    })
    drop.connect('leave', () => gap.remove_css_class('drop-active'))
    drop.connect('drop', () => {
      gap.remove_css_class('drop-active')
      return this._applyDrop(gapIndex)
    })
    gap.add_controller(drop)
    return gap
  }

  /**
   * Apply the armed drag payload at `gapIndex`: insert a new frame
   * (default duration) for a picker swatch, or move the dragged chip
   * there. Returns whether the drop was handled (GTK's `drop` contract).
   */
  private _applyDrop(gapIndex: number): boolean {
    const payload = this._dragPayload
    this._dragPayload = null
    if (!payload) return false
    this._announce(
      payload.kind === 'insert'
        ? this._draft.insert(gapIndex, payload.spriteId, this._defaultDuration)
        : this._draft.move(payload.from, gapIndex),
    )
    return true
  }

  /**
   * Build one chip: the frame's sprite thumbnail (click selects; drag it
   * onto a caret gap to reorder — the chip is a `Gtk.DragSource`, the gaps
   * are the drop-zones) stacked over a per-frame duration stepper. Click
   * and drag coexist — GTK suppresses the click once a press turns into a
   * drag.
   */
  private _buildChip(frame: AnimationFrame, index: number): Gtk.Box {
    const chip = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2 })

    const paintable = this._spriteSet?.getSprite(frame.spriteId)?.createPaintable({ keepAspectRatio: true }) ?? null
    const picture = new Gtk.Picture({
      contentFit: Gtk.ContentFit.CONTAIN,
      canShrink: true,
      widthRequest: chipWidthForDuration(frame.duration),
      heightRequest: SEQUENCE_THUMB_SIZE,
    })
    picture.set_paintable(paintable)

    const button = new Gtk.Button({
      tooltipText: _('Drag to reorder · click to select'),
      cssClasses: index === this._draft.selected ? ['flat', 'sequence-chip', 'selected'] : ['flat', 'sequence-chip'],
    })
    button.set_child(picture)
    button.connect('clicked', () => this._select(index))
    this._chips.push(button)
    button.add_controller(this._buildDragSource(index, paintable))

    chip.append(button)
    // Resize this chip live as its duration changes (timeline width),
    // without a full strip rebuild (which would destroy the stepper the
    // user is clicking).
    chip.append(
      this._buildDurationStepper(index, () => {
        picture.set_size_request(
          chipWidthForDuration(this._draft.frames[index]?.duration ?? this._defaultDuration),
          SEQUENCE_THUMB_SIZE,
        )
      }),
    )
    return chip
  }

  /**
   * Drag source arming a MOVE of this frame's index; a gap drop-zone
   * reads the payload + reorders. The dragged sprite shows as the icon.
   */
  private _buildDragSource(index: number, paintable: Gdk.Paintable | null): Gtk.DragSource {
    const dragSource = new Gtk.DragSource({ actions: Gdk.DragAction.MOVE })
    dragSource.connect('prepare', () => {
      this._dragPayload = { kind: 'move', from: index }
      const value = new GObject.Value()
      value.init(GObject.TYPE_INT)
      value.set_int(index)
      return Gdk.ContentProvider.new_for_value(value)
    })
    if (paintable) {
      const hotspot = Math.round(SEQUENCE_THUMB_SIZE / 2)
      dragSource.connect('drag-begin', () => dragSource.set_icon(paintable, hotspot, hotspot))
    }
    dragSource.connect('drag-end', () => {
      this._dragPayload = null
    })
    return dragSource
  }

  /**
   * Compact −/ms/+ stepper for one frame's duration. Adjusts the frame in
   * fixed steps (clamped) and announces a retime so the host can re-time
   * a mixed-duration loop without seeking.
   */
  private _buildDurationStepper(index: number, onChange: () => void): Gtk.Box {
    const row = new Gtk.Box({
      orientation: Gtk.Orientation.HORIZONTAL,
      spacing: 0,
      halign: Gtk.Align.CENTER,
      cssClasses: ['linked'],
    })
    const label = new Gtk.Label({ cssClasses: ['caption', 'numeric'], widthChars: 6 })
    const setLabel = () => label.set_label(`${this._draft.frames[index]?.duration ?? 0} ms`)
    const nudge = (steps: number) => {
      if (!this._draft.nudge(index, steps)) return
      setLabel()
      onChange()
      this.emit('duration-changed')
    }
    row.append(this._stepperButton('list-remove-symbolic', _('Shorter'), () => nudge(-1)))
    row.append(label)
    row.append(this._stepperButton('list-add-symbolic', _('Longer'), () => nudge(1)))
    setLabel()
    return row
  }

  private _stepperButton(iconName: string, tooltip: string, onClick: () => void): Gtk.Button {
    const button = new Gtk.Button({ iconName, cssClasses: ['flat', 'circular'], tooltipText: tooltip })
    button.connect('clicked', onClick)
    return button
  }
}

GObject.type_ensure(SequenceStrip.$gtype)
