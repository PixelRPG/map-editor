import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { forInput } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { SceneEditorView } from '../widgets/scene-editor-view.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import { GateKeyReminder } from './gate-key-reminder.ts'
import type { FightingChange, FightingHost } from './hero-kit.ts'
import { NewThingInHand } from './new-thing-in-hand.ts'
import type { GateKey, NewThingHost } from './objects-controller.ts'
import type { ProjectStore } from './project-store.ts'
import { flagOfSwitch } from './openers.ts'
import { UndoLife, type UndoOffer } from './undo-toasts.ts'

export interface NewThingsHost {
  readonly window: Gtk.Widget
  readonly store: Pick<ProjectStore, 'findEntity' | 'mapDatas'>
  readonly toasts: Pick<
    WindowToasts,
    'addToast' | 'askForMap' | 'showNotice' | 'showToast' | 'showUndoToast' | 'showWrappingUndoToast'
  >
  /** The map somebody can put a thing on now; `null` on other pages and while the game runs. */
  openMap(): string | null
  mapView(): Pick<SceneEditorView, 'refreshThings'>
  /** Take it in the hand, without a word. */
  arm(thingId: string): void
  sayTapTheMap(): void
  /** Make it the chosen thing, once the press that put it down is over. */
  choose(placementId: string): void
  /** Open its page in the Library. */
  showPage(thingId: string): void
  /** Go to a map with it in the hand. */
  placeOnMap(thingId: string): void
}

/** A thing somebody made: on its way to the map, and what making it changed in the game besides. */
export class NewThings implements NewThingHost, FightingHost {
  readonly inHand: NewThingInHand
  readonly gateKey: GateKeyReminder

  constructor(private readonly _host: NewThingsHost) {
    this.inHand = new NewThingInHand({
      openMap: () => _host.openMap(),
      thingsKnown: () => _host.mapView().refreshThings(),
      isThere: (id) => _host.store.findEntity(id) !== null,
      arm: (id) => _host.arm(id),
      sayPutItThere: () => _host.sayTapTheMap(),
      choose: (placementId) => _host.choose(placementId),
      sayAgain: (words) => _host.toasts.showToast(words),
      now: () => Date.now(),
    })
    this.gateKey = new GateKeyReminder({
      isPlaced: (id) => _host.store.mapDatas().some((map) => map.objectPlacements?.some((p) => p.defId === id)),
      askToHide: (name, keyThingId) => this._askToHide(name, keyThingId),
    })
  }

  /** Beside the map it goes into the hand, in the Library its page opens. */
  showNewThing(id: string): void {
    if (!this.inHand.made(id)) this._host.showPage(id)
  }

  reportSystemTurnedOn(label: string, offer: UndoOffer): void {
    // Translators: %s is the name of a part of the game, such as "Shops and inns".
    const text = _('New in your game: %s').replace('%s', () => label)
    // Translators: the same as "New in your game: %s", as short as it can be.
    const short = _('New: %s').replace('%s', () => label)
    this._withNextStep(text, short, (words) => this._undoInLines(words, offer))
    this.inHand.reported(text)
  }

  /** Everything a fight needs is there, by one tap; Undo takes that tap back. */
  reportFighting({ turnedOn, hero, name }: FightingChange, step: string, offer: UndoOffer): void {
    const { toasts } = this._host
    const text = !turnedOn
      ? name === undefined
        ? _('Your hero can hit now.')
        : _('%s can hit now.').replace('%s', () => name)
      : hero === 'none'
        ? _('Fighting is on. Now choose a hero.')
        : _('Fighting is on. Your hero can hit now.')
    const taken = {
      undo: () => {
        offer.undo()
        toasts.showToast(_('Undid: %s').replace('%s', () => step))
      },
      left: () => offer.left(),
    }
    this._withNextStep(text, turnedOn ? _('Fighting is on.') : text, (words) =>
      toasts.showWrappingUndoToast(words, taken),
    )
    this.inHand.reported(text)
  }

  reportPictureBrought(name: string, offer: UndoOffer): void {
    // Translators: %s is the name of a set of pictures, such as "Landscape".
    const text = _('Its picture came along: %s').replace('%s', () => _(name))
    this._withNextStep(
      text,
      _('New picture: %s').replace('%s', () => _(name)),
      (words) => this._host.toasts.showWrappingUndoToast(words, offer),
    )
    this.inHand.reported(text)
  }

  /** Said before what else the tap did, so it does not wait behind that toast. */
  reportPictureFailed(): void {
    this._host.toasts.showNotice(_('The picture could not be copied. Try again in Library › Graphics.'))
  }

  reportPictureStays(name: string): void {
    this._host.toasts.showNotice(_('The pictures “%s” stay, something else uses them.').replace('%s', () => _(name)))
  }

  reportGateMade(gateId: string, { name, isNew, isSwitch, thingId }: GateKey, offer: UndoOffer): void {
    const both = isSwitch ? _('Made a gate and its switch') : _('Made a gate and its key')
    // Translators: %s is the name of the item or the switch that opens the gate.
    const title = isNew ? both : _('Made a gate for “%s”').replace('%s', () => name)
    this.gateKey.gateMade(gateId, name, thingId, offer, (undo) =>
      this.inHand.isComing
        ? this._withNextStep(title, title, (words) => this._undoInLines(words, undo))
        : this._host.toasts.showUndoToast(title, undo),
    )
    // Once it stands, the reminder of the key comes in its place.
    this.inHand.reported(null)
  }

  reportDoorLocked(doorId: string, { name, thingId }: GateKey): void {
    this.gateKey.doorLocked(doorId, name, thingId)
  }

  /**
   * Two messages in a row would hide what to do with the new thing behind what making
   * it changed. Both in one are `short`, for a phone has to show the map as well.
   */
  private _withNextStep<T>(words: string, short: string, say: (words: string) => T): T {
    if (!this.inHand.isComing) return say(words)
    const { window, toasts } = this._host
    const tap = forInput(window, { mouse: _('Now click the map.'), finger: _('Now tap the map.') })
    return toasts.askForMap(() => say(`${short}\n${tap}`))
  }

  private _undoInLines(words: string, offer: UndoOffer): Adw.Toast {
    // A toast's own title is one line and cuts off the name on a phone. A long natural width would fold Undo into "…".
    const toast = this._host.toasts.showUndoToast(words, offer, UndoLife.Toast, 10)
    toast.set_custom_title(new Gtk.Label({ label: words, wrap: true, xalign: 0, maxWidthChars: 14 }))
    return toast
  }

  private _askToHide(name: string, keyThingId: string): Adw.Toast {
    const { store, toasts, placeOnMap } = this._host
    const thing = store.findEntity(keyThingId)
    const title =
      thing && flagOfSwitch(thing) !== null
        ? // Translators: %s is the name of a switch that opens a gate.
          _('Now put “%s” somewhere')
        : // Translators: %s is the name of an item, such as Key or Ticket.
          _('Now hide “%s”')
    const toast = new Adw.Toast({
      title: title.replace('%s', () => name),
      useMarkup: false,
      buttonLabel: _('Place it'),
      timeout: 10,
    })
    toast.connect('button-clicked', () => placeOnMap(keyThingId))
    toasts.addToast(toast)
    return toast
  }
}
