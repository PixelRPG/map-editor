import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { ActionPath } from './action-list-path.model.ts'

/**
 * One page of an action list: a header with the body's short name and,
 * below it, the editor over that one sub-list. The editor is handed in
 * finished, so this wrapper knows nothing about actions — only which path
 * it shows, so its dialog can drop it once that path is gone.
 */
export class ActionListPage extends Adw.NavigationPage {
  readonly path: ActionPath
  private readonly _onDetach: () => void

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgActionListPage' }, ActionListPage)
  }

  /** `onDetach` runs once the page has left its dialog for good. */
  constructor(options: { title: string; path: ActionPath; content: Gtk.Widget; onDetach: () => void }) {
    super({ title: options.title })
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
    this.set_child(view)
  }

  /** The page was popped or its dialog closed. */
  detach(): void {
    this._onDetach()
  }
}

GObject.type_ensure(ActionListPage.$gtype)
