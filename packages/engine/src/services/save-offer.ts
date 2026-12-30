import { type EventEmitter, Logger, type Scene } from 'excalibur'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { SaveCardsComponent } from '../components/save-cards.component.ts'
import { effectiveLanguages, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap, type MenuPage } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { openMenu, popMenuPage, pushMenuPage, replaceMenuPage } from './menu-state.ts'
import { chosenLocale, playerOptions } from './player-options.ts'
import { cardPage, SAVE_DAMAGED_PAGE, saveChoiceOf } from './save-menu.ts'
import { CONTINUE_GAME_ROW, LOOK_AGAIN_ROW, newestSave, repairableSlot } from './save-offer-menu.ts'
import { namedSlots, type SaveHost, type SaveSlotId, type SaveSlotInfo } from './save-store.ts'

/** A store that answers sooner is not worth a window saying "One moment". */
const QUIET_MS = 250
/** After this the player can begin without the store. */
const PATIENCE_MS = 5000

/** The saves a page offers to go on from, as they become known. Written by {@link SaveOfferPage} alone. */
export class SaveOffer {
  /** What the store said; `null` while it is asked. */
  public slots: readonly SaveSlotInfo[] | null = null
  /** The store could not be read, or did not answer in time. */
  public unreadable = false
  /** It answered after the player had been told so. */
  public isLate = false
  /** Saves that looked well and did not load. */
  public readonly failed = new Set<SaveSlotId>()
  /** Saves whose older copy could not be put back. */
  public readonly notRestored = new Set<SaveSlotId>()
  /** The slot that is getting its older copy back. */
  public restoring: SaveSlotId | null = null
  /** The player has picked how to begin, and it is on its way: from this save, or another way. */
  public begun: SaveSlotId | 'other' | null = null
  /** Goes up with each reading, so a late answer is told from the last one. */
  public reading = 0
}

/** What tells one of these pages from another. */
export interface SaveOfferPageSpec {
  readonly id: string
  readonly build: (offer: SaveOffer) => MenuPage
  /** The rows that begin without a save, and how. */
  readonly begin: Readonly<Record<string, () => void>>
  /** What a row of `begin` asks before it does it, on a page with that row again. `null` = nothing to ask. */
  readonly ask?: (offer: SaveOffer, row: string) => MenuPage | null
  /** The slots it may offer, asked with each reading. Absent = all of them. */
  readonly offered?: () => ReadonlySet<SaveSlotId>
}

/**
 * A page from which the player goes on from the newest save or begins another
 * way: the title, the end of a game. It reads the saves, draws the page anew
 * when they are known, and lets one pick be carried out at a time. How a run
 * begins is up to the engine, which hears the events; that takes the page away.
 *
 * A damaged save leads to the question the save page asks about it. `SaveMenuSystem`
 * carries the answer out there and here; this page waits for its next reading.
 */
export class SaveOfferPage {
  private readonly logger = Logger.getInstance()
  private offer: SaveOffer | null = null
  /** The page with the question that is open. */
  private asked: string | null = null

  constructor(
    private readonly scene: Scene,
    private readonly events: EventEmitter<EngineEventMap>,
    /** Absent = this game cannot be saved. */
    private readonly host: SaveHost | undefined,
    private readonly spec: SaveOfferPageSpec,
    private readonly languages?: ProjectLanguages,
  ) {}

  /** Hear what the player picks and how a load went. The result goes into the caller's `SubscriptionScope`. */
  listen(): { close(): void }[] {
    return [
      this.events.on(EngineEvent.MENU_ROW_PICKED, ({ page, row }) => {
        if (!this.offer) return
        if (page === this.spec.id) this.pick(this.offer, row)
        else if (page === this.asked) this.answerAsked(this.offer, row)
        const choice = page === SAVE_DAMAGED_PAGE ? saveChoiceOf(row) : null
        if (choice?.kind === 'older') this.awaitOlder(this.offer, choice.slotId)
      }),
      this.events.on(EngineEvent.SAVE_SLOTS_READ, () => {
        if (this.offer?.restoring) this.restored(this.offer, this.offer.restoring)
      }),
      this.events.on(EngineEvent.SAVE_LOAD_FAILED, ({ slotId }) => {
        if (!this.offer || !slotId || this.offer.begun !== slotId) return
        this.offer.failed.add(slotId)
        this.letPick(this.offer)
      }),
      this.events.on(EngineEvent.ERROR, () => this.offer && this.letPick(this.offer)),
    ]
  }

  open(offer: SaveOffer): void {
    this.offer = offer
    void this.read(offer)
  }

  /** Whatever is still on its way has nobody to tell any more. The menu closes with the run. */
  close(): void {
    this.offer = null
    this.asked = null
  }

