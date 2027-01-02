import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import { projectFieldAt } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { WindowToasts } from '../widgets/window-toasts.ts'
import type { ProjectStore } from './project-store.ts'
import type { ProjectStoreNotice } from './project-store-events.ts'
import { noticeWords, writtenOverWords } from './store-notice-words.ts'

export interface StoreNoticesHost {
  readonly store: Pick<ProjectStore, 'on' | 'saveAgain' | 'unsaved'>
  readonly toasts: Pick<WindowToasts, 'sayGone' | 'showFriendsDeed' | 'showLostWords' | 'showNotice' | 'showToast'>
  /** Who builds along, as well as it is known. */
  friend(): string
  focus(): Gtk.Widget | null
  isPaintingWith(spriteSetId: string): boolean
  paintOnMap(spriteSetId: string): void
  openEntity(id: string): void
}

/** Says what the store could not do or a friend did to it, with the way to set it right. */
export class StoreNotices {
  constructor(private readonly _host: StoreNoticesHost) {
    _host.store.on('notice', (notice) => this._say(notice))
  }

  private _say(notice: ProjectStoreNotice): void {
    const { toasts } = this._host
    if (notice.kind === 'removed-under') {
      toasts.sayGone(notice.name, notice.words, true)
      return
    }
    const text = noticeWords(notice, this._host.friend())
    switch (notice.kind) {
      case 'entity-save-failed':
        toasts.showNotice(text, { label: _('Open'), press: () => this._host.openEntity(notice.entityId) })
        break
      case 'project-save-failed':
        toasts.showNotice(text, { label: _('Save'), press: () => this._saveAgain() })
        break
      case 'sprite-set-imported': {
        const { tilesetId } = notice
        if (!tilesetId) toasts.showToast(text)
        else toasts.showNotice(text, { label: _('Paint with it'), press: () => this._host.paintOnMap(tilesetId) })
        break
      }
      case 'sheet-deleted':
        // Only who has the sheet in the hand misses it.
        if (this._host.isPaintingWith(notice.spriteSetId)) toasts.showFriendsDeed(text)
        break
      case 'overruled':
        if (notice.takeMine) this._sayWrittenOver(notice.theirs, notice.takeMine)
        else if (notice.words) toasts.showLostWords(text, notice.words)
        else toasts.showNotice(text)
        break
      case 'files-left-out':
      case 'of-newer-maker':
      case 'tiles-kept':
      case 'sheet-kept':
      case 'sheet-back':
      case 'step-gone':
        toasts.showNotice(text)
        break
      default:
        toasts.showToast(text)
    }
  }

  /** Not where the cursor still is in that field: the field says it itself, in a moment. */
  private _sayWrittenOver(theirs: string, takeMine: () => void): void {
    const text = writtenOverWords(theirs, this._host.friend())
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      const isSaid = projectFieldAt(this._host.focus())?.isTelling
      if (!isSaid) this._host.toasts.showNotice(text, { label: _('Take mine'), press: takeMine }, 12)
      return GLib.SOURCE_REMOVE
    })
  }

  private _saveAgain(): void {
    const { store } = this._host
    store.saveAgain()
    if (store.unsaved) this._say(store.unsaved)
  }
}
