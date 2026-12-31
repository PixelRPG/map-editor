import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import GObject from '@girs/gobject-2.0'
import type { PageSlots } from './editor-pages.ts'
import Template from './right-inspector.blp'

/** Brush, Layers, Selected. */
const SELECTED_TAB = 2

/**
 * Right-side inspector for the scene editor.
 *
 * Hosts an `Adw.ViewStack` + `Adw.InlineViewSwitcher` with three pages:
 * **Brush**, **Layers**, **Selected** — and a fourth, **Game memory**,
 * that stands in for them during a test run. It does not own their content —
 * each page is an `Adw.Bin` slot the shell fills from its single
 * {@link EditorPages} set, which the phone sheet borrows instead when
 * the layout collapses.
 */
export class RightInspector extends Adw.Bin {
  declare _stack: Adw.ViewStack
  declare _header: Adw.HeaderBar
  declare _tools_slot: Adw.Bin
  declare _brush_box: Gtk.Box
  declare _brush_head_scrolled: Adw.Bin
  declare _brush_slot: Adw.Bin
  declare _brush_head: Adw.Bin
  declare _layers_slot: Adw.Bin
  declare _scroller: Gtk.ScrolledWindow
  declare _selected_slot: Adw.Bin
  declare _memory_slot: Adw.Bin
  declare _switcher: Adw.InlineViewSwitcher

  private _pageBeforeMemory: string | null = null

  private _collapsed = false
  private _low = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgRightInspector',
        Template,
        InternalChildren: [
          'stack',
          'header',
          'tools_slot',
          'brush_box',
          'brush_head_scrolled',
          'brush_slot',
          'brush_head',
          'layers_slot',
          'selected_slot',
          'memory_slot',
          'switcher',
          'scroller',
        ],
        Properties: {
          'visible-page': GObject.ParamSpec.string(
            'visible-page',
            'Visible Page',
            'Name of the active page (brush, layers, selected)',
            GObject.ParamFlags.READWRITE,
            'brush',
          ),
          // Mirrors the parent view's `inspector-collapsed` — drives
          // the visibility of the in-overlay close button. See
          // `docs/concepts/responsive-chrome.md` § "In-overlay close
          // affordance".
          collapsed: GObject.ParamSpec.boolean(
            'collapsed',
            'Collapsed',
            'Whether the inspector is in overlay-drawer mode (narrow widths)',
            GObject.ParamFlags.READWRITE,
            false,
          ),
        },
      },
      RightInspector,
    )
  }

  /** The page on show from its start. */
  scrollToTop(): void {
    this._scroller.get_vadjustment().set_value(0)
  }

  constructor() {
    super()
    // Here and not in the setter: the switcher changes the stack by itself.
    this._stack.connect('notify::visible-child', () => this.notify('visible-page'))
    // The pages share this scroller; without this a short page opens scrolled out of view.
    this._stack.connect('notify::visible-child', () => this.scrollToTop())
    this._stack.connect('notify::visible-child', () => this._brush_head.set_visible(this.visiblePage === 'brush'))
  }

  /** Where the tools stand while a low window has this open: the map beside it is too narrow for them. */
  get toolsSlot(): Adw.Bin {
    return this._tools_slot
  }

  /** Little height: the heads of the Brush page scroll away with it. Read {@link pageSlots} anew afterwards. */
  setLow(low: boolean): void {
    this._low = low
    this._header.set_show_title(low)
    // The head below brings its own gap, and two whole rows of tiles need these px.
    this._switcher.set_margin_bottom(low ? 0 : 6)
  }

  /** The three bins the shell hands to `EditorPages.host` on wide layouts. */
  get pageSlots(): PageSlots {
    return {
      brush: this._brush_slot,
      brushHead: this._low ? this._brush_head_scrolled : this._brush_head,
      isSmall: this._low,
      layers: this._layers_slot,
      selected: this._selected_slot,
      memory: this._memory_slot,
    }
  }

  /**
   * Swap Brush and Layers for Game memory while a test run is on, and put
   * the page the person was on back afterwards. Selected stays: its state
   * cards carry the "active now" badge, which only means something while
   * the game runs.
   */
  set memoryMode(on: boolean) {
    if (on === (this._pageBeforeMemory !== null)) return
    for (const slot of [this._brush_box, this._layers_slot]) {
      this._stack.get_page(slot).set_visible(!on)
    }
    this._stack.get_page(this._memory_slot).set_visible(on)
    if (on) {
      this._pageBeforeMemory = this.visiblePage
      this._stack.set_visible_child_name('memory')
    } else {
      this._stack.set_visible_child_name(this._pageBeforeMemory ?? 'brush')
      this._pageBeforeMemory = null
    }
  }

  /** The tab of the Selected page, for a tip to point at; all tabs while it has none. */
  get selectedTab(): Gtk.Widget {
    const tabs: Gtk.Widget[] = []
    const group = this._switcher.get_first_child()
    for (let child = group?.get_first_child(); child; child = child.get_next_sibling()) {
      if (child.get_css_name() === 'toggle') tabs.push(child)
    }
    return tabs[SELECTED_TAB] ?? this._switcher
  }

  get visiblePage(): string {
    return this._stack.get_visible_child_name() ?? 'brush'
  }

  set visiblePage(value: string) {
    this._stack.set_visible_child_name(value)
  }

  get collapsed(): boolean {
    return this._collapsed
  }

  set collapsed(value: boolean) {
    if (this._collapsed === value) return
    this._collapsed = value
    this.notify('collapsed')
  }
}

GObject.type_ensure(RightInspector.$gtype)
