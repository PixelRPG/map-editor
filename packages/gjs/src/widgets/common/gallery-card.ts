import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { gettext as _ } from 'gettext'

import { quietTip } from '../../utils/quiet-tip.ts'
import { signalsOf } from '../../utils/discard.ts'
import { onMenuKey } from '../../utils/row-keys.ts'
import { sayChosen } from '../../utils/say-chosen.ts'
import { type PeerMarker, PeerDots } from './peer-dots.ts'

/** Edge length (px) of a card's square preview area. */
const PREVIEW_SIZE = 96

/**
 * Cap on a label's NATURAL width so a long name can't widen a card. It
 * is not the rendered width: the labels fill whatever width the card
 * was given (the flow box stretches cards to the row), and ellipsize
 * only when the text is wider than that. So many leave two cards side
 * by side on a phone.
 */
const LABEL_MAX_CHARS = 13

/** Milliseconds within which a second click counts as a double-click. */
const DOUBLE_CLICK_PRESSES = 2

/**
 * One entry rendered as a card by `CardGallery`. Presentational
 * only — the gallery never mutates project data; it emits id-carrying
 * signals the host turns into the actual mutation.
 */
export interface GalleryCardItem {
  /** Stable id echoed back in `item-activated` / `delete-requested`. */
  id: string
  /** Bold card heading (character / tileset name). */
  title: string
  /** Caption under the title (kind, sprite count, …). */
  subtitle: string
  /**
   * Second caption line under the subtitle — a fact that does not fit
   * the subtitle's one line at card width (usage, provenance). Omit it
   * rather than lengthening the subtitle: a card is ~200 px wide.
   */
  detail?: string | null
  /** Optional accent pill on the card (e.g. `Player`). */
  badge?: string | null
  /** Preview image. When null, {@link fallbackIcon} is shown instead. */
  paintable?: Gdk.Paintable | null
  /** Symbolic icon shown when {@link paintable} is null. */
  fallbackIcon?: string
  /** When true the card shows a trash affordance emitting `delete-requested`. */
  deletable?: boolean
  /** What its menu says for that, where it is not what the other cards say. */
  deleteLabel?: string
  /** When true the card's menu offers "Rename", emitting `rename-requested`. */
  renamable?: boolean
}

/**
 * Optional contract a card's preview widget can implement so the gallery
 * can tell it when its card is the active or hovered one — e.g. an
 * animated character preview that should only move while highlighted.
 * Previews that don't implement it (a plain `Gtk.Picture`) are ignored.
 */
export interface CardPreview extends Gtk.Widget {
  setHighlighted(highlighted: boolean): void
}

export function isCardPreview(widget: Gtk.Widget): widget is CardPreview {
  return typeof (widget as Partial<CardPreview>).setHighlighted === 'function'
}

/** Menu-item wording, passed down from the gallery's translatable properties. */
export interface GalleryCardLabels {
  open: string
  rename: string
  delete: string
}

/**
 * Typed view of the signals {@link GalleryCard} registers, layered on
 * `Gtk.Overlay`'s own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own
 * signals now has to spell them out — `SignalMethods` refines the
 * inherited method rather than replacing it at run time.
 */
export interface GalleryCardSignals extends Gtk.Overlay.SignalSignatures {
  activated: () => void
  opened: () => void
  'rename-requested': () => void
  'delete-requested': () => void
  /** Pointer entered (`true`) or left (`false`) the card. */
  'hover-changed': (hovered: boolean) => void
  /** A card was dropped onto this one; payload is the dragged id. */
  'reorder-requested': (draggedId: string) => void
}

/**
 * One card in a {@link CardGallery}: a `card`-styled `Gtk.Button` (the
 * whole card is the click target) inside a `Gtk.Overlay` so the
 * three-dots action menu can float in the top-right corner. The overlay
 * child sits above the card button, so opening the menu never also
 * activates the card underneath.
 *
 * Everything the user does surfaces as a signal — the card never mutates
 * project data and never learns what the gallery does with the event.
 */