  private async read(offer: SaveOffer): Promise<void> {
    const { host } = this
    const store = host?.isGuest() ? null : host?.store()
    if (!store || !host) return this.answer(offer, [])
    const waits = this.wait(offer)
    setTimeout(() => waits() && this.show(offer), QUIET_MS)
    let slots: SaveOffer['slots'] = null
    try {
      slots = namedSlots(await store.list(), host)
    } catch (error) {
      this.logger.error('[SaveOfferPage] the saves could not be read:', error)
    }
    if (!waits()) return
    if (offer.unreadable) this.answerLate(offer, slots)
    else this.answer(offer, slots)
  }

  /** Nothing is known until the next answer. What this returns says whether that is still to come. */
  private wait(offer: SaveOffer): () => boolean {
    const reading = ++offer.reading
    const waits = () => this.offer === offer && offer.reading === reading
    offer.slots = null
    offer.unreadable = offer.isLate = false
    setTimeout(() => waits() && this.giveUp(offer), PATIENCE_MS)
    return waits
  }

  private answer(offer: SaveOffer, slots: SaveOffer['slots']): void {
    offer.reading++
    offer.restoring = null
    offer.slots = this.offered(slots)
    offer.unreadable = slots === null
    this.show(offer)
  }

  /** The player need not wait any longer. The answer may still come. */
  private giveUp(offer: SaveOffer): void {
    offer.restoring = null
    offer.unreadable = true
    this.show(offer)
  }

  /**
   * The store has answered after all, and the player may be about to pick a row.
   * So the page takes it only where every row stays in its place; else
   * they look again, and it is there at once.
   */
  private answerLate(offer: SaveOffer, slots: SaveOffer['slots']): void {
    if (!slots) return
    const known = { ...offer, slots: this.offered(slots), unreadable: false, isLate: true }
    const menu = SessionState.get(this.scene, MenuStateComponent)
    const shown = menu?.stack.find(({ id }) => id === this.spec.id)
    if (!shown || !isAsHigh(shown, this.spec.build(known))) return
    offer.isLate = true
    this.answer(offer, slots)
  }

  private offered(slots: SaveOffer['slots']): SaveOffer['slots'] {
    const offered = this.spec.offered?.()
    return offered && slots ? slots.filter(({ slotId }) => offered.has(slotId)) : slots
  }

  private awaitOlder(offer: SaveOffer, slotId: SaveSlotId): void {
    offer.notRestored.delete(slotId)
    offer.restoring = slotId
    this.wait(offer)
    this.show(offer)
  }

  private restored(offer: SaveOffer, slotId: SaveSlotId): void {
    const cards = SessionState.get(this.scene, SaveCardsComponent)
    // An earlier reading, from before the copy was in its place.
    if (!cards || cards.busy.has(slotId)) return
    if (cards.failures.get(slotId) === 'older') offer.notRestored.add(slotId)
    else offer.failed.delete(slotId)
    this.answer(offer, cards.slots)
  }

  /** Draw the page anew where it is open, also below another one. The cursor stays on its row. */
  private show(offer: SaveOffer): void {
    const page = this.spec.build(offer)
    if (SessionState.get(this.scene, MenuStateComponent)) replaceMenuPage(this.scene, page)
    else openMenu(this.scene, page)
  }

  private pick(offer: SaveOffer, row: string): void {
    // A second press while the first one is carried out would begin twice.
    if (offer.begun) return
    const broken = repairableSlot(offer.slots, row)
    if (row === CONTINUE_GAME_ROW) {
      const newest = newestSave(offer.slots, offer.failed)
      if (!newest) return
      offer.begun = newest.slotId
      this.show(offer)
      this.events.emit(EngineEvent.LOAD_REQUESTED, { slotId: newest.slotId })
    } else if (row === LOOK_AGAIN_ROW) {
      void this.read(offer)
      this.show(offer)
    } else if (broken) {
      const locale = chosenLocale(playerOptions(this.scene.engine), this.languages)
      const page = cardPage(broken, locale ?? effectiveLanguages(this.languages).default, false)
      if (page) pushMenuPage(this.scene, page)
    } else if (Object.hasOwn(this.spec.begin, row)) {
      const question = this.spec.ask?.(offer, row)
      if (question) {
        this.asked = question.id
        pushMenuPage(this.scene, question)
      } else this.begin(offer, row)
    }
  }

  private answerAsked(offer: SaveOffer, row: string): void {
    if (offer.begun) return
    if (Object.hasOwn(this.spec.begin, row)) this.begin(offer, row)
    else popMenuPage(this.scene)
  }

  private begin(offer: SaveOffer, row: string): void {
    offer.begun = 'other'
    this.spec.begin[row]()
  }

  private letPick(offer: SaveOffer): void {
    offer.begun = null
    if (offer.slots || offer.unreadable) this.show(offer)
  }
}

/** Whether each row of one page is where it is on the other: as many of them, with as many lines. */
function isAsHigh({ rows }: MenuPage, other: MenuPage): boolean {
  return (
    rows.length === other.rows.length &&
    rows.every(({ details = [] }, i) => details.length === (other.rows[i].details ?? []).length)
  )
}
