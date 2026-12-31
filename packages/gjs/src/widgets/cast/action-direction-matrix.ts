import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import {
  CARRY_ANIMATIONS,
  type CharacterAnimation,
  type CharacterDefinition,
  type MirrorSide,
  REQUIRED_ROLES,
  SHOWN_ANIMATIONS,
  sidesToMirror,
} from '@pixelrpg/engine'
import { gettext as _, ngettext } from 'gettext'

import { quietTip } from '../../utils/quiet-tip.ts'
import type { GdkSpriteSetResource } from '../../sprite/index.ts'
import { discardChildren, signalsOf } from '../../utils/discard.ts'
import { secondsText } from '../common/seconds-text.ts'
import { SignalScope } from '../../utils/signal-scope.ts'
import {
  type CellAction,
  type CellState,
  cellMenuActions,
  cellState,
  cellTapIntent,
  GRID_SPACING,
  gridFits,
  mirroredSide,
} from './animation-cell.model.ts'
import { framePaintable } from './frame-paintable.ts'

/** Actions (rows) and directions (columns) of the `<state>-<direction>` ids, for the usual pictures and with a thing in the hands. */
const ACTIONS = ['idle', 'walk'] as const
const CARRY_ACTIONS = ['carry', 'carry-walk'] as const
type Action = (typeof ACTIONS)[number] | (typeof CARRY_ACTIONS)[number]
const DIRECTIONS: { id: string; glyph: string; label: () => string }[] = [
  { id: 'up', glyph: '↑', label: () => _('Up') },
  { id: 'down', glyph: '↓', label: () => _('Down') },
  { id: 'left', glyph: '←', label: () => _('Left') },
  { id: 'right', glyph: '→', label: () => _('Right') },
]
const CELL_THUMB = 48

/**
 * Typed view of the signals {@link ActionDirectionMatrix} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface ActionDirectionMatrixSignals extends Adw.Bin.SignalSignatures {
  'animation-selected': (animationId: string) => void
  'edit-animation-requested': (animationId: string) => void
  'add-animation-requested': () => void
  'clear-animation-requested': (animationId: string) => void
  'mirror-requested': (side: string) => void
}

const MIRROR_LABELS: Record<MirrorSide, () => string> = {
  left: () => _('Make left from right'),
  right: () => _('Make right from left'),
}

const MIRRORED_CAPTIONS: Record<MirrorSide, () => string> = {
  left: () => _('The left side in a mirror'),
  right: () => _('The right side in a mirror'),
}

/** The cells of some actions: a grid, and the same as one list per action where that is too wide. */
interface CellTable {
  readonly actions: readonly Action[]
  readonly grid: Gtk.Grid
  readonly lists: Gtk.Box
  readonly layout: Gtk.Stack
}

function newCellTable(actions: readonly Action[]): CellTable {
  const grid = new Gtk.Grid({ columnSpacing: GRID_SPACING, rowSpacing: GRID_SPACING, columnHomogeneous: true })
  const lists = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 })
  const layout = new Gtk.Stack({ hhomogeneous: false, vhomogeneous: false })
  layout.add_named(grid, 'grid')
  layout.add_named(lists, 'list')
  layout.set_visible_child_name('list')
  return { actions, grid, lists, layout }
}

const CELL_ACTION_LABELS: Record<CellAction, () => string> = {
  edit: () => _('Edit pictures…'),
  play: () => _('Play'),
  clear: () => _('Clear'),
}

/**
 * Action×Direction animation matrix — the design's replacement for the
 * flat 8-row {@link AnimationList} (soll-character). A direction header row
 * and one row per action (Idle / Walk); every cell previews the role's first
 * frame + its "N frames · Σms" and marks the required roles filled at a
 * glance ("✓ 8/8").
 *
 * A filled cell carries a "⋯" menu (Edit pictures… / Play / Clear), an empty
 * one a "+" button; tapping a filled cell previews it, Enter on a focused
 * cell opens the editor. There is deliberately no double-click path.
 *
 * Four direction columns do not fit a phone at a tappable size, so below
 * {@link gridFits} the same cells render as one boxed list per action.
 *
 * A second table, "With something in the hands", is for whoever can carry
 * ({@link canCarry}) and for a figure that has such pictures already. The
 * game does without them, so none of them is ever missing.
 *
 * Reuses {@link AnimationList}'s signal vocabulary so it is a drop-in in
 * the host wiring:
 * - `animation-selected(id)` — tap or "Play" (drives the live preview)
 * - `edit-animation-requested(id)` — "Edit pictures…", "+", or Enter
 * - `add-animation-requested` — the "Add custom animation…" button
 * - `clear-animation-requested(id)` — "Clear" (the host offers Undo)
 * - `mirror-requested(side)` — "Make left from right" and back, shown while
 *   nobody has drawn that side (the host offers Undo)
 */
