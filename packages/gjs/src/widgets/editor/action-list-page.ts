import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { fullTrail, type PageCrumbs, shortTrail } from './action-crumbs.model.ts'
import type { ActionPath } from './action-list-path.model.ts'

/**
 * One page of an action list: a header with the body's short name, the
 * trail of where it sits, and below them the editor over that one sub-list.
 *
 * The trail is text, not a second way to navigate: a segment is too
 * narrow for a 48 px target on a phone, and Back already goes one level up.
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
  private readonly _trail = new Gtk.Label({
    xalign: 0,
    wrap: true,
    wrapMode: Pango.WrapMode.WORD_CHAR,
    marginStart: 12,
    marginEnd: 12,
    marginBottom: 6,
    cssClasses: ['dim-label', 'caption'],
  })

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
    view.add_top_bar(this._trail)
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
    this._trail.set_tooltip_text(full)
    this._trail.update_property([Gtk.AccessibleProperty.LABEL], [full])
  }

  /** The page was popped or its dialog closed. */
  detach(popped: boolean): void {
    this._onDetach(popped)
  }
}

GObject.type_ensure(ActionListPage.$gtype)