export class GalleryCard extends Gtk.Overlay {
  private _id = ''
  /** The item this card renders — re-read whenever the menu is rebuilt. */
  private _item: GalleryCardItem
  /** Current menu wording; {@link labels} swaps it on a live card. */
  private _labels: GalleryCardLabels
  /** The card button, so the gallery can move the selection ring onto it. */
  private _button: Gtk.Button
  /** The preview widget when it can be told about highlight state, else null. */
  private _preview: CardPreview | null = null
  /** The three-dots menu model, refilled by {@link _populateMenu}. */
  private _menu = Gio.Menu.new()
  /** Presence cluster, built on the first non-empty {@link setPeers}. */
  private _peerDots: PeerDots | null = null
  /** True once {@link enableReorder} installed the drag controllers. */
  private _reorderInstalled = false
  /** Whether the installed drag controllers currently act. */
  private _reorderable = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgGalleryCard',
        Signals: {
          activated: {},
          opened: {},
          'rename-requested': {},
          'delete-requested': {},
          // Pointer entered (`true`) or left (`false`) the card.
          'hover-changed': { param_types: [GObject.TYPE_BOOLEAN] },
          // A card was dropped onto this one; payload is the dragged id.
          'reorder-requested': { param_types: [GObject.TYPE_STRING] },
        },
      },
      GalleryCard,
    )
  }

  declare connect: GObject.SignalMethods<this, GalleryCardSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, GalleryCardSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, GalleryCardSignals>['emit']

  constructor(item: GalleryCardItem, labels: GalleryCardLabels, preview: Gtk.Widget | null) {
    super()
    this._id = item.id
    this._item = item
    this._labels = labels
    this._button = this._buildButton(item, preview ?? buildDefaultPreview(item))
    this.set_child(this._button)
    const menu = this._buildMenuButton()
    this.add_overlay(menu)
    onMenuKey(this, () => menu.popup())
  }

  get id(): string {
    return this._id
  }

  /**
   * Swap the three-dots menu wording on a LIVE card. The gallery's
   * label properties are settable at any time, so baking them in at
   * construction would make a post-`setItems` change a silent no-op.
   */
  set labels(value: GalleryCardLabels) {
    this._labels = value
    this._populateMenu()
  }

  /**
   * Whether the installed drag controllers act. Kept separate from
   * {@link enableReorder} so the controllers are installed exactly once
   * per card and the gallery can flip reordering on and off afterwards
   * — re-installing them would stack a second `Gtk.DragSource` on the
   * same button.
   */
  get reorderable(): boolean {
    return this._reorderable
  }

  set reorderable(value: boolean) {
    this._reorderable = value
  }

  /** The highlightable preview, or `null` when the preview can't animate. */
  get preview(): CardPreview | null {
    return this._preview
  }

  /**
   * Show who has this item open, as dots in the card's top-left corner
   * — opposite the three-dots menu, so presence never covers an action.
   *
   * Built on first use: a solo project's Graphics page is a grid of
   * cards and would otherwise carry one invisible widget each.
   */
  setPeers(peers: readonly PeerMarker[]): void {
    if (!this._peerDots) {
      if (peers.length === 0) return
      this._peerDots = new PeerDots()
      this._peerDots.halign = Gtk.Align.START
      this._peerDots.valign = Gtk.Align.START
      this._peerDots.marginTop = 6
      this._peerDots.marginStart = 6
      this.add_overlay(this._peerDots)
    }
    this._peerDots.setPeers(peers)
  }

  /** The keyboard on the card itself, not on its menu. */
  takeFocus(): void {
    this._button.grab_focus()
  }

  /** Mirror the design's selection ring via a style class on the card button. */
  set selected(value: boolean) {
    sayChosen(this._button, value)
    if (value) this._button.add_css_class('card-gallery-selected')
    else this._button.remove_css_class('card-gallery-selected')
  }

  /**
   * Install the drag-reorder controllers: a `Gtk.DragSource` carrying
   * the id (string) + a `Gtk.DropTarget` that emits `reorder-requested`
   * with the dragged id on drop. Click vs drag is disambiguated by
   * GTK's drag threshold, so single-click select still works.
   *
   * Installing is idempotent and independent of {@link reorderable}:
   * every card gets the controllers, and the flag decides whether they
   * do anything. Gating the INSTALL on the flag instead is what made
   * `CardGallery.reorderable` a silent no-op when set after `setItems`.
   */
  enableReorder(draggedId: () => string | null, onDragStart: (id: string) => void, onDragEnd: () => void): void {
    if (this._reorderInstalled) return
    this._reorderInstalled = true

    const signals = signalsOf(this)
    const dragSource = new Gtk.DragSource({ actions: Gdk.DragAction.MOVE })
    signals.connect(dragSource, 'prepare', () => {
      if (!this._reorderable) return null
      onDragStart(this._id)
      const value = new GObject.Value()
      value.init(GObject.TYPE_STRING)
      value.set_string(this._id)
      return Gdk.ContentProvider.new_for_value(value)
    })
    signals.connect(dragSource, 'drag-begin', () => dragSource.set_icon(Gtk.WidgetPaintable.new(this._button), 0, 0))
    // Not one of the card's own signals: a drop may redraw the gallery, and the drag then
    // ends on a card that is gone. Passed on as it is: any function made here holds the card.
    dragSource.connect('drag-end', onDragEnd)
    this._button.add_controller(dragSource)

    const dropTarget = Gtk.DropTarget.new(GObject.TYPE_STRING, Gdk.DragAction.MOVE)
    signals.connect(dropTarget, 'drop', () => {
      if (!this._reorderable) return false
      const dragged = draggedId()
      if (dragged === null || dragged === this._id) return false
      this.emit('reorder-requested', dragged)
      return true
    })
    this._button.add_controller(dropTarget)
  }

  private _buildButton(item: GalleryCardItem, preview: Gtk.Widget): Gtk.Button {
    const signals = signalsOf(this)
    const card = new Gtk.Button({ cssClasses: ['card', 'card-gallery-card'] })
    signals.connect(card, 'clicked', () => this.emit('activated'))
    // Double-click opens the detail view. A capture-phase gesture sees
    // the press before the button's own click gesture; we don't claim
    // it, so the single-click `activated` still fires.
    const dbl = new Gtk.GestureClick()
    dbl.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
    signals.connect(dbl, 'pressed', (_g: Gtk.GestureClick, nPress: number) => {
      if (nPress === DOUBLE_CLICK_PRESSES) this.emit('opened')
    })
    card.add_controller(dbl)

    // Hover highlights the card's preview (e.g. starts its animation),
    // so the hovered card moves even when it isn't the selected one.
    const motion = new Gtk.EventControllerMotion()
    signals.connect(motion, 'enter', () => this.emit('hover-changed', true))
    signals.connect(motion, 'leave', () => this.emit('hover-changed', false))
    card.add_controller(motion)

    if (isCardPreview(preview)) this._preview = preview
    card.set_child(this._buildBody(item, preview))
    return card
  }

  private _buildBody(item: GalleryCardItem, preview: Gtk.Widget): Gtk.Box {
    const box = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 6,
      marginTop: 10,
      marginBottom: 10,
      marginStart: 10,
      marginEnd: 10,
    })
    box.append(preview)
    box.append(buildLabel(item.title, ['heading']))
    if (item.subtitle) box.append(buildLabel(item.subtitle, ['caption', 'dim-label'], 2))
    if (item.detail) box.append(buildLabel(item.detail, ['caption', 'dim-label']))
    if (item.badge) box.append(buildLabel(item.badge, ['caption', 'accent']))
    return box
  }

  /**
   * Per-card actions live in a standard GNOME three-dots menu
   * (`Gtk.MenuButton` + `Gio.Menu`) in the corner — not a bare trash
   * icon. "Edit" (→ open the detail page) is always offered; "Rename" and
   * "Delete" only for items that allow them (built-ins can't be removed).
   */
  private _buildMenuButton(): Gtk.MenuButton {
    const group = new Gio.SimpleActionGroup()
    const addAction = (name: string, emit: () => void) => {
      const action = new Gio.SimpleAction({ name })
      signalsOf(this).connect(action, 'activate', emit)
      group.add_action(action)
    }
    addAction('open', () => this.emit('opened'))
    if (this._item.renamable) addAction('rename', () => this.emit('rename-requested'))
    if (this._item.deletable) addAction('delete', () => this.emit('delete-requested'))
    this._populateMenu()

    const menu = this._menu
    const menuButton = new Gtk.MenuButton({
      iconName: 'view-more-symbolic',
      tooltipText: _('More options'),
      cssClasses: ['flat', 'circular', 'card-gallery-menu'],
      halign: Gtk.Align.END,
      valign: Gtk.Align.START,
      marginTop: 6,
      marginEnd: 6,
      menuModel: menu,
    })
    quietTip(menuButton)
    menuButton.insert_action_group('card', group)
    return menuButton
  }

  /**
   * Fill (or refill) the menu model from the current {@link _labels}.
   * `Gio.Menu` is live — the open popover picks the new wording up — so
   * a label change never has to rebuild the button or the action group.
   */
  private _populateMenu(): void {
    this._menu.remove_all()
    this._menu.append(this._labels.open, 'card.open')
    if (this._item.renamable) this._menu.append(this._labels.rename, 'card.rename')
    if (this._item.deletable) this._menu.append(this._item.deleteLabel ?? this._labels.delete, 'card.delete')
  }
}

