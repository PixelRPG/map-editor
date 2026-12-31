import type Gtk from '@girs/gtk-4.0'
import type { Command } from '@pixelrpg/engine'
import { animationTitle } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { backWords, deletedWords } from '../widgets/deleted-words.ts'
import { stillCalled } from '../widgets/same-name-words.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import { confirmUsedThingDelete } from '../widgets/world/map-dialogs.ts'
import type {
  AnimationChange,
  AnimationChangeHost,
  EntityDeleteHost,
  EntityDeletion,
  EntityUses,
} from './entity-deletion.ts'
import type { ManyChangedHost } from './many-at-once.ts'
import { Matter } from './matters.ts'
import { textsWithOldName } from './old-name-in-words.ts'
import type { PartRemovalHost } from './part-removal.ts'
import type { ProjectStore } from './project-store.ts'
import { isWorthTaking, othersCalled, type Renamed, type RenameHost, takeAlong } from './same-name.ts'
import { UndoLife, type UndoOffer } from './undo-toasts.ts'

export interface ThingReportsHost {
  readonly window: Gtk.Widget
  readonly store: ProjectStore
  readonly toasts: Pick<
    WindowToasts,
    'about' | 'offer' | 'settle' | 'showDeleted' | 'showStroke' | 'showToast' | 'showUndoToast'
  >
  /** Whether the Library is the page that is open. */
  isInLibrary(): boolean
  /** What Undo would take back next on the open map. */
  newestStep(): Command | null
  /** Take it back, as the arrow does. */
  undoStep(): void
  /** Open the page of a character or a thing. */
  openThing(id: string): void
  /** Look for `words` in the whole game. */
  find(words: string): void
}

/** What the pages of characters and things ask and say. */
export type ThingTalk = AnimationChangeHost & EntityDeleteHost & ManyChangedHost & PartRemovalHost & RenameHost

/** What is said when the characters and things of the Library change: another name, a part less, gone altogether. */
export class ThingReports implements ThingTalk {
  constructor(private readonly _host: ThingReportsHost) {}

  confirmEntityDelete(names: readonly string[], uses: EntityUses, onConfirmed: () => void): void {
    confirmUsedThingDelete(this._host.window, names, uses, onConfirmed)
  }

  reportEntitiesDeleted(gone: readonly EntityDeletion[], offer: UndoOffer): void {
    const { store, toasts } = this._host
    const [{ id }] = gone.map(({ entity }) => entity)
    toasts.showDeleted(deletedWords(gone), {
      undo: () => {
        const isLibrary = this._host.isInLibrary()
        const step = isLibrary ? null : this._host.newestStep()
        if (step && store.deletionSteps.of(step)?.some(({ entity }) => entity.id === id)) {
          // What the arrow would take back next; done that way, it is no new step.
          this._host.undoStep()
          return
        }
        offer.undo()
        if (!isLibrary) toasts.showToast(backWords(gone))
        // Of several none is the one somebody was at.
        else if (gone.length === 1) this._host.openThing(id)
      },
      left: () => offer.left(),
    })
  }

  reportManyChanged(message: string, offer: UndoOffer): void {
    this._host.toasts.showDeleted(message, offer)
  }

  reportPartRemoved(message: string, offer: UndoOffer, entityId: string): void {
    this._host.toasts.showStroke(message, offer, entityId)
  }

  reportAnimationChange(change: AnimationChange, animationId: string, offer: UndoOffer): void {
    const { toasts } = this._host
    const words = { added: _('Added “%s”'), changed: _('Changed “%s”'), cleared: _('Cleared “%s”') }
    const message = words[change].replace('%s', () => animationTitle(animationId))
    if (change === 'cleared') toasts.showDeleted(message, offer)
    // What was changed is on the page and can be changed back there: this Undo needs no longer than others.
    else toasts.showUndoToast(message, offer, UndoLife.Page)
  }

  /** For a player it is one thing, so its other names are offered the new one. */
  reportRenamed(renamed: Renamed): void {
    const { store, toasts } = this._host
    toasts.settle(Matter.SameName)
    const others = othersCalled(store, renamed)
    if (others.length === 0) {
      this._tellOldName(renamed)
      return
    }
    const rename = () => {
      // A friend may have renamed one of them meanwhile.
      const offer = takeAlong(store, renamed, othersCalled(store, renamed))
      if (!offer) return
      const isSaid = textsWithOldName(store, renamed) > 0
      toasts.showUndoToast(isSaid ? _('Renamed there too') : _('It has the new name everywhere'), offer)
      this._tellOldName(renamed)
    }
    toasts.about(
      Matter.SameName,
      () => toasts.offer(stillCalled(others, renamed.before), _('Rename there too'), rename),
      // Whoever was renamed may be gone, or have the old name again.
      { isOver: () => !isWorthTaking(store, renamed) },
    )
  }

  /** Words are never changed by themselves: “Rose” may be the flower. */
  private _tellOldName(renamed: Renamed): void {
    const { store, toasts } = this._host
    const count = textsWithOldName(store, renamed)
    if (count === 0) return
    // Translators: after somebody got a new name; %s is the old one. A text is what one person or sign says at once.
    const words = ngettext('%d text still says “%s”', '%d texts still say “%s”', count)
    toasts.about(
      Matter.SameName,
      () =>
        toasts.offer(
          words.replace('%d', String(count)).replace('%s', () => renamed.before),
          _('Show me'),
          () => this._host.find(renamed.before),
          10,
        ),
      { isOver: () => textsWithOldName(store, renamed) === 0 },
    )
  }
}
