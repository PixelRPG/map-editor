import { gettext as _, ngettext } from 'gettext'

import type { WindowToasts } from '../widgets/window-toasts.ts'
import type { GameReports } from './game-controller.ts'
import type { UnseenKind } from './thing-pictures.ts'
import type { PieceEdit, TileReports, WallKind } from './tiles-controller.ts'
import type { UndoOffer } from './undo-toasts.ts'

/**
 * What the Game page and the sheets say after a change: one sentence each, and
 * the way back. What was deleted is offered for longer than what was changed.
 */
export class PlainReports implements GameReports, TileReports {
  constructor(
    private readonly toasts: Pick<
      WindowToasts,
      'showDeleted' | 'showStroke' | 'showToast' | 'showUndoToast' | 'showWrappingUndoToast'
    >,
  ) {}

  reportDeleted(name: string, offer: UndoOffer): void {
    this.toasts.showDeleted(
      _('Deleted “%s”').replace('%s', () => name),
      offer,
    )
  }

  reportNamed(count: number, offer: UndoOffer): void {
    this.toasts.showUndoToast(
      ngettext('Changed the words of %d tile', 'Changed the words of %d tiles', count).replace('%d', String(count)),
      offer,
    )
  }

  reportBridges(count: number, on: boolean, offer: UndoOffer): void {
    const message = on
      ? ngettext('%d tile is a bridge now', '%d tiles are bridges now', count)
      : ngettext('%d tile is no bridge any more', '%d tiles are no bridges any more', count)
    this.toasts.showStroke(message.replace('%d', String(count)), offer)
  }

  reportWalls(count: number, now: WallKind, offer: UndoOffer): void {
    const message = {
      wall: () => ngettext('%d tile is a wall now', '%d tiles are walls now', count),
      // Translators: a part of each tile stops the hero, the rest is free.
      part: () => ngettext('%d tile is partly a wall now', '%d tiles are partly walls now', count),
      free: () => ngettext('%d tile is free to walk on now', '%d tiles are free to walk on now', count),
    }[now]()
    this.toasts.showStroke(message.replace('%d', String(count)), offer)
  }

  reportPiece(did: PieceEdit['did'], offer: UndoOffer): void {
    const words = {
      made: _('This is one picture now'),
      moved: _('Changed what is above the hero'),
      apart: _('These are single tiles again'),
    }
    this.toasts.showUndoToast(words[did], offer)
  }

  reportMended(offer: UndoOffer): void {
    this.toasts.showWrappingUndoToast(_('Now your hero can beat them.'), offer)
  }

  reportStarted(offer: UndoOffer): void {
    this.toasts.showWrappingUndoToast(_('Now it happens in the game.'), offer)
  }

  reportBridgesOpen(offer: UndoOffer): void {
    this.toasts.showWrappingUndoToast(_('Now your hero can walk over them.'), offer)
  }

  reportSeen(kind: UnseenKind, offer: UndoOffer): void {
    const enemies = _('Now everybody can see your enemies.')
    this.toasts.showWrappingUndoToast(kind === 'enemy' ? enemies : _('Now everybody can see your people.'), offer)
  }

  reportCreditRemoved(name: string, offer: UndoOffer): void {
    this.toasts.showDeleted(
      _('Removed “%s”').replace('%s', () => name),
      offer,
    )
  }

  reportFlagRemoved(name: string, offer: UndoOffer): void {
    this.toasts.showDeleted(
      _('The game no longer remembers “%s”').replace('%s', () => name),
      offer,
    )
  }

  reportFlagNameTaken(name: string): void {
    this.toasts.showToast(_('There is already one called “%s”.').replace('%s', () => name))
  }

  reportFlagInUse(name: string, count: number): void {
    this.toasts.showToast(
      ngettext(
        '“%s” is still used in %d place. See Game › What it remembers.',
        '“%s” is still used in %d places. See Game › What it remembers.',
        count,
      )
        .replace('%d', String(count))
        .replace('%s', () => name),
    )
  }

  reportSoundRemoved(name: string, offer: UndoOffer): void {
    this.toasts.showDeleted(
      _('Deleted sound “%s”').replace('%s', () => name),
      offer,
    )
  }

  reportRoutineRemoved(name: string, offer: UndoOffer): void {
    this.toasts.showDeleted(
      _('Deleted scene “%s”').replace('%s', () => name),
      offer,
    )
  }

  reportRoutineInUse(name: string, count: number): void {
    this.toasts.showToast(
      ngettext('“%s” is still used in %d place.', '“%s” is still used in %d places.', count)
        .replace('%d', String(count))
        .replace('%s', () => name),
    )
  }

  reportTaskRemoved(title: string, offer: UndoOffer): void {
    this.reportDeleted(title, offer)
  }

  reportItemRemoved(name: string, offer: UndoOffer): void {
    this.toasts.showDeleted(
      _('Deleted item “%s”').replace('%s', () => name),
      offer,
    )
  }

  reportItemInUse(name: string, count: number): void {
    this.toasts.showToast(
      ngettext(
        '“%s” is still used in %d place. See Game › Items.',
        '“%s” is still used in %d places. See Game › Items.',
        count,
      )
        .replace('%d', String(count))
        .replace('%s', () => name),
    )
  }

  reportDefaultColours(offer: UndoOffer): void {
    this.toasts.showUndoToast(_('The text has its default colours again'), offer)
  }

  reportLookChanged(offer: UndoOffer): void {
    this.toasts.showUndoToast(_('Changed the look'), offer)
  }

  reportTitleChanged(offer: UndoOffer): void {
    this.toasts.showUndoToast(_('Changed the title page'), offer)
  }

  reportPictureUnreadable(): void {
    this.toasts.showToast(_('This picture could not be read.'))
  }
}