/**
 * A centred, ellipsizing card label. `halign: FILL` + `xalign` rather
 * than `halign: CENTER`: a centred label is allocated only its natural
 * width, which {@link LABEL_MAX_CHARS} caps, so text past the cap was
 * cut off while the card around it had room to spare. A count takes a
 * second line where large letters need it.
 */
function buildLabel(text: string, cssClasses: string[], lines = 1): Gtk.Label {
  return new Gtk.Label({
    label: text,
    wrap: lines > 1,
    lines,
    justify: Gtk.Justification.CENTER,
    halign: Gtk.Align.FILL,
    xalign: 0.5,
    ellipsize: Pango.EllipsizeMode.END,
    maxWidthChars: LABEL_MAX_CHARS,
    cssClasses,
  })
}

/**
 * Square preview cell. Uses a `Gtk.Picture` for a sprite/sheet paintable
 * (aspect-preserving, scales to fit), falling back to a symbolic
 * `Gtk.Image` when no paintable is available so a card is never blank.
 */
function buildDefaultPreview(item: GalleryCardItem): Gtk.Widget {
  const frame = new Gtk.Box({
    halign: Gtk.Align.CENTER,
    cssClasses: ['card-gallery-preview'],
    widthRequest: PREVIEW_SIZE,
    heightRequest: PREVIEW_SIZE,
  })
  if (item.paintable) {
    const picture = new Gtk.Picture({
      contentFit: Gtk.ContentFit.CONTAIN,
      canShrink: true,
      hexpand: true,
      vexpand: true,
    })
    picture.set_paintable(item.paintable)
    frame.append(picture)
  } else {
    frame.append(
      new Gtk.Image({
        iconName: item.fallbackIcon ?? 'image-missing-symbolic',
        pixelSize: Math.round(PREVIEW_SIZE / 2),
        hexpand: true,
        vexpand: true,
        cssClasses: ['dim-label'],
      }),
    )
  }
  return frame
}

GObject.type_ensure(GalleryCard.$gtype)
