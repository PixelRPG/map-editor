import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { fullTrail, levelsOf, type PageCrumbs, shortTrail } from './action-crumbs.model.ts'
import { signalsOf } from '../../utils/discard.ts'
import type { ActionPath } from './action-list-path.model.ts'
import { presentWayBackDialog } from './way-back-dialog.ts'

/**
 * One page of an action list: a header with the body's short name, the
 * trail of where it sits, and below them the editor over that one sub-list.
 *
 * From the second page on the whole trail is one button. It lists the levels,
 * each a row to go back to: a segment is too narrow for a 48 px target on a
 * phone, and Back goes only one level up.
 *
 * The page takes the focus when it is shown and the focus is not already
 * on it. A push leaves the focus on no widget of the new page (the row
 * that was clicked is on the hidden one), and keys such as `Esc` would
 * then never pass the navigation view. The editor is handed in
 * finished, so this wrapper knows nothing about actions — only which path
 * it shows, so its dialog can drop it once that path is gone.
 */
export class ActionListPage extends Adw.NavigationPage {
  readonly path: ActionPath
  private readonly _onDetach: (popped: boolean) => void
  private _levels: readonly string[] = []
  private readonly _trail = new Gtk.Label({
    xalign: 0,
    hexpand: true,
    wrap: true,
    wrapMode: Pango.WrapMode.WORD_CHAR,
    cssClasses: ['dim-label', 'caption'],
  })
  /** What is named and has the tooltip: the trail, or the button around it. */
  private readonly _bar: Gtk.Widget

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgActionListPage' }, ActionListPage)
  }

  /** `onDetach` runs once the page has left its dialog for good; `popped` when a page below shows again. */
  constructor(options: {
    path: ActionPath
    content: Gtk.Widget
    /** Stays below the scrolled content. */
    bottomBar?: Gtk.Widget
    onDetach: (popped: boolean) => void
    /** Back to the page so many lists deep; 0 leaves them all. */
    onGoTo: (depth: number) => void
  }) {
    super({ title: '' })
    this.path = options.path
    this._onDetach = options.onDetach
    const view = new Adw.ToolbarView({
      content: new Gtk.ScrolledWindow({
        hscrollbarPolicy: Gtk.PolicyType.NEVER,
        vexpand: true,
        child: new Adw.Clamp({
          maximumSize: 640,
          marginTop: 12,
          marginBottom: 24,
          marginStart: 12,
          marginEnd: 12,
          child: options.content,
        }),
      }),
    })
    view.add_top_bar(new Adw.HeaderBar())
    this._bar = options.path.length > 1 ? this._buildWayBack(options.onGoTo) : this._trail
    this._bar.set({ marginStart: 12, marginEnd: 12, marginBottom: 6 })
    view.add_top_bar(this._bar)
    if (options.bottomBar) view.add_bottom_bar(options.bottomBar)
    this.set_child(view)
    this.set_focusable(true)
    this.connect('shown', () => {
      if (!this.get_root()?.get_focus()?.is_ancestor(this)) this.grab_focus()
    })
  }

  /** Name the page and say where it is; again whenever the list changed. */
  describe(crumbs: PageCrumbs): void {
    this.set_title(crumbs.title)
    const full = fullTrail(crumbs.segments)
    this._trail.set_label(shortTrail(crumbs.segments))
    this._levels = levelsOf(crumbs.segments)
    this._bar.set_tooltip_text(full)
    this._bar.update_property([Gtk.AccessibleProperty.LABEL], [full])
  }

  private _buildWayBack(onGoTo: (depth: number) => void): Gtk.Widget {
    const box = new Gtk.Box({ spacing: 6 })
    box.append(this._trail)
    box.append(new Gtk.Image({ iconName: 'pan-down-symbolic', cssClasses: ['dim-label'] }))
    const button = new Gtk.Button({ child: box, cssClasses: ['flat'] })
    signalsOf(button).connect(button, 'clicked', () => presentWayBackDialog(this, this._levels, onGoTo))
    return button
  }

  /** The page was popped or its dialog closed. */
  detach(popped: boolean): void {
    this._onDetach(popped)
  }
}

GObject.type_ensure(ActionListPage.$gtype)
