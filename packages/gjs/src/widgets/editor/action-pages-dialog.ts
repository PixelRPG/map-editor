import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import { discardOnceGone, discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import type { ActionPath } from './action-list-path.model.ts'
import type { ActionListPage } from './action-list-page.ts'

const CONTENT_WIDTH = 520
const CONTENT_HEIGHT = 640

/**
 * Where the bodies of one action list open: a dialog holding a
 * navigation view. The first body tapped is its first page, every body
 * opened from a page is pushed on top, and back pops one level — at the
 * first page back closes the dialog. `Esc` is the navigation view's own
 * (`pop-on-escape`) on a pushed page and the dialog's on the first; both
 * rely on the focus being inside the shown page, which
 * {@link ActionListPage} sees to. On a phone libadwaita presents it as
 * a bottom sheet over the whole width, on a desktop as a floating dialog:
 * the same pages, the same one tap in and one gesture out at every size.
 *
 * It belongs to the editor of the component's own list, not to the window
 * around it, so every host that shows such an editor — the map's
 * inspector, the bottom sheet, the Library, an item's dialog — gets the
 * same pages without knowing about them.
 */
export class ActionPagesDialog extends Adw.Dialog {
  private readonly _view = new Adw.NavigationView()

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgActionPagesDialog' }, ActionPagesDialog)
  }

  constructor() {
    super({ contentWidth: CONTENT_WIDTH, contentHeight: CONTENT_HEIGHT })
    // Its own place for a toast: one of the window would lie under this dialog.
    this.set_child(new Adw.ToastOverlay({ child: this._view }))
    signalsOf(this).connect(this._view, 'popped', (_v: Adw.NavigationView, page: Adw.NavigationPage) =>
      this._detach(page, true),
    )
    this.connect('closed', () => {
      for (const page of this._pages()) this._detach(page, false)
    })
    discardWhenClosed(this)
  }

  /** Show `page` on top: the first page of the dialog, or one level deeper. */
  open(page: ActionListPage): void {
    if (this._pages().length === 0) this._view.replace([page])
    else this._view.push(page)
  }

  /** One level up, as Back goes: the page below, or out of the dialog. */
  goUp(): void {
    if (this._pages().length > 1) this._view.pop()
    else this.close()
  }

  /** Back to the page `depth` lists deep; 0 is the list the first page was opened from. */
  goTo(depth: number): void {
    const page = this._pages().find(({ path }) => path.length === depth)
    if (page) this._view.pop_to_page(page)
    else this.close()
  }

  /**
   * Drop every page whose path no longer leads anywhere — and everything
   * above it, since a page deeper than a removed block is inside it.
   * Nothing left means the dialog closes.
   */
  prune(isLive: (path: ActionPath) => boolean): void {
    const pages = this._pages()
    const firstDead = pages.findIndex((page) => !isLive(page.path))
    if (firstDead < 0) return
    if (firstDead === 0) {
      this.force_close()
      return
    }
    this._view.pop_to_page(pages[firstDead - 1])
  }

  private _pages(): ActionListPage[] {
    const stack = this._view.get_navigation_stack()
    const pages: ActionListPage[] = []
    for (let i = 0; i < stack.get_n_items(); i++) pages.push(stack.get_item(i) as ActionListPage)
    return pages
  }

  private _detach(page: Adw.NavigationPage, popped: boolean): void {
    ;(page as ActionListPage).detach(popped)
    discardOnceGone(page)
  }
}

GObject.type_ensure(ActionPagesDialog.$gtype)
