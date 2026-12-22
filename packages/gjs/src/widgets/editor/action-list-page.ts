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
 * The trail is text, not a second way to navigate: a segment is too narrow
 * for a 48 px target on a phone, and Back already goes one level up. The editor is handed in
 * finished, so this wrapper knows nothing about actions — only which path
 * it shows, so its dialog can drop it once that path is gone.
 */
export class ActionListPage extends Adw.NavigationPage {
  readonly path: ActionPath
  private readonly _onDetach: () => void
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

  /** `onDetach` runs once the page has left its dialog for good. */
  constructor(options: { path: ActionPath; content: Gtk.Widget; onDetach: () => void }) {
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
    this.set_child(view)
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
  detach(): void {
    this._onDetach()
  }
}

GObject.type_ensure(ActionListPage.$gtype)