export class ActionDirectionMatrix extends Adw.Bin {
  private _signals = new SignalScope()
  private _character: CharacterDefinition | null = null
  private _fullView = false
  private _spriteSet: GdkSpriteSetResource | null = null
  private _activeId: string | null = null
  private _cellsById = new Map<string, Gtk.Box>()
  /** What a cell is called, as the words above and beside the grid say it. */
  private _cellNames = new Map<string, string>()
  private _states = new Map<string, CellState>()
  private _rowsById = new Map<string, Gtk.Widget>()
  private _menuButtons = new Map<string, Gtk.MenuButton[]>()

  private _canCarry = false
  private _usual = newCellTable(ACTIONS)
  private _carrying = newCellTable(CARRY_ACTIONS)
  private _carryBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, marginTop: 6 })
  private _statusPill = new Gtk.Label({ cssClasses: ['caption-heading'] })
  private _mirrorButtons = new Map<MirrorSide, Gtk.Button>()
  private _customBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 })
  private _customHeading = new Gtk.Label({
    label: _('Custom'),
    halign: Gtk.Align.START,
    marginTop: 6,
    cssClasses: ['caption-heading', 'dim-label'],
  })

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgActionDirectionMatrix',
        Signals: {
          'animation-selected': { param_types: [GObject.TYPE_STRING] },
          'edit-animation-requested': { param_types: [GObject.TYPE_STRING] },
          'add-animation-requested': {},
          'clear-animation-requested': { param_types: [GObject.TYPE_STRING] },
          'mirror-requested': { param_types: [GObject.TYPE_STRING] },
        },
      },
      ActionDirectionMatrix,
    )
  }

  declare connect: GObject.SignalMethods<this, ActionDirectionMatrixSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, ActionDirectionMatrixSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, ActionDirectionMatrixSignals>['emit']

  constructor() {
    super()
    const root = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 })

    // With large letters a phone has no room for both side by side.
    const header = new Adw.WrapBox({ childSpacing: 10, lineSpacing: 4, justify: Adw.JustifyMode.SPREAD })
    header.append(new Gtk.Label({ label: _('Animations'), xalign: 0, cssClasses: ['title-4'] }))
    header.append(this._statusPill)
    root.append(header)

    const hint = new Gtk.Label({
      label: _('Tap one to see it move at the top. Its menu changes the pictures.'),
      halign: Gtk.Align.START,
      xalign: 0,
      // A longer translation must wrap, not widen the pane past a phone-width breakpoint bin.
      wrap: true,
      cssClasses: ['caption', 'dim-label'],
    })
    root.append(hint)

    root.append(this._usual.layout)
    for (const side of ['left', 'right'] as const) root.append(this._mirrorButton(side))
    this._fillCarryBox()
    root.append(this._carryBox)

    root.append(this._customHeading)
    root.append(this._customBox)

    const addButton = new Gtk.Button({
      child: new Gtk.Label({ label: _('Add custom animation…'), wrap: true, xalign: 0 }),
      cssClasses: ['flat', 'anim-matrix-add'],
      halign: Gtk.Align.START,
    })
    addButton.connect('clicked', () => this.emit('add-animation-requested'))
    root.append(addButton)

    this.set_child(root)
    for (const table of this._tables) this._buildGridSkeleton(table)
  }

  private get _tables(): readonly CellTable[] {
    return [this._usual, this._carrying]
  }

  private _fillCarryBox(): void {
    const words = [
      new Gtk.Label({ label: _('With something in the hands'), cssClasses: ['title-4'] }),
      new Gtk.Label({
        label: _('Your game works without these. Then the thing is just drawn over the head.'),
        cssClasses: ['caption', 'dim-label'],
      }),
    ]
    for (const label of words) {
      label.set_xalign(0)
      label.set_wrap(true)
      this._carryBox.append(label)
    }
    this._carryBox.append(this._carrying.layout)
  }

  vfunc_map(): void {
    super.vfunc_map()
    // `vfunc_size_allocate` would not do: `Adw.Bin` has a layout manager, so GTK never calls it.
    const surface = this.get_native()?.get_surface()
    if (surface) this._signals.connect(surface, 'layout', () => this._fitLayout())
    this._fitLayout()
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    super.vfunc_unmap()
  }

  /**
   * The width the pane grants decides the layout (not a window breakpoint: at
   * desktop the pane is only part of the split). Both layouts' minimums are far
   * below the threshold, so the allocation never feeds back.
   */
  private _fitLayout(): void {
    const width = this.get_width()
    if (width <= 0) return
    const name = gridFits(width) ? 'grid' : 'list'
    for (const { layout } of this._tables) {
      if (layout.get_visible_child_name() !== name) layout.set_visible_child_name(name)
    }
  }

  /** Populate from a character + its (sheet-owned) animations. */
  setCharacter(character: CharacterDefinition | null, spriteSet: GdkSpriteSetResource | null = null): void {
    this._character = character
    this._spriteSet = spriteSet
    this._rebuild()
  }

  /** Whether the figure on the page ever has something in the hands: heroes do, in a game where one can carry. */
  set canCarry(value: boolean) {
    if (this._canCarry === value) return
    this._canCarry = value
    this._rebuild()
  }

  /** In the simple view the cells count pictures, and leave the time to the page of the pictures. */
  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this._rebuild()
  }

  /** Refresh after the host mutated the underlying animations. */
  refresh(): void {
    this._rebuild()
  }

  /** External selection sync (from the preview) — highlight only, no signal. */
  setActiveAnimation(animId: string | null): void {
    if (this._activeId === animId) return
    this._activeId = animId
    this._applyHighlight()
  }

  /**
   * Scroll a cell's "⋯" into view and open its menu — the driveable twin of a
   * tap on it (`win.show-animation-menu`). `false` when the cell is empty or unknown.
   */
  popupCellMenu(animId: string): boolean {
    if (this._states.get(animId)?.kind !== 'filled') return false
    const find = () => this._menuButtons.get(animId)?.find((b) => b.get_mapped())
    // The page may still be sliding in (phone) or rebuilding its cells, so
    // poll for the mapped button instead of trusting a single lookup.
    let tries = 0
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
      const button = find()
      if (!button) return ++tries < 30 ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE
      // Focus alone does not scroll a pane that is not laid out yet, and a
      // popover would anchor off-screen — scroll explicitly, then open a beat later.
      const adj = (button.get_ancestor(Gtk.ScrolledWindow.$gtype) as Gtk.ScrolledWindow | null)?.get_vadjustment()
      adj?.set_value(adj.get_upper() - adj.get_page_size())
      button.grab_focus()
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, 700, () => {
        find()?.popup()
        return GLib.SOURCE_REMOVE
      })
      return GLib.SOURCE_REMOVE
    })
    return true
  }

  private _mirrorButton(side: MirrorSide): Gtk.Button {
    const button = new Gtk.Button({
      child: new Adw.ButtonContent({ iconName: 'object-flip-horizontal-symbolic', label: MIRROR_LABELS[side]() }),
      halign: Gtk.Align.START,
    })
    button.connect('clicked', () => this.emit('mirror-requested', side))
    this._mirrorButtons.set(side, button)
    return button
  }

  private _buildGridSkeleton({ grid, actions }: CellTable): void {
    // Header row: empty corner + direction labels.
    grid.attach(new Gtk.Label({ label: '' }), 0, 0, 1, 1)
    DIRECTIONS.forEach((d, i) => {
      const label = new Gtk.Label({
        label: `${d.glyph} ${d.label()}`,
        cssClasses: ['caption-heading', 'dim-label'],
      })
      grid.attach(label, i + 1, 0, 1, 1)
    })
    // Action rows: label + one cell per direction.
    actions.forEach((action, r) => {
      const rowLabel = new Gtk.Label({
        label: this._actionLabel(action),
        halign: Gtk.Align.START,
        cssClasses: ['heading'],
      })
      grid.attach(rowLabel, 0, r + 1, 1, 1)
      DIRECTIONS.forEach((d, c) => {
        const roleId = `${action}-${d.id}`
        const cell = this._buildCell(roleId)
        this._cellsById.set(roleId, cell)
        const usual = `${this._actionLabel(action)}, ${d.label()}`
        const name = actions === CARRY_ACTIONS ? `${_('With something in the hands')}, ${usual}` : usual
        this._cellNames.set(roleId, name)
        cell.update_property([Gtk.AccessibleProperty.LABEL], [name])
        grid.attach(cell, c + 1, r + 1, 1, 1)
      })
    })
  }

  private _actionLabel(action: Action): string {
    return action === 'idle' || action === 'carry' ? _('Idle') : _('Walk')
  }

  /**
   * A plain focusable box (not a GtkButton): the "⋯" / "+" button inside must
   * stay its own tap target, and a button parent would swallow it. A tap
   * selects (or starts filling an empty cell); Enter opens the editor.
   */
  private _buildCell(roleId: string): Gtk.Box {
    const cell = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      cssClasses: ['anim-matrix-cell'],
      focusable: true,
    })
    const click = new Gtk.GestureClick()
    click.set_button(1)
    click.connect('released', () => this._tap(roleId))
    cell.add_controller(click)
    this._addEnterKey(cell, roleId)
    return cell
  }

  private _tap(animId: string): void {
    const state = this._states.get(animId) ?? { kind: 'empty' as const }
    this.emit(cellTapIntent(state) === 'select' ? 'animation-selected' : 'edit-animation-requested', animId)
  }

  /** Enter on the focused widget itself (not on a button inside it) opens the editor. */
  private _addEnterKey(widget: Gtk.Widget, animId: string): void {
    const key = new Gtk.EventControllerKey()
    key.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
    signalsOf(widget).connect(key, 'key-pressed', (_c, keyval) => {
      if (keyval !== Gdk.KEY_Return && keyval !== Gdk.KEY_KP_Enter) return false
      if ((widget.get_root() as Gtk.Root | null)?.get_focus() !== widget) return false
      this.emit('edit-animation-requested', animId)
      return true
    })
    widget.add_controller(key)
  }

  private _animations(): CharacterAnimation[] {
    if (!this._character) return []
    return this._spriteSet?.data?.characterAnimations ?? this._character.animations ?? []
  }

  private _clear(box: Gtk.Box): void {
    discardChildren(box)
  }

  private _rebuild(): void {
    const anims = this._animations()
    const byId = new Map(anims.map((a) => [a.id, a]))
    const giveFocusBack = this._holdFocus()
    this._rowsById.clear()
    this._menuButtons.clear()

    // Fill each cell, and mirror it as a row of the phone layout.
    for (const roleId of this._cellsById.keys()) this._states.set(roleId, cellState(byId.get(roleId)))
    for (const [roleId, cell] of this._cellsById) {
      const state = this._states.get(roleId) as CellState
      this._clear(cell)
      cell.append(this._cellContent(roleId, byId, state))
      const words = `${this._cellNames.get(roleId)}, ${this._captionFor(roleId, state)}`
      cell.update_property([Gtk.AccessibleProperty.LABEL], [words])
    }
    for (const table of this._tables) this._fillLists(table, byId)
    this._carryBox.set_visible(this._canCarry || CARRY_ANIMATIONS.some((id) => this._isFilled(id)))

    const offered = sidesToMirror(anims)
    for (const [side, button] of this._mirrorButtons) button.set_visible(offered.includes(side))

    // Status pill — required-role coverage.
    const missing = REQUIRED_ROLES.filter((id) => !this._isFilled(id)).length
    this._statusPill.set_label(
      missing === 0
        ? _('All pictures are there')
        : ngettext('%d picture is missing', '%d pictures are missing', missing).replace('%d', String(missing)),
    )
    this._statusPill.remove_css_class('success')
    this._statusPill.remove_css_class('warning')
    this._statusPill.add_css_class(missing === 0 ? 'success' : 'warning')

    // Custom animations: those the game shows only where somebody asks for them.
    this._clear(this._customBox)
    const customAnims = anims.filter((a) => !SHOWN_ANIMATIONS.includes(a.id)).sort((a, b) => a.id.localeCompare(b.id))
    this._customHeading.set_visible(customAnims.length > 0)
    if (customAnims.length > 0) {
      const list = this._newList()
      for (const anim of customAnims) list.append(this._buildRow(anim.id, anim.id, byId, cellState(anim)))
      this._customBox.append(list)
    }

    this._applyHighlight()
    giveFocusBack()
  }

  private _isFilled(animId: string): boolean {
    return this._states.get(animId)?.kind === 'filled'
  }

  private _fillLists({ actions, lists }: CellTable, byId: ReadonlyMap<string, CharacterAnimation>): void {
    this._clear(lists)
    for (const action of actions) {
      lists.append(
        new Gtk.Label({ label: this._actionLabel(action), halign: Gtk.Align.START, cssClasses: ['heading'] }),
      )
      const list = this._newList()
      for (const { id, glyph, label } of DIRECTIONS) {
        const roleId = `${action}-${id}`
        list.append(this._buildRow(roleId, `${glyph} ${label()}`, byId, this._states.get(roleId) as CellState))
      }
      lists.append(list)
    }
  }

  /** The side an empty cell is a mirror of, as the game shows it. */
  private _mirrorOf(animId: string): MirrorSide | null {
    return this._isFilled(animId) ? null : mirroredSide(animId, (id) => this._isFilled(id))
  }

  /**
   * Keep the focus on the same cell over a rebuild. GTK would give it to the
   * first row there is, and scroll the page there. Returns what puts it back.
   */
  private _holdFocus(): () => void {
    const root = this.get_root()
    const focus = root?.get_focus()
    if (!root || !focus?.is_ancestor(this)) return () => {}
    const holds = (widget: Gtk.Widget) => focus === widget || focus.is_ancestor(widget)
    const onMenu = [...this._menuButtons].find(([, buttons]) => buttons.some(holds))
    const cell = onMenu ?? [...this._rowsById].find(([, row]) => holds(row))
    if (!cell) return () => {}
    root.set_focus(null)
    const [animId] = cell
    return () => {
      const next = onMenu ? this._menuButtons.get(animId)?.find((button) => button.get_mapped()) : null
      const to = next ?? this._rowsById.get(animId)
      to?.grab_focus()
    }
  }

  private _newList(): Gtk.ListBox {
    return new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, cssClasses: ['boxed-list', 'anim-matrix-list'] })
  }

  private _thumb(animId: string, byId: ReadonlyMap<string, CharacterAnimation>, size: number): Gtk.Picture {
    const mirror = this._mirrorOf(animId)
    const first = byId.get(mirror ? animId.replace(/left$|right$/, mirror) : animId)?.frames[0]
    const thumb = new Gtk.Picture({
      contentFit: Gtk.ContentFit.CONTAIN,
      widthRequest: size,
      heightRequest: size,
      halign: Gtk.Align.CENTER,
      valign: Gtk.Align.CENTER,
    })
    if (first && this._spriteSet) {
      const frame = mirror ? { ...first, mirrored: !first.mirrored } : first
      thumb.set_paintable(framePaintable(this._spriteSet, frame))
    }
    // Pale: it is what the game shows, and still a place for a picture of its own.
    if (mirror) thumb.set_opacity(0.5)
    return thumb
  }

  private _captionFor(animId: string, state: CellState, separator = ' · '): string {
    const mirror = this._mirrorOf(animId)
    if (mirror) return MIRRORED_CAPTIONS[mirror]()
    if (state.kind === 'empty') return _('Empty')
    const pictures = ngettext('%n picture', '%n pictures', state.frames).replace('%n', String(state.frames))
    // For one picture the time says nothing.
    if (!this._fullView || state.frames === 1) return pictures
    return `${pictures}${separator}${secondsText(state.durationMs)}`
  }

  /** "⋯" with Edit pictures… / Play / Clear. Its own action group keeps each button's target its own id. */
  private _menuButton(animId: string, state: CellState): Gtk.MenuButton {
    const group = new Gio.SimpleActionGroup()
    const menu = new Gio.Menu()
    for (const action of cellMenuActions(state)) {
      const act = new Gio.SimpleAction({ name: action })
      act.connect('activate', () => this._runCellAction(action, animId))
      group.add_action(act)
      menu.append(CELL_ACTION_LABELS[action](), `cell.${action}`)
    }
    const button = new Gtk.MenuButton({
      iconName: 'view-more-symbolic',
      menuModel: menu,
      tooltipText: _('Animation options'),
      cssClasses: ['flat', 'circular', 'anim-matrix-action'],
      valign: Gtk.Align.CENTER,
    })
    quietTip(button)
    button.insert_action_group('cell', group)
    // Buttons sit at a cell's or row's right edge: grow the menu leftwards so a phone window never clips it.
    button.get_popover()?.set_halign(Gtk.Align.END)
    this._menuButtons.set(animId, [...(this._menuButtons.get(animId) ?? []), button])
    return button
  }

  private _addButton(animId: string): Gtk.Button {
    const button = new Gtk.Button({
      iconName: 'list-add-symbolic',
      tooltipText: _('Add pictures'),
      cssClasses: ['flat', 'circular', 'anim-matrix-action'],
      valign: Gtk.Align.CENTER,
    })
    button.connect('clicked', () => this.emit('edit-animation-requested', animId))
    return button
  }

  private _actionButton(animId: string, state: CellState): Gtk.Widget {
    return state.kind === 'empty' ? this._addButton(animId) : this._menuButton(animId, state)
  }

  private _runCellAction(action: CellAction, animId: string): void {
    if (action === 'edit') this.emit('edit-animation-requested', animId)
    else if (action === 'play') this.emit('animation-selected', animId)
    else this.emit('clear-animation-requested', animId)
  }

  private _cellContent(animId: string, byId: ReadonlyMap<string, CharacterAnimation>, state: CellState): Gtk.Widget {
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, marginTop: 6, marginBottom: 6 })
    // A picture asks for its own size, and would take the room that a longer caption beside it makes.
    const thumb = this._thumb(animId, byId, CELL_THUMB)
    box.append(new Adw.Clamp({ orientation: Gtk.Orientation.VERTICAL, maximumSize: CELL_THUMB, child: thumb }))
    box.append(
      new Gtk.Label({
        label: this._captionFor(animId, state, '\n'),
        justify: Gtk.Justification.CENTER,
        wrap: true,
        maxWidthChars: 12,
        cssClasses: ['caption', 'dim-label'],
        // Two short lines ("4 frames" / "800 ms"): the longest word, not the
        // whole caption, sets the cell's minimum width, so the five-column
        // grid stays narrow enough for a 360 px window.
      }),
    )
    // Corner button over the cell: costs no width, so the grid's floor stays low.
    const action = this._actionButton(animId, state)
    action.set_halign(Gtk.Align.END)
    action.set_valign(Gtk.Align.START)
    const overlay = new Gtk.Overlay({ child: box })
    overlay.add_overlay(action)
    return overlay
  }

  /** A row of the one-list-per-action layout (and of the custom list). */
  private _buildRow(
    animId: string,
    title: string,
    byId: ReadonlyMap<string, CharacterAnimation>,
    state: CellState,
  ): Adw.ActionRow {
    const row = new Adw.ActionRow({ title, subtitle: this._captionFor(animId, state), activatable: true })
    row.add_prefix(this._thumb(animId, byId, 40))
    row.add_suffix(this._actionButton(animId, state))
    row.connect('activated', () => this._tap(animId))
    this._addEnterKey(row, animId)
    this._rowsById.set(animId, row)
    return row
  }

  private _applyHighlight(): void {
    for (const map of [this._cellsById, this._rowsById] as Map<string, Gtk.Widget>[]) {
      for (const [id, widget] of map) {
        if (id === this._activeId) widget.add_css_class('active-cell')
        else widget.remove_css_class('active-cell')
      }
    }
  }
}

GObject.type_ensure(ActionDirectionMatrix.$gtype)
