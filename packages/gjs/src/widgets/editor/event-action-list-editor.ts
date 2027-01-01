import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import {
  type ActionData,
  AS_THE_MAP,
  BLOCK_MAX_DEPTH,
  CAMERA_EASE_DEFAULT_MS,
  type CameraLookTarget,
  type ComponentData,
  endBefore,
  endsRun,
  type FlagKind,
  type FriendTarget,
  HEAD_SIGNS,
  type HeadSign,
  isHeadSign,
  type GoAwayTarget,
  type GoodbyeTarget,
  ITEM_SLOTS,
  type LocalizedText,
  MAP_MOODS,
  type Named,
  type MoveRouteTarget,
  type MusicChange,
  SIGN_PICTURES,
  TRACE_MAX_TILES,
  type SignTarget,
  REPEAT_MAX_TIMES,
  isInBounds,
  mapBottom,
  mapLeft,
  mapRight,
  mapTop,
  speakerChosen,
  isLockedText,
} from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { discard, signalsOf } from '../../utils/discard.ts'
import { fillOnceOpen } from '../../utils/fill-once-open.ts'
import { comboRow, entryRow, type RowOption, spinRow, switchRow } from '../common/preference-rows.ts'
import { millisecondsOf, secondsDigits, secondsOf } from '../common/seconds.ts'
import {
  askingFor,
  handsOverAt,
  isHandedOver,
  isWantedEveryTime,
  withEveryTime,
  withHandOver,
} from './hand-over.model.ts'
import { type LocalizedEntryRow, localizedEntryRow } from './language-text-row.ts'
import { speakerWritten, TextLanguageState } from './text-language.model.ts'
import { branchesBeside, type BranchBeside, moveIntoBranch, moveOut } from './branch-moves.model.ts'
import { bodyTitle, clip, type CrumbWords, pageCrumbs } from './action-crumbs.model.ts'
import { ActionListPage } from './action-list-page.ts'
import { deepestNote, presentAddActionDialog } from './add-action-dialog.ts'
import { type LookAction, setLookTarget, speedChoices, stayChoices, type TimingChoice } from './camera-look.model.ts'
import {
  type ActionListMember,
  ActionListSession,
  type ActionPath,
  type ActionPlace,
  resolveList,
  childPath,
  type ListPlace,
  STEPS_BODY,
} from './action-list-path.model.ts'
import { ActionPagesDialog } from './action-pages-dialog.ts'
import { arrivalSummary } from './arrival-summary.ts'
import { mapRow } from './map-row.ts'
import { tilePlace } from './tile-place.ts'
import type { ActionMapQuestion, ComponentRefOptions } from './component-inspector.ts'
import { firstQuestion } from './condition-model.ts'
import { ConditionRows } from './condition-rows.ts'
import { flagDisplayName } from './flag-picker.model.ts'
import {
  actionCountLabel,
  meantWords,
  outlineWords,
  signWords,
  slotLabels,
  summaryText,
} from './event-action-summary.ts'
import { flagPickerRow } from './flag-picker-row.ts'
import { personLabel, personPickerRow } from './person-picker-row.ts'
import { answeredLabel } from './question-picker-rows.ts'
import { taskLabel } from './task-picker-row.ts'
import {
  type FriendJoinAction,
  type FriendLeaveAction,
  setFriendTarget,
  setGoodbyeTarget,
  setHelps,
} from './friend.model.ts'
import { type GoAwayAction, setAwayTarget } from './go-away.model.ts'
import {
  type ChangeMoodAction,
  type ChangeMusicAction,
  changesNothing,
  isSystemOff,
  setMusicChange,
  systemNeededBy,
} from './music-and-mood.model.ts'
import { moodWord } from './mood-picker-row.ts'
import { itemDisplayName } from './item-picker.model.ts'
import { itemPickerRow } from './item-picker-row.ts'
import { askIn, asksOn } from './question-outline.model.ts'
import { runsItself } from './routine-picker.model.ts'
import { routinePickerRow } from './routine-picker-row.ts'
import { soundPickerRow } from './sound-picker-row.ts'
import { systemOffRow } from './system-off-row.ts'
import { soundDisplayName } from './sound-picker.model.ts'
import { findThing, isOnAnotherMap } from './thing-picker.model.ts'
import { type DoorTargetState, doorTargetState } from './door-target.model.ts'
import { rememberFocus } from './keep-focus.ts'
import { scrollIntoView } from '../../utils/scroll-into-view.ts'
import { whenShown } from '../../utils/when-shown.ts'
import { attachReorder, type DragState, type RowPlaces, rowMenu } from './list-row-edits.ts'
import {
  type MoveAction,
  type MoveProblem,
  moveProblems,
  type MovePlaceFacts,
  setMoveTarget,
  thingProblem,
  walkerProblem,
  type WalkerProblem,
} from './move-route.model.ts'
import { describeWay } from './move-route-words.ts'
import { MoveStepList } from './move-step-list.ts'
import { thingPickerRow } from './thing-picker-row.ts'
import { setSign, setSignPicture, setSignTarget, type ShowSignAction, showsNoSign } from './show-sign.model.ts'
import type { Picture } from './picture-picker.model.ts'
import { pictureRow } from './picture-row.ts'
import { pixelTexture } from '../../utils/pixel-texture.ts'
import { whomStepMeans } from './whom-it-means.model.ts'
import { OpenWalks, walkLineage } from './walk-preview.model.ts'
import {
  actionIcon,
  type ActionNames,
  isKnownAction,
  type AskAction,
  actionSummary,
  addAnswer,
  blockBodyRows,
  canAddAnswer,
  canRemoveAnswer,
  collectActionIds,
  mayBeOnce,
  newAction,
  flagValueForKind,
  type IfAction,
  isReward,
  isTooDeep,
  leadingTexts,
  makeActionId,
  moveItemTo,
  type RepeatAction,
  type ShowTextAction,
  removeAnswer,
  removeItem,
  setAnswerLabel,
  setCancelOption,
  setRepeatTimes,
  valueEditorKind,
  withOtherwise,
} from './event-action-model.ts'

/** A tile of a map: one that was given room on the left or above has some below 0. */
const TILE_RANGE = { min: -100000, max: 100000, step: 1 }
const QUANTITY_RANGE = { min: 1, max: 100000, step: 1 }
/** In seconds. */
const WAIT_RANGE = { min: 0, max: 100, step: 0.1 }
const FLAG_NUMBER_RANGE = { min: -100000, max: 100000, step: 1 }
/** As much of a name as the menu of a card has room for on a phone. */
const PLACE_LENGTH = 20
type LeaveTraceAction = Extract<ActionData, { type: 'leave-trace' }>

/** How large the picture of a sign is in its row, and one of its pixels before that. */
const SIGN_PX = 32
const SIGN_PIXEL = 8
const TRACE_RANGE = { min: 1, max: TRACE_MAX_TILES, step: 1 }
const REPEAT_RANGE = { min: 0, max: REPEAT_MAX_TIMES, step: 1 }

/** Teleport facing choices — a function so the labels follow the active locale. */
const FACING_OPTIONS = (): RowOption[] => [
  { value: '', label: _('(None)') },
  { value: 'up', label: _('Up') },
  { value: 'down', label: _('Down') },
  { value: 'left', label: _('Left') },
  { value: 'right', label: _('Right') },
]

/**
 * Typed view of the signals {@link EventActionListEditor} registers, layered on the
 * parent's own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface EventActionListEditorSignals extends Adw.PreferencesGroup.SignalSignatures {
  'data-changed': (dataJson: string) => void
  'remove-requested': () => void
  'walk-preview-changed': (walksJson: string) => void
}

type TeleportAction = Extract<ActionData, { type: 'teleport' }>

/** Names one body of one block within a list. */
const bodyKey = (actionId: string, body: string): string => `${actionId}/${body}`

/** What a card is drawn from, apart from the project's options. */
interface CardFacts {
  readonly action: ActionData
  /** The warnings that come from the actions around it. */
  readonly signs: string
}

const sameCard = (a: CardFacts, b: CardFacts): boolean => a.action === b.action && a.signs === b.signs

/**
 * The options as far as the cards of `actions` show them. The other things on
 * the maps, and where one stands, are only read when a picker opens: a thing
 * placed by a friend moves nothing under the person who works here.
 */
function shownOptions(options: ComponentRefOptions, actions: readonly ActionData[]): string {
  const named = JSON.stringify(actions)
  const isNamed = (id?: string) => id !== undefined && named.includes(JSON.stringify(id))
  const placements = options.placements
    ?.filter((thing) => isNamed(thing.value) || isNamed(thing.entityId))
    .map(({ tileX: _x, tileY: _y, scenery: _scenery, visual: _visual, talks: _talks, ...shown }) => shown)
  return JSON.stringify({ ...options, placements })
}

/** What the editors of one component share: the value, the project's options and the way into a body. */
interface ListContext {
  readonly session: ActionListSession
  refOptions(): ComponentRefOptions
  /** The routine whose own list this component is, or `null` for a thing's or an item's. */
  hostRoutine(): string | null
  /** Whether the thing this component belongs to walks; `undefined` where no one thing has it. */
  ownerWalks(): boolean | undefined
  /** Whether this component's list begins by itself, on entering the map. */
  startsByItself(): boolean
  /** Whether a row may lead to another page of the window; not where leaving loses a draft. */
  readonly mayLeave: boolean
  /** Close what this component is shown in and open the list of who made the game. */
  openCredits(): void
  /** The walk cards and steps pages that are open anywhere in the component. */
  readonly walks: OpenWalks
  /** Say again which of them the map should show. */
  walksChanged(): void
  /**
   * Open the list at `path` as a page; its text rows write in `locale` —
   * the language the list it was opened from is writing in. `focusBack`
   * puts the focus on the row that opened it, once the page is popped.
   */
  open(path: ActionPath, locale: string, focusBack: () => void): EventActionListEditor | null
  /** Leave the page on top for the list below it. */
  goUp(): void
  /** Close every page of the component. */
  closePages(): void
  /** Whether the numbers behind a tap on the map are on show. */
  fullView(): boolean
}

/** The actions whose first field is what somebody says. */
const STARTS_WITH_WORDS: ReadonlySet<string | undefined> = new Set(['show-text', 'ask'])

function firstEntry(widget: Gtk.Widget): Adw.EntryRow | null {
  if (widget instanceof Adw.EntryRow) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const found = firstEntry(child)
    if (found) return found
  }
  return null
}

/**
 * Friendly editor for an entity's ordered `actions` list (the event
 * "page" body) — a drop-in replacement for the generic
 * {@link ComponentInspector} JSON field when the component type is
 * `actions`. Each action is an `Adw.ExpanderRow` (summary title + inline
 * fields), reordered from its "⋯" menu or by dragging its handle; an
 * "+" button opens a chooser ({@link presentAddActionDialog}) that appends
 * a default action of the chosen type.
 *
 * A block's body is never drawn inline: its row ("Then · 2 actions")
 * opens the body as a page in an {@link ActionPagesDialog}, holding
 * another editor of this class over that one sub-list (its `path`). All
 * of them share one {@link ActionListSession}, so an edit on any page is
 * an edit of the one value, and every mutation emits `data-changed` with
 * the whole `{ type:'actions', actions }` `ComponentData` JSON from the
 * editor the host created — the same contract the host
 * ({@link EntityComponentsEditor}) already applies.
 *
 * That editor also emits `walk-preview-changed` while it is on screen: the
 * walks up to the one whose card or steps page was opened or edited last
 * (JSON, `''` for none), for a host that can draw the way on a map.
 */
export class EventActionListEditor extends Adw.PreferencesGroup implements ActionListMember {
  private readonly _ctx: ListContext
  /** Where this editor's list sits in the component; `[]` for the component's own list. */
  private readonly _path: ActionPath
  /** The host's own options; only the editor of the component's own list holds them. */
  private readonly _ownRefOptions: ComponentRefOptions = {}
  /** The bodies opened from this component; only the editor of its own list owns them. */
  private _pages: ActionPagesDialog | null = null
  /** The language every text row of this editor is writing in. */
  private readonly _textLanguage = new TextLanguageState()
  /** The header of a page follows its language too. */
  private _languageSwitched: (() => void) | null = null
  private _rows: Adw.PreferencesRow[] = []
  /** The action a row in `_rows` shows, so a redraw can put the focus back on it. */
  private readonly _rowActions = new Map<Adw.PreferencesRow, string>()
  /** The words of each answer in the open cards, by the id of the answer. */
  private readonly _answerRows = new Map<string, Adw.EntryRow>()
  /** What the cards in `_rows` show, by place. */
  private _cards: CardFacts[] = []
  /** How the text rows of a card stop following the language, and those of the card being built. */
  private readonly _cardTextRows = new Map<Adw.PreferencesRow, (() => void)[]>()
  private _textRowsOfCard: (() => void)[] = []
  /** The rows that open a body, by {@link bodyKey}; replaced on every rebuild. */
  private readonly _bodyRows = new Map<string, Gtk.Widget>()
  /** Say again what is behind each of them. */
  private readonly _bodySays = new Map<string, () => void>()
  /** By the id of an `if`: the rows of what its branches say. */
  private readonly _saidRows = new Map<string, Adw.PreferencesRow[]>()
  /** The "Goes to" row of each teleport, by action id. */
  private readonly _mapRows = new Map<string, Gtk.Widget>()
  /** The "Change what it does" row of each routine call, by action id. */
  private readonly _visitRows = new Map<string, Gtk.Widget>()
  private _addButton: Gtk.Button
  /** The open "Add action" chooser of this editor's list. */
  private _chooser: Adw.Dialog | null = null
  private _expanded = new Set<string>()
  private readonly _drag: DragState = { drag: null }
  private _removeButton: Gtk.Button
  /** Suppresses `data-changed` while (re)building rows from data. */
  private _silent = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgEventActionListEditor',
        Signals: {
          // The whole `actions` ComponentData, JSON-stringified, on any change.
          'data-changed': { param_types: [GObject.TYPE_STRING] },
          // The header remove (🗑) was clicked — remove the whole component.
          'remove-requested': {},
          // The walks up to the open one as JSON, `''` when none is open or the list is off screen.
          'walk-preview-changed': { param_types: [GObject.TYPE_STRING] },
        },
      },
      EventActionListEditor,
    )
  }

  declare connect: GObject.SignalMethods<this, EventActionListEditorSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, EventActionListEditorSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, EventActionListEditorSignals>['emit']

  /** The name of the thing this list belongs to, where the host has one. */
  private _ownerName = ''
  /** See {@link ListContext.ownerWalks}; only the editor of the own list holds it. */
  private _ownerWalks: boolean | undefined
  /** See {@link ListContext.startsByItself}; only the editor of the own list holds it. */
  private _startsByItself = false
  /** The routine this component's list is the body of; only the editor of the own list holds it. */
  private _hostRoutine: string | null = null
  /** See {@link ListContext.fullView}; only the editor of the own list holds it. */
  private _fullView = true
  /** The last `walk-preview-changed` of the editor of the own list. */
  private _shownWalks = ''
  /** What an empty own list says. */
  private readonly _emptyText: string | undefined

  /**
   * The editor of a component's own list. `ofItem` for what using an item
   * does, which belongs to no thing on a map;
   * `emptyText` replaces what an empty own list says; `mayLeave: false`
   * is for a host that holds an unsaved draft, so no row leads away from it.
   * `page` is how a body's editor is made; hosts never pass it.
   */
  constructor(
    options: { ofItem?: boolean; title?: string; emptyText?: string; mayLeave?: boolean } = {},
    page?: { ctx: ListContext; path: ActionPath; locale: string },
  ) {
    super({ title: options.title ?? _('Actions') })
    this._path = page?.path ?? []
    this._emptyText = options.emptyText
    this._ctx = page?.ctx ?? {
      session: new ActionListSession(options.ofItem ?? false, (value) => {
        this.emit('data-changed', JSON.stringify(value))
        this._publishWalks()
      }),
      mayLeave: options.mayLeave ?? true,
      openCredits: () => this._openCredits(),
      walks: new OpenWalks(),
      walksChanged: () => this._publishWalks(),
      refOptions: () => this._ownRefOptions,
      hostRoutine: () => this._hostRoutine,
      ownerWalks: () => this._ownerWalks,
      startsByItself: () => this._startsByItself,
      open: (path, locale, focusBack) => this._openPage(path, locale, focusBack),
      goUp: () => this._pages?.goUp(),
      closePages: () => this._pages?.force_close(),
      fullView: () => this._fullView,
    }
    this._ctx.session.join(this)
    this._textLanguage.setLanguages(this._refOptions.languages)
    if (page) this._textLanguage.locale = page.locale

    this._addButton = this._buildAddButton()
    this._removeButton = new Gtk.Button({
      iconName: 'user-trash-symbolic',
      tooltipText: _('Remove'),
      cssClasses: ['flat'],
      valign: Gtk.Align.CENTER,
      visible: false,
    })
    signalsOf(this).connect(this._removeButton, 'clicked', () => this.emit('remove-requested'))

    const headerBox = new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL, spacing: 6 })
    headerBox.append(this._addButton)
    headerBox.append(this._removeButton)
    this.set_header_suffix(headerBox)

    this._rebuild()
  }

  /** Populate from the `actions` component data (no `data-changed` echo). */
  setData(data: ComponentData): void {
    const { type: _type, actions: raw, ...others } = data
    this._ctx.session.others = others
    if (!this._ctx.session.replace(Array.isArray(raw) ? (raw as ActionData[]) : [])) return
    // A body that is gone (removed here or by a peer) cannot stay open.
    this._pages?.prune((path) => this._ctx.session.isLive(path))
    this._publishWalks()
  }

  /** Project-scoped picker options (drives the teleport target-map combo). */
  setRefOptions(options: ComponentRefOptions): void {
    // The host re-sends the same options after every edit; a rebuild then
    // would drop the focus of the row being typed in.
    const { root } = this._ctx.session
    const isSame = shownOptions(options, root) === shownOptions(this._ownRefOptions, root)
    // The same object for good: a picker that is not drawn again reads where things stand by now.
    for (const key of Object.keys(this._ownRefOptions)) delete this._ownRefOptions[key as keyof ComponentRefOptions]
    Object.assign(this._ownRefOptions, options)
    if (isSame) return
    this._ctx.session.refreshAll()
  }

  /**
   * The start of every page's trail. `isThing` when the list belongs to the
   * thing of that name, so the sentences can say it for "This thing"; a
   * routine or an item runs for somebody else.
   */
  setOwnerName(name: string, isThing = false): void {
    if (name === this._ownerName) return
    this._ownerName = name
    this._ctx.session.thingName = isThing ? name : ''
    this._ctx.session.refreshAll()
  }

  /** See {@link ActionListSession.takeOutTalk}; the thing itself knows what it says. */
  setTakeOutTalk(takeOut: (id: string) => boolean): void {
    this._ctx.session.takeOutTalk = takeOut
  }

  /** What `action` does, as its card says it. */
  titleOf(action: ActionData): string {
    return this._summary(action)
  }

  /** Whether the thing this list belongs to can walk, where the host knows the thing. */
  setOwnerWalks(walks: boolean): void {
    if (walks === this._ownerWalks) return
    this._ownerWalks = walks
    this._ctx.session.refreshAll()
  }

  /** Whether nobody sets this list off, where the host knows it. */
  setStartsByItself(starts: boolean): void {
    if (starts === this._startsByItself) return
    this._startsByItself = starts
    this._ctx.session.refreshAll()
  }

  /** Who says the words the thing has beside this list. */
  setOwnerSpeaker(speaker: LocalizedText | undefined, person: Named | null = null): void {
    const { session } = this._ctx
    const own = () => JSON.stringify(session.ownSpeaker(this._textLanguage.languages))
    const before = own()
    session.thingSpeaker = speaker
    session.person = person
    // The open texts show it.
    if (own() !== before) this._textLanguage.refreshAll()
  }

  /** Say that this list is routine `id`'s own, so the picker can refuse a call that comes back to it. */
  setRoutineId(id: string): void {
    if (id === this._hostRoutine) return
    this._hostRoutine = id
    this._ctx.session.refreshAll()
  }

  /** Full view shows the numbers behind a "Goes to" too. */
  setFullView(fullView: boolean): void {
    if (fullView === this._fullView) return
    this._fullView = fullView
    this._ctx.session.refreshAll()
  }

  /**
   * Show the action at `place` as somebody left it: every page on the way to
   * its list open, its card too, the focus on where it goes. Only for the
   * editor of the component's own list, once it is on screen. What is gone
   * by now is left out. `then` runs once the focus is there.
   */
  reveal(place: ActionPlace, then: () => void = () => {}): void {
    let editor: EventActionListEditor | null = this
    for (const { action, body } of place.path) {
      if (!editor || !this._ctx.session.resolve(childPath(editor._path, action, body))) {
        then()
        return
      }
      editor._expandCard(action)
      editor = editor._openBody(action, body)
    }
    editor?._expandCard(place.action)
    // After the dialog and its page chose a focus of their own.
    GLib.idle_add(GLib.PRIORITY_LOW, () => {
      const row = editor?._mapRows.get(place.action) ?? editor?._cardOf(place.action)
      if (!row) then()
      // The card is only opening: a row that is not on screen yet loses the focus again.
      else
        whenShown(row, () => {
          // A card that is no field gives the focus to its head.
          if (!row.grab_focus()) row.child_focus(Gtk.DirectionType.TAB_FORWARD)
          scrollIntoView(() => row)
          then()
        })
      return GLib.SOURCE_REMOVE
    })
  }

  /** Add a step at the end of the own list, its card open and in sight. */
  addStep(type: ActionData['type']): void {
    this._add(this._actions, type)
  }

  /** Open the card of the action `id`, which the host has just put into the list, and bring it into sight. */
  showNew(id: string): void {
    this._expandCard(id)
    this._revealNew(id)
    this._scrollToWords(id)
  }

  /** The sentences of the branches are at the end of a card that is still opening. */
  private _scrollToWords(id: string): void {
    const words = this._saidRows.get(id)?.at(-1)
    const opening = words?.get_ancestor(Gtk.Revealer.$gtype) as Gtk.Revealer | null | undefined
    if (!words || !opening) return
    signalsOf(words).connectUntil(opening, 'notify::child-revealed', () => {
      const viewport = words.get_ancestor(Gtk.Viewport.$gtype) as Gtk.Viewport | null
      viewport?.scroll_to(words, null)
      return true
    })
  }

  /** A card that came from another list is as it was: nobody means to write in it now. */
  arrived(id: string): void {
    if (this._actions.some((action) => action.id === id)) this._reveal(id, (row) => this._focusInCard(row, row))
  }

  /** Words typed on a page of a body show on the row that leads there. */
  fieldChanged(): void {
    for (const say of this._bodySays.values()) say()
  }

  private _cardOf(id: string): Adw.PreferencesRow | undefined {
    return [...this._rowActions].find(([, action]) => action === id)?.[0]
  }

  private _expandCard(id: string): void {
    for (const [row, action] of this._rowActions) {
      if (action === id && row instanceof Adw.ExpanderRow) row.set_expanded(true)
    }
  }

  /** Show / hide the header remove (🗑) button. */
  setRemovable(removable: boolean): void {
    this._removeButton.set_visible(removable)
  }

  /** Another editor of this component changed it: draw the list again. */
  refresh(isWhole: boolean): void {
    const changed = isWhole ? null : this._changedCards()
    if (changed?.length === 0) return
    // Whoever types in a card that stays is not disturbed at all.
    const focus = this.get_root()?.get_focus()
    const staysPut = changed && !changed.some((i) => focus?.is_ancestor(this._rows[i]))
    const restoreFocus = staysPut ? () => {} : this._rememberFocus()
    if (changed) this._replaceCards(changed)
    else this._rebuild()
    restoreFocus()
  }

  /** The places whose card no longer shows its action, or `null` where all are drawn again. */
  private _changedCards(): number[] | null {
    const list = this._actions
    if (list.length === 0 || list.length !== this._cards.length) return null
    return list.flatMap((_action, i) => (sameCard(this._cards[i], this._cardFacts(list, i)) ? [] : [i]))
  }

  private _replaceCards(places: readonly number[]): void {
    this._silent = true
    const list = this._actions
    for (const i of places) {
      const old = this._rows[i]
      const box = old.get_parent() as Gtk.ListBox
      this._dropCard(old)
      discard(box, old)
      const row = this._buildCard(list, i)
      box.insert(row, i)
      this._rows[i] = row
    }
    this._noteCards()
    this._silent = false
  }

  /** What the card at `index` was drawn from. */
  private _cardFacts(list: ActionData[], index: number): CardFacts {
    const neverReached = endBefore(list, index, this._routineEnds) !== undefined
    return { action: list[index], signs: [neverReached, endsRun(list[index], this._routineEnds)].join() }
  }

  private _noteCards(): void {
    const list = this._actions
    this._cards = list.map((_action, i) => this._cardFacts(list, i))
  }

  private _buildCard(list: ActionData[], index: number): Adw.ExpanderRow {
    this._textRowsOfCard = []
    const row = this._buildActionRow(list, index)
    this._rowActions.set(row, list[index].id)
    this._cardTextRows.set(row, this._textRowsOfCard)
    return row
  }

  private _dropCard(row: Adw.PreferencesRow): void {
    this._rowActions.delete(row)
    for (const dispose of this._cardTextRows.get(row) ?? []) dispose()
    this._cardTextRows.delete(row)
  }

  private _rememberFocus(focus?: Gtk.Widget): () => void {
    return rememberFocus(
      this,
      () => this._rows,
      (row) => this._rowActions.get(row as Adw.PreferencesRow),
      focus,
    )
  }

  /** See {@link PlaceKeeper}. */
  holdPlace(widget: Gtk.Widget): () => void {
    return this._rememberFocus(widget)
  }

  /** Put the focus where the first or next action is added. */
  focusAdd(): void {
    this._rows.at(-1)?.grab_focus()
  }

  /** Only for the editor of the own list: the pages report through it. */
  private _publishWalks(): void {
    const lineage = this.get_mapped() ? this._ctx.walks.lineage(this._ctx.session.root) : null
    const walks = lineage ? JSON.stringify(lineage) : ''
    if (walks === this._shownWalks) return
    this._shownWalks = walks
    this.emit('walk-preview-changed', walks)
  }

  vfunc_map(): void {
    super.vfunc_map()
    this._ctx.walksChanged()
  }

  vfunc_unmap(): void {
    // Neither the chooser nor the pages outlive the editor they write through.
    this._chooser?.force_close()
    // The pages edit this component through this editor; once it is out of
    // view (its host closed or rebuilt it) they have nothing to write to.
    // Not in `vfunc_unroot()`: GJS runs that from the GC sweep.
    this._pages?.force_close()
    super.vfunc_unmap()
    this._ctx.walksChanged()
  }

  private get _refOptions(): ComponentRefOptions {
    return this._ctx.refOptions()
  }

  /** This editor's own list, the array inside the component's value. */
  private get _actions(): ActionData[] {
    return this._ctx.session.resolve(this._path)?.list ?? []
  }

  /** What this editor's list may hold. A path that no longer resolves may hold nothing new. */
  private _place(): ListPlace {
    return this._ctx.session.resolve(this._path)?.place ?? { depth: BLOCK_MAX_DEPTH }
  }

  private _isInRepeat(): boolean {
    return this._path.some(({ action }, depth) => {
      const list = this._ctx.session.resolve(this._path.slice(0, depth))?.list
      return list?.find(({ id }) => id === action)?.type === 'repeat'
    })
  }

  /** Push the list at `path` as a page; the first one opens the dialog. */
  private _openPage(path: ActionPath, locale: string, focusBack: () => void): EventActionListEditor | null {
    if (!this._pages) {
      const dialog = new ActionPagesDialog()
      dialog.connect('closed', () => {
        if (this._pages === dialog) this._pages = null
      })
      this._pages = dialog
      dialog.present(this)
    }
    // What the page holds: the steps of a walk, or another list of actions.
    const steps = this._ctx.session.resolveSteps(path) ? new MoveStepList(this._ctx.session, path) : null
    const editor = steps ? null : new EventActionListEditor({ title: _('Actions') }, { ctx: this._ctx, path, locale })
    const content = (steps ?? editor) as MoveStepList | EventActionListEditor
    const walkId = steps ? path[path.length - 1].action : null
    // A member of its own, so the header follows every redraw of the list.
    const header: ActionListMember = {
      refresh: () => this._describePage(page, editor?._textLanguage ?? this._textLanguage),
    }
    if (editor) editor._languageSwitched = () => header.refresh(true)
    const page: ActionListPage = new ActionListPage({
      path,
      content,
      bottomBar: steps?.addBar,
      onGoTo: (depth) => this._pages?.goTo(depth),
      onDetach: (popped) => {
        if (popped) focusBack()
        // The page's block may be gone (removed by a peer) with its chooser still open.
        editor?._chooser?.force_close()
        this._ctx.session.leave(content)
        this._ctx.session.leave(header)
        // The cards left open on this page are gone with it, and so is a steps page.
        for (const id of editor?._expanded ?? []) this._ctx.walks.close('card', id)
        if (walkId) this._ctx.walks.close('page', walkId)
        this._ctx.walksChanged()
      },
    })
    this._ctx.session.join(header)
    header.refresh(true)
    this._pages.open(page)
    if (walkId) {
      this._ctx.walks.open('page', walkId)
      this._ctx.walksChanged()
    }
    return editor
  }

  /** Only for the editor of the own list, which knows every dialog above the map. */
  private _openCredits(): void {
    // Before anything closes, while this widget still reaches the window's actions.
    const dialog = this.get_ancestor(Adw.Dialog.$gtype) as Adw.Dialog | null
    this.activate_action('win.mode', GLib.Variant.new_string('game'))
    this.activate_action('win.game-section', GLib.Variant.new_string('about'))
    this._pages?.force_close()
    // A routine's page stores what was typed when it closes.
    dialog?.close()
  }

  private _crumbWords(language: TextLanguageState): CrumbWords {
    return {
      thenBody: _('Then'),
      otherwise: _('Otherwise'),
      eachTime: _('Each time'),
      theWay: _('The way'),
      answer: (i) => this._answerName(i),
      block: (action) => this._summary(action, language),
      says: language.words,
    }
  }

  private _describePage(page: ActionListPage, language: TextLanguageState): void {
    const words = this._crumbWords(language)
    const crumbs = pageCrumbs(this._ctx.session.root, page.path, this._ownerName || _('Actions'), words)
    // A path that leads nowhere is about to be pruned; keep what it says.
    if (crumbs) page.describe(crumbs)
  }

  /** Open body `body` of the block `actionId` as a page. */
  private _openBody(actionId: string, body: string): EventActionListEditor | null {
    const key = bodyKey(actionId, body)
    // Looked up when the page goes: an edit on it rebuilds these rows.
    const page = this._ctx.open(childPath(this._path, actionId, body), this._textLanguage.locale, () => {
      this._bodyRows.get(key)?.grab_focus()
    })
    page?._openOnlyWords()
    return page
  }

  /** A page that only says something is opened for those words; the keyboard is in them while there are none. */
  private _openOnlyWords(): void {
    const [only, ...more] = this._actions
    if (only?.type !== 'show-text' || more.length > 0) return
    this._expandCard(only.id)
    if (this._textLanguage.words(only.text) === '') this._revealNew(only.id)
  }

  /** The "+" in the header: opens the chooser for this editor's own list. */
  private _buildAddButton(): Gtk.Button {
    const button = new Gtk.Button({
      iconName: 'list-add-symbolic',
      tooltipText: _('Add action'),
      cssClasses: ['flat'],
      valign: Gtk.Align.CENTER,
    })
    button.update_property([Gtk.AccessibleProperty.LABEL], [_('Add action')])
    signalsOf(button).connect(button, 'clicked', () => this._presentChooser())
    return button
  }

  private _presentChooser(): void {
    this._chooser?.force_close()
    const chooser = presentAddActionDialog(this, this._place(), (type) => {
      // Looked up now, not when the chooser opened: a refill swaps the arrays.
      const list = this._ctx.session.resolve(this._path)?.list
      if (list) this._add(list, type)
    })
    chooser.connect('closed', () => {
      if (this._chooser === chooser) this._chooser = null
    })
    this._chooser = chooser
  }

  private _mapLabel(id: string): string {
    if (!id) return _('Not chosen yet')
    return this._refOptions.maps?.find((m) => m.value === id)?.label ?? id
  }

  /** A field changed: the host hears the whole component once. */
  private _emitChange(): void {
    if (this._silent) return
    this._noteCards()
    this._ctx.session.changed(this, false)
  }

  /** One structural edit = one rebuild + ONE `data-changed`, so it is one undo step. */
  private _commit(): void {
    this._rebuild()
    this._ctx.session.changed(this, true)
  }

  private _add(list: ActionData[], type: ActionData['type']): void {
    const id = makeActionId(type, this._takenIds())
    list.push(
      newAction(type, id, {
        ownerWalks: this._ctx.ownerWalks(),
        hasThing: !this._ctx.session.ofItem && this._ctx.hostRoutine() === null,
        repeats: this._isInRepeat(),
        handsOver: handsOverAt(this._ctx.session.root, this._path, this._refOptions.items ?? []),
        question: firstQuestion(this._refOptions),
        speaker: this._ctx.session.speakerAt(this._path),
      }),
    )
    this._expanded.add(id)
    this._commit()
    this._revealNew(id)
    // The first use is the wish to have it; the window says so, with the way back.
    const system = systemNeededBy(type)
    if (system) this.activate_action('win.use-game-system', GLib.Variant.new_string(system))
  }

  /** The new card is at the end of the list, often below the edge of a phone. */
  private _revealNew(id: string): void {
    this._reveal(id, (row) => this._showWhole(row))
  }

  private _reveal(id: string, show: (row: Gtk.Widget) => void): void {
    // After the chooser gave the focus back and the page was filled again.
    GLib.idle_add(GLib.PRIORITY_LOW, () => {
      const row = this._cardOf(id)
      if (row) whenShown(row, () => show(row))
      return GLib.SOURCE_REMOVE
    })
  }

  /** Whoever adds an answer types it next. On the head of the card a space would close it over their words. */
  private _revealAnswer(id: string): void {
    // After the page was filled again, as for a new card.
    GLib.idle_add(GLib.PRIORITY_LOW, () => {
      const row = this._answerRows.get(id)
      if (row) whenShown(row, () => this._focusInCard(row, row))
      return GLib.SOURCE_REMOVE
    })
  }

  /**
   * The keyboard goes to the head of the card; what is to be filled in is
   * below that. Where that is words, it goes right to them.
   */
  private _showWhole(row: Gtk.Widget): void {
    const text = STARTS_WITH_WORDS.has(this._typeOf(row)) ? firstEntry(row) : null
    if (text) whenShown(text, () => this._focusInCard(text, row))
    else this._focusInCard(row, row)
  }

  private _typeOf(row: Gtk.Widget): string | undefined {
    const id = this._rowActions.get(row as Adw.PreferencesRow)
    return this._actions.find((action) => action.id === id)?.type
  }

  private _focusInCard(target: Gtk.Widget, row: Gtk.Widget): void {
    target.grab_focus()
    const viewport = row.get_ancestor(Gtk.Viewport.$gtype)
    if (viewport instanceof Gtk.Viewport) viewport.scroll_to(row, null)
  }

  /** Reorder inside `list` in place — rows hold the array by reference. */
  private _moveIn(list: unknown[], from: number, to: number): void {
    if (to < 0 || to >= list.length || from === to) return
    list.splice(0, list.length, ...moveItemTo(list, from, to))
    this._commit()
  }

  private _removeIn(list: unknown[], index: number): void {
    list.splice(0, list.length, ...removeItem(list, index))
    this._commit()
  }

  /**
   * Merge a field patch into the action `id` at `index` (no rebuild — keeps the row expanded).
   * A friend may have removed it since: another action is at its place then, or none.
   */
  private _patch(list: ActionData[], index: number, id: string, patch: Record<string, unknown>): void {
    if (list[index]?.id !== id) return
    list[index] = { ...list[index], ...patch } as ActionData
  }

  private _rebuild(): void {
    this._silent = true
    this._textLanguage.setLanguages(this._refOptions.languages)
    this._textLanguage.reset()
    this._textLanguage.track(() => this._sayInLanguage())
    for (const row of this._rows) discard(this, row)
    this._rows = []
    this._rowActions.clear()
    this._answerRows.clear()
    this._cardTextRows.clear()
    this._bodyRows.clear()
    this._bodySays.clear()
    this._saidRows.clear()
    this._mapRows.clear()
    this._visitRows.clear()

    if (this._actions.length === 0) {
      this._appendRow(new Adw.ActionRow({ title: this._emptyMessage(), titleLines: 0, activatable: false }))
    } else {
      const list = this._actions
      for (let i = 0; i < list.length; i++) {
        this._appendRow(this._buildCard(list, i))
      }
    }
    // The same chooser as the header's "+", where the eye is after the last step.
    const add = new Adw.ButtonRow({ title: _('Add action'), startIconName: 'list-add-symbolic' })
    signalsOf(add).connect(add, 'activated', () => this._presentChooser())
    this._appendRow(add)
    // The own list of a thing is never that deep; what its host says above it stays.
    if (this._path.length > 0) this.set_description(isTooDeep('ask', this._place()) ? deepestNote() : null)
    this._noteCards()
    this._silent = false
  }

  /** What an empty list is for, which depends on when it runs. */
  private _emptyMessage(): string {
    const step = this._path[this._path.length - 1]
    if (!step) return this._emptyText ?? _('Nothing happens yet. Add what should happen here.')
    switch (step.body) {
      case 'then':
        return _('Nothing happens yet. Add what should happen when this is true.')
      case 'otherwise':
        return _('Nothing happens yet. Add what should happen when this is not true.')
      case 'actions':
        return _('Nothing happens yet. Add what should happen each time.')
      default:
        return _('Nothing happens yet. Add what should happen after this answer.')
    }
  }

  private _appendRow(row: Adw.PreferencesRow): void {
    this.add(row)
    this._rows.push(row)
  }

  /** Remember which expanders are open across rebuilds, keyed by stable id. */
  private _trackExpanded(row: Adw.ExpanderRow, key: string): void {
    row.set_expanded(this._expanded.has(key))
    signalsOf(row).connect(row, 'notify::expanded', () => {
      if (this._silent) return
      if (row.get_expanded()) this._expanded.add(key)
      else this._expanded.delete(key)
    })
  }

  private _summaryText() {
    const text = summaryText()
    const { thingName } = this._ctx.session
    return thingName ? { ...text, thisThing: () => thingName } : text
  }

  /** The row title of `action`: a sentence with the project's names in it, its words in the `language` being written. */
  private _summary(action: ActionData, language = this._textLanguage): string {
    const names: ActionNames = {
      map: (id) => this._mapLabel(id),
      flag: (id) => this._flagLabel(id),
      item: (id) => this._itemLabel(id),
      sound: (id) => this._soundLabel(id),
      routine: (id) => this._routineLabel(id),
      placement: (id) => this._placementLabel(id),
      person: (id) => personLabel(this._refOptions, id),
      task: (id) => taskLabel(this._refOptions, id),
      answered: (leaf) => answeredLabel(this._refOptions, leaf),
      words: language.words,
    }
    return actionSummary(action, names, this._summaryText())
  }

  /** The language was switched: whatever repeats authored words says them in the new one. */
  private _sayInLanguage(): void {
    for (const [row, id] of this._rowActions) {
      const action = this._actions.find((held) => held.id === id)
      if (action) row.set_title(this._summary(action))
    }
    this.fieldChanged()
    this._languageSwitched?.()
  }

  private _buildActionRow(list: ActionData[], index: number): Adw.ExpanderRow {
    const action = list[index]
    // A title holds authored words and comparisons such as "Coins < 3", never markup.
    const row = new Adw.ExpanderRow({ useMarkup: false, title: this._summary(action) })
    row.add_prefix(new Gtk.Image({ iconName: actionIcon(action) }))
    row.add_suffix(this._buildRowMenu(list, index, _('Remove action'), true, () => this._otherPlaces(list, index)))
    this._attachReorder(row, list, index)
    this._trackExpanded(row, action.id)
    // A closed walk says its way and a closed question what its answers ask; open, their own rows do.
    const isNeverReached = endBefore(list, index, this._routineEnds) !== undefined
    const showWay = () => {
      const held = list[index]
      if (isNeverReached) return row.set_subtitle(_('This never happens: the list ends before it.'))
      if (held.type === 'move-route') row.set_subtitle(row.get_expanded() ? '' : describeWay(held.steps))
      if (held.type === 'ask') row.set_subtitle(row.get_expanded() ? '' : this._asksOn(held))
    }
    signalsOf(row).connect(row, 'notify::expanded', showWay)
    showWay()
    if (action.type === 'move-route') this._reportExpanded(row, action.id)
    if (this._isSkipped(action) || isNeverReached) {
      const warning = new Gtk.Image({ iconName: 'dialog-warning-symbolic', cssClasses: ['warning'] })
      warning.update_property([Gtk.AccessibleProperty.LABEL], [_('Skipped by the game')])
      row.add_suffix(warning)
    }

    const afterEdit = () => {
      if (this._silent || list[index]?.id !== action.id) return
      row.set_title(this._summary(list[index]))
      showWay()
      this._emitChange()
    }
    this._fillCard(row, () => this._addFields(row, list, index, afterEdit))
    return row
  }

  /** The fields of a card are there once it opens; they report nothing while they are made. */
  private _fillCard(row: Adw.ExpanderRow, fill: () => void): void {
    const textRows = this._textRowsOfCard
    fillOnceOpen(row, () => {
      const wasSilent = this._silent
      this._silent = true
      this._textRowsOfCard = textRows
      fill()
      this._silent = wasSilent
    })
  }

  private _addFields(row: Adw.ExpanderRow, list: ActionData[], index: number, afterEdit: () => void): void {
    const action = list[index]
    // "Stop here" says it anyway, and whoever puts it there means it.
    if (action.type !== 'stop' && index < list.length - 1 && endsRun(action, this._routineEnds)) {
      row.add_row(this._warningRow(_('Nothing after this happens. Move this step to the bottom.')))
    }
    if (action.type === 'if') this._addIfRows(row, list, index, afterEdit)
    else for (const fieldRow of this._buildFields(action, list, index, afterEdit)) row.add_row(fieldRow)
    // A walk says it right below who walks.
    if (action.type !== 'move-route') for (const line of this._whomItMeans(action)) row.add_row(line)
    // An item's use belongs to no thing that could remember it.
    if ((mayBeOnce(action.type) || (action.once && isReward(action.type))) && !this._ctx.session.ofItem) {
      row.add_row(
        switchRow(_('Only the first time'), action.once === true, (on) => {
          this._patch(list, index, action.id, { once: on || undefined })
          afterEdit()
        }),
      )
    }
  }

  /** An expanded walk card asks for its way on the map. */
  private _reportExpanded(row: Adw.ExpanderRow, id: string): void {
    const report = () => {
      if (row.get_expanded()) this._ctx.walks.open('card', id)
      else this._ctx.walks.close('card', id)
      this._ctx.walksChanged()
    }
    signalsOf(row).connect(row, 'notify::expanded', report)
    report()
  }

  /** The "⋯" menu of an action or answer row. */
  private _buildRowMenu(
    list: unknown[],
    index: number,
    removeLabel: string,
    canRemove: boolean,
    places?: () => RowPlaces[],
  ): Gtk.MenuButton {
    return rowMenu({
      index,
      length: list.length,
      removeLabel,
      canRemove,
      move: (to) => this._moveIn(list, index, to),
      remove: () => this._removeAt(list, index),
      places,
    })
  }

  /** The branches beside the card at `index`, and the way out of the one it is in. */
  private _otherPlaces(list: ActionData[], index: number): RowPlaces[] {
    const beside = Map.groupBy(branchesBeside(list, index, this._place()), ({ block }) => block)
    const into = [...beside].map(([block, branches]) => ({
      // Translators: a heading in the menu of an action, above "Then" and "Otherwise"; %s is like 'If “Bell” is in the bag'.
      title: _('Put into “%s”').replace('%s', () => clip(this._summary(block), PLACE_LENGTH)),
      choices: branches.map((branch) => ({
        label: clip(bodyTitle(block, branch.body, this._crumbWords(this._textLanguage)), PLACE_LENGTH),
        enabled: branch.fits,
        choose: () => this._putInto(list, index, branch),
      })),
    }))
    const around = this._blockAround()
    if (!around) return into
    // Translators: in the menu of an action that is inside another one, to put it below that; %s is like 'If “Bell” is in the bag'.
    const label = _('Put below “%s”').replace('%s', () => clip(this._summary(around), PLACE_LENGTH))
    return [...into, { choices: [{ label, choose: () => this._takeOut(list[index].id) }] }]
  }

  /** The card this list is inside of, `null` for the component's own list. */
  private _blockAround(): ActionData | null {
    const step = this._path.at(-1)
    if (!step) return null
    const list = resolveList(this._ctx.session.root, this._path.slice(0, -1))?.list
    return list?.find(({ id }) => id === step.action) ?? null
  }

  private _putInto(list: ActionData[], index: number, branch: BranchBeside): void {
    moveIntoBranch(list, index, branch)
    this._expanded.add(branch.block.id)
    this._commit()
    this.arrived(branch.block.id)
  }

  /** Whoever takes a card out sees where it went: behind the block, one page up. */
  private _takeOut(id: string): void {
    const { session } = this._ctx
    moveOut(
      session.root,
      this._path,
      this._actions.findIndex((action) => action.id === id),
    )
    this._commit()
    this._ctx.goUp()
    session.announceArrival(id)
  }

  /** Remove item `index` of `list`; an answer goes through the ask so a cancel choice pointing at it is dropped. */
  private _removeAt(list: unknown[], index: number): void {
    const owner = this._askOwning(list)
    if (owner) {
      owner.list[owner.index] = removeAnswer(owner.ask, index)
      this._commit()
      return
    }
    // The first words of the thing are in there too: they stay.
    if (list === this._actions && this._ctx.session.takeOutTalk(this._actions[index].id)) return
    this._removeIn(list, index)
  }

  /** The `ask` in this editor's list whose answers `options` is — answers are only ever edited on their ask's row. */
  private _askOwning(options: unknown[]): { list: ActionData[]; index: number; ask: AskAction } | null {
    const list = this._actions
    const index = list.findIndex((a) => a.type === 'ask' && a.options === options)
    return index < 0 ? null : { list, index, ask: list[index] as AskAction }
  }

  private _attachReorder(row: Adw.ExpanderRow | Adw.EntryRow, list: unknown[], index: number): void {
    attachReorder(row, this._drag, list, index, (from, to) => this._moveIn(list, from, to))
  }

  /** Build the inline editable field rows for one action. */
  private _buildFields(
    action: ActionData,
    list: ActionData[],
    index: number,
    afterEdit: () => void,
  ): Adw.PreferencesRow[] {
    // Every field writes its patch and then re-summarises the row; the
    // per-type builders below only decide WHICH fields exist.
    const patch = (fields: Record<string, unknown>) => {
      this._patch(list, index, action.id, fields)
      afterEdit()
    }
    const ownSpeaker = () => this._ctx.session.ownSpeaker(this._textLanguage.languages)
    switch (action.type) {
      case 'show-text':
        return [
          this._textRow(
            _('Text'),
            () => (list[index] as typeof action).text,
            (v) => patch({ text: v }),
          ),
          this._textRow(
            _('Who speaks'),
            () => (list[index] as typeof action).speaker ?? ownSpeaker(),
            (v) => {
              const before = (list[index] as typeof action).speaker
              const people = this._refOptions.peopleNames?.() ?? []
              const next = speakerChosen(before, v, people, this._textLanguage.languages)
              patch({ speaker: speakerWritten(before, next, ownSpeaker()) })
            },
          ),
        ]
      case 'teleport':
        return this._buildTeleportRows(list, index, patch)
      case 'give-item':
      case 'take-item':
        return [
          itemPickerRow(
            { ...this._refOptions, place: `${action.id}/item` },
            action.itemId,
            _('Item'),
            (id, created) => {
              if (!created) return patch({ itemId: id })
              // The host re-sends the options with the new item; this commit shows it selected.
              this._patch(list, index, action.id, { itemId: id })
              this._commit()
            },
          ),
          spinRow(_('Quantity'), action.qty ?? 1, QUANTITY_RANGE, (v) => patch({ qty: v })),
        ]
      case 'equip':
        return [
          itemPickerRow(
            { ...this._refOptions, place: `${action.id}/item` },
            action.itemId,
            _('Item'),
            (id, created) => {
              if (!created) return patch({ itemId: id })
              this._patch(list, index, action.id, { itemId: id })
              this._commit()
            },
          ),
        ]
      case 'unequip':
        return [
          comboRow(
            _('Where'),
            ITEM_SLOTS.map((value) => ({ value, label: slotLabels()[value] })),
            action.slot,
            (v) => patch({ slot: v }),
          ),
        ]
      case 'change-gold':
        return [spinRow(_('Change by'), action.amount, FLAG_NUMBER_RANGE, (n) => patch({ amount: n }))]
      case 'set-flag':
        return [this._flagRow(list, index, afterEdit), this._flagValueRow(action.flag, action.value, patch)]
      case 'change-counter':
        return [
          this._flagRow(list, index, afterEdit, 'number'),
          spinRow(_('Change by'), action.amount, FLAG_NUMBER_RANGE, (n) => patch({ amount: n })),
        ]
      case 'play-sfx':
        return [
          soundPickerRow(this._refOptions, 'sfx', action.sound, _('Sound'), (id) => patch({ sound: id }), {
            place: `${action.id}/sound`,
          }).row,
        ]
      case 'show-sign':
        return this._buildSignRows(action)
      case 'leave-trace':
        return this._buildTraceRows(action, (tiles) => patch({ tiles }))
      case 'change-music':
        return [...this._buildMusicRows(action), ...this._systemOffRows(action)]
      case 'change-mood':
        return [...this._buildMoodRows(action), ...this._systemOffRows(action)]
      case 'wait':
        return [
          spinRow(
            _('Seconds'),
            secondsOf(action.ms),
            WAIT_RANGE,
            (seconds) => patch({ ms: millisecondsOf(seconds) }),
            secondsDigits(action.ms),
          ),
        ]
      case 'heal':
        return this._buildHealRows(action.amount, patch)
      case 'open-bag':
        return [
          new Adw.ActionRow({
            title: _('Shows the things you can use'),
            subtitle: _('The player picks one and it happens.'),
          }),
        ]
      case 'save-game':
        return [
          new Adw.ActionRow({
            title: _('Saves when this list is over'),
            subtitle: _('It goes to the autosave, never over a save the player made.'),
          }),
        ]
      case 'ask':
        return this._buildAskRows(list, index, afterEdit)
      case 'if':
        return [] // built by `_addIfRows`, which owns the expander's body
      case 'repeat':
        return [
          spinRow(_('Number of times'), action.times, REPEAT_RANGE, (v) => {
            list[index] = setRepeatTimes(list[index] as RepeatAction, v)
            afterEdit()
          }),
          ...this._buildBodyRows(list, index, afterEdit),
        ]
      case 'stop':
        return [new Adw.ActionRow({ title: _('Nothing after this happens') })]
      case 'call-routine':
        return this._buildCallRows(list, index, action.routineId)
      case 'camera-look-at':
        return this._buildLookRows(list, index, afterEdit)
      case 'move-route':
        return this._buildMoveRows(list, index)
      case 'go-away':
        return this._buildAwayRows(action)
      case 'friend-join':
        return [...this._buildFriendRows(action), ...this._systemOffRows(action)]
      case 'friend-leave':
        return [...this._buildGoodbyeRows(action), ...this._systemOffRows(action)]
      case 'end-game':
        return this._buildEndRows(list, index, patch)
      default:
        return [
          new Adw.ActionRow({
            title: _('This app does not know this action'),
            subtitle: _('It stays in your game. When you play here, nothing happens.'),
            titleLines: 0,
          }),
        ]
    }
  }

  /**
   * "Teleport": where to, asked the way a door asks it, with the numbers
   * behind the tap in Full view. A host that has no map to tap on gets a
   * list of maps and the numbers.
   */
  private _buildTeleportRows(
    list: ActionData[],
    index: number,
    patch: (fields: Record<string, unknown>) => void,
  ): Adw.PreferencesRow[] {
    const held = () => list[index] as TeleportAction
    const action = held()
    let showTarget = () => {}
    const tileRow = (title: string, key: 'targetTileX' | 'targetTileY') =>
      spinRow(title, action[key], TILE_RANGE, (value) => {
        patch({ [key]: value })
        showTarget()
      })
    const tileRows = () => [
      tileRow(_('Tiles from the left'), 'targetTileX'),
      tileRow(_('Tiles from the top'), 'targetTileY'),
    ]
    const facing = comboRow(_('Arrive facing'), FACING_OPTIONS(), action.facing ?? '', (v) =>
      patch({ facing: v || undefined }),
    )
    if (!this._refOptions.askOnMap) {
      const map = comboRow(_('Goes to'), this._mapOptions(), action.targetMapId, (v) => patch({ targetMapId: v }))
      return [map, ...tileRows(), facing]
    }

    const goesTo = this._mapRow(_('Goes to'), action.id, () => ({
      kind: 'arrival',
      targetMapId: held().targetMapId || null,
    }))
    if (this._teleportState(action).kind === 'broken') {
      goesTo.add_suffix(new Gtk.Image({ iconName: 'dialog-warning-symbolic', cssClasses: ['warning'] }))
    }
    showTarget = () => goesTo.set_subtitle(arrivalSummary(this._teleportState(held())).summary)
    showTarget()
    return [goesTo, ...(this._ctx.fullView() && action.targetMapId ? tileRows() : []), facing]
  }

  /** A row whose answer is tapped on a map: one way in and out, whatever is asked. */
  private _mapRow(title: string, actionId: string, question: () => ActionMapQuestion | null): Adw.ActionRow {
    const row = mapRow(title, () => {
      const asked = question()
      if (!asked) return
      this._refOptions.askOnMap?.({
        place: { path: this._path, action: actionId },
        question: asked,
        leave: () => this._ctx.closePages(),
      })
    })
    this._mapRows.set(actionId, row)
    return row
  }

  private _teleportState(action: TeleportAction): DoorTargetState {
    return doorTargetState(action, new Map(this._refOptions.maps?.map(({ value, label }) => [value, label])))
  }

  /** "The game ends": the last words, what comes then, and the way to the credits. */
  private _buildEndRows(
    list: ActionData[],
    index: number,
    patch: (fields: Record<string, unknown>) => void,
  ): Adw.PreferencesRow[] {
    const rows: Adw.PreferencesRow[] = [
      this._textRow(
        _('Text at the end'),
        () => (list[index] as Extract<ActionData, { type: 'end-game' }>).text,
        (v) => patch({ text: v === '' ? undefined : v }),
      ),
      new Adw.ActionRow({
        title: _('Then come the credits, if there are any'),
        subtitle: _('Without a text it says “The End”. Saved games stay as they are.'),
        titleLines: 0,
      }),
    ]
    if (this._ctx.mayLeave) {
      const credits = new Adw.ActionRow({ title: _('Edit credits'), activatable: true })
      credits.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', cssClasses: ['dim-label'] }))
      signalsOf(credits).connect(credits, 'activated', () => this._ctx.openCredits())
      rows.push(credits)
    }
    return rows
  }

  /** The routine picker, and what a run would do with the routine picked when it may not stand here. */
  private _buildCallRows(list: ActionData[], index: number, routineId: string): Adw.PreferencesRow[] {
    const { id } = list[index]
    const picker = routinePickerRow(
      this._refOptions,
      routineId,
      this._ctx.hostRoutine(),
      (picked) => this._replaceLater(id, (action) => ({ ...action, routineId: picked }) as ActionData),
      `${id}/routine`,
      (made) => this._visitRoutine(id, made),
    )
    return [
      picker,
      ...(this._runsItself(routineId)
        ? [this._warningRow(_('This scene would start itself. The game skips it.'))]
        : []),
      ...this._buildVisitRows(id, routineId),
    ]
  }

  /** The way to what the routine does, and back; not to the one this list belongs to. */
  private _buildVisitRows(actionId: string, routineId: string): Adw.PreferencesRow[] {
    const routine = this._refOptions.routines?.find((r) => r.value === routineId)
    if (!routine || routineId === this._ctx.hostRoutine()) return []
    const visit = new Adw.ActionRow({
      title: _('Change what it does'),
      subtitle: routine.empty ? _('Nothing happens in it yet') : '',
      activatable: true,
      titleLines: 0,
    })
    visit.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', cssClasses: ['dim-label'] }))
    signalsOf(visit).connect(visit, 'activated', () =>
      this.activate_action('win.visit-routine', GLib.Variant.new_string(routineId)),
    )
    this._visitRows.set(actionId, visit)
    return [visit]
  }

  /** A routine made here is empty: its page opens at once, over this list. */
  private _visitRoutine(actionId: string, id: string): void {
    // After the pick is stored and the card drawn again.
    GLib.idle_add(GLib.PRIORITY_LOW, () => {
      if (!this.get_mapped()) return GLib.SOURCE_REMOVE
      // The page gives the focus back to where it is now.
      this._visitRows.get(actionId)?.grab_focus()
      this.activate_action('win.visit-routine', GLib.Variant.new_string(id))
      return GLib.SOURCE_REMOVE
    })
  }

  /**
   * "Look at something": what, and for a thing or a place which one, how fast
   * the camera travels and how long the list waits there.
   */
  private _buildLookRows(list: ActionData[], index: number, afterEdit: () => void): Adw.PreferencesRow[] {
    const action = list[index] as LookAction
    const targets: { value: CameraLookTarget; label: string }[] = [
      { value: 'placement', label: _('A thing') },
      { value: 'tile', label: _('A place on the map') },
      { value: 'player', label: _('Back to the player') },
    ]
    // A short title: the choices need the width on a phone.
    const what = comboRow(_('Target'), targets, action.target, (value) =>
      this._replaceLater(action.id, (held) => setLookTarget(held as LookAction, value as CameraLookTarget)),
    )
    const rows: Adw.PreferencesRow[] = [what]
    if (action.target === 'placement') rows.push(...this._buildLookThingRows(action))
    if (action.target === 'tile') rows.push(...this._buildLookTileRows(list, index, afterEdit))

    const speed = speedChoices(action.easeMs)
    const speedLabels = {
      jump: _('Jump'),
      quick: _('Quick'),
      gentle: _('Gentle'),
      other: (action.easeMs ?? CAMERA_EASE_DEFAULT_MS) === CAMERA_EASE_DEFAULT_MS ? _('Normal') : _('Its own speed'),
    }
    rows.push(
      this._timingRow(_('How fast it moves'), speed, speedLabels, (easeMs) =>
        this._patch(list, index, action.id, { easeMs }),
      ),
    )
    const stay = stayChoices(action.holdMs)
    const stayLabels = {
      none: _('Not at all'),
      moment: _('A moment'),
      while: _('A while'),
      long: _('A long time'),
      other: _('Its own time'),
    }
    rows.push(
      this._timingRow(_('How long it waits there'), stay, stayLabels, (holdMs) =>
        this._patch(list, index, action.id, { holdMs }),
      ),
    )
    rows.push(
      new Adw.ActionRow({
        title: _('The camera comes back by itself when the scene ends.'),
        titleLines: 0,
        cssClasses: ['dim-label'],
      }),
    )
    return rows
  }

  private _buildLookThingRows(action: LookAction): Adw.PreferencesRow[] {
    const current = action.targetPlacementId ?? ''
    const picker = thingPickerRow(
      this._refOptions,
      _('Thing'),
      current,
      (picked) => this._replaceLater(action.id, (held) => ({ ...held, targetPlacementId: picked }) as ActionData),
      `${action.id}/thing`,
    ).row
    const { placements = [], currentMap } = this._refOptions
    if (current && !findThing(placements, current)) {
      return [picker, this._warningRow(_('The game skips this step. Pick another thing.'))]
    }
    if (isOnAnotherMap(placements, current, currentMap?.id)) {
      return [picker, this._warningRow(_('This thing is on another map. The game skips this step here.'))]
    }
    return [picker]
  }

  /**
   * A place, tapped on the map; its two numbers, bounded by the map where it is
   * known, in Full view and where there is no map to tap on.
   */
  private _buildLookTileRows(list: ActionData[], index: number, afterEdit: () => void): Adw.PreferencesRow[] {
    const action = list[index] as LookAction
    const map = this._refOptions.currentMap
    // A value the file holds outside the map is shown as it is, not clamped.
    const spin = (title: string, key: 'tileX' | 'tileY', first: number | undefined, end: number | undefined) => {
      const value = action[key] ?? 0
      const min = first === undefined ? TILE_RANGE.min : Math.min(first, value)
      const max = end === undefined ? TILE_RANGE.max : Math.max(end - 1, value)
      return spinRow(title, value, { ...TILE_RANGE, min, max }, (next) => {
        const held = list[index] as LookAction | undefined
        this._patch(list, index, action.id, { tileX: held?.tileX ?? 0, tileY: held?.tileY ?? 0, [key]: next })
        afterEdit()
      })
    }
    const { tileX = 0, tileY = 0 } = action
    const rows: Adw.PreferencesRow[] = []
    const canAsk = this._refOptions.askOnMap !== undefined
    if (canAsk) {
      const where = this._mapRow(_('Where on the map'), action.id, () => ({ kind: 'look' }))
      where.set_subtitle(tilePlace(tileX, tileY, map))
      rows.push(where)
    }
    if (!canAsk || this._ctx.fullView()) {
      rows.push(
        spin(map?.origin ? _('Tile X') : _('Tiles from the left'), 'tileX', map && mapLeft(map), map && mapRight(map)),
        spin(map?.origin ? _('Tile Y') : _('Tiles from the top'), 'tileY', map && mapTop(map), map && mapBottom(map)),
      )
    }
    if (map && !isInBounds(map, tileX, tileY)) {
      rows.push(this._warningRow(_('This place is outside the map. The game skips this step here.')))
    }
    return rows
  }

  /**
   * "Make someone walk": who, the way (a page of its own) and the two
   * switches. A switch writes its field only when the author flips it.
   */
  private _buildMoveRows(list: ActionData[], index: number): Adw.PreferencesRow[] {
    const action = list[index] as MoveAction
    const targets: { value: MoveRouteTarget; label: string }[] = [
      { value: 'this', label: _('This thing') },
      { value: 'player', label: _('The player') },
      { value: 'placement', label: _('Another thing') },
    ]
    const who = comboRow(_('Who walks'), targets, action.target, (value) =>
      this._replaceLater(action.id, (held) => setMoveTarget(held as MoveAction, value as MoveRouteTarget)),
    )
    if (action.target === 'this') {
      if (this._ctx.hostRoutine() !== null) who.set_subtitle(_('The thing that starts this scene'))
      else if (this._ctx.session.ofItem) who.set_subtitle(_('The thing whose list opened the bag'))
    }
    const rows: Adw.PreferencesRow[] = [who, ...this._whomItMeans(action)]
    if (action.target === 'placement') {
      const current = action.targetPlacementId ?? ''
      rows.push(
        thingPickerRow(
          this._refOptions,
          _('Thing'),
          current,
          (picked) => this._replaceLater(action.id, (held) => ({ ...held, targetPlacementId: picked }) as ActionData),
          `${action.id}/thing`,
        ).row,
      )
    }

    const problems = this._moveProblems(action)
    const warnings: Record<MoveProblem, string> = {
      removed: _('Pick another thing, or the game skips this walk.'),
      'other-map': _('Pick a thing on this map, or the game skips this walk here.'),
      'thing-cannot-walk': _('Give this thing “Movement” or pick another one: it cannot walk.'),
      'self-cannot-walk': _('Give this thing “Movement” or choose another walker: it cannot walk.'),
      'no-steps': _('Open “The way” and add a step, or nobody moves.'),
    }
    const warningRows = (wanted: (problem: MoveProblem) => boolean) =>
      problems.filter(wanted).map((problem) => this._warningRow(warnings[problem]))
    rows.push(...warningRows((problem) => problem !== 'no-steps'))

    const canDraw = this._refOptions.askOnMap !== undefined
    if (canDraw) {
      const way = this._mapRow(_('The way'), action.id, () => this._wayQuestion(action.id))
      way.set_subtitle(describeWay(action.steps))
      rows.push(way)
    }
    const steps = canDraw
      ? { title: _('Step by step'), subtitle: _('Also to turn and to wait') }
      : { title: _('The way'), subtitle: describeWay(action.steps) }
    rows.push(
      this._openRow(bodyKey(action.id, STEPS_BODY), steps.title, steps.subtitle, () =>
        this._openBody(list[index].id, STEPS_BODY),
      ),
      ...warningRows((problem) => problem === 'no-steps'),
    )
    // A switch changes no other row, so nothing is drawn again.
    const store = (patch: Partial<MoveAction>) => {
      this._patch(list, index, action.id, patch)
      this._ctx.walks.touch(action.id)
      this._emitChange()
    }
    rows.push(
      switchRow(_('Wait until the walk is over'), action.wait ?? true, (wait) => store({ wait })),
      switchRow(_('Walk through walls'), action.throughWalls ?? false, (throughWalls) => store({ throughWalls })),
    )
    return rows
  }

  private _wayQuestion(actionId: string): ActionMapQuestion | null {
    const lineage = walkLineage(this._ctx.session.root, actionId)
    const walk = lineage?.walks.at(-1)
    if (!lineage || !walk) return null
    const named =
      walk.target === 'this' ? this._ctx.session.thingName : this._placementLabel(walk.targetPlacementId ?? '')
    // Translators: goes into "Click where %s walks next."
    return { kind: 'way', ...lineage, who: (walk.target === 'player' ? _('the player') : named) || null }
  }

  private _moveProblems(action: MoveAction): MoveProblem[] {
    return moveProblems(action, this._placeFacts())
  }

  private _placeFacts(): MovePlaceFacts {
    const { placements, currentMap } = this._refOptions
    return { placements, currentMapId: currentMap?.id, ownerWalks: this._ctx.ownerWalks() }
  }

  /** "Comes along": who, and why they would not. */
  private _buildFriendRows(action: FriendJoinAction): Adw.PreferencesRow[] {
    const targets: { value: FriendTarget; label: string }[] = [
      { value: 'this', label: this._ctx.session.thingName || _('This thing') },
      { value: 'placement', label: _('Another thing') },
    ]
    const who = comboRow(_('Who comes along'), targets, action.target, (value) =>
      this._replaceLater(action.id, (held) => setFriendTarget(held as FriendJoinAction, value as FriendTarget)),
    )
    if (action.target === 'this') this._sayWhoIsMeant(who)
    const rows: Adw.PreferencesRow[] = [who]
    if (action.target === 'placement') {
      rows.push(
        thingPickerRow(
          this._refOptions,
          _('Thing'),
          action.targetPlacementId ?? '',
          (picked) => this._replaceLater(action.id, (held) => ({ ...held, targetPlacementId: picked }) as ActionData),
          `${action.id}/thing`,
        ).row,
      )
    }
    const problem = walkerProblem(action, this._placeFacts())
    const warnings: Record<WalkerProblem, string> = {
      removed: _('Pick another thing, or the game skips this step.'),
      'other-map': _('Pick a thing on this map, or the game skips this step here.'),
      'thing-cannot-walk': _('Give this thing “Movement” or pick another one: it cannot walk.'),
      'self-cannot-walk': _('Give this thing “Movement” or pick another one: it cannot walk.'),
    }
    if (problem) rows.push(this._warningRow(warnings[problem]))
    if (this._refOptions.hasFights) {
      const helps = switchRow(_('Helps in a fight'), action.helps === true, (on) =>
        this._replaceLater(action.id, (held) => setHelps(held as FriendJoinAction, on)),
      )
      helps.set_subtitle(_('Goes for enemies near the hero. Nothing can hurt a friend.'))
      rows.push(helps)
    }
    return rows
  }

  /** "Somebody goes away": who, and for how long. */
  private _buildAwayRows(action: GoAwayAction): Adw.PreferencesRow[] {
    const targets: { value: GoAwayTarget; label: string }[] = [
      { value: 'this', label: this._ctx.session.thingName || _('This thing') },
      { value: 'placement', label: _('Another thing') },
    ]
    const who = comboRow(_('Who goes away'), targets, action.target, (value) =>
      this._replaceLater(action.id, (held) => setAwayTarget(held as GoAwayAction, value as GoAwayTarget)),
    )
    if (action.target === 'this') this._sayWhoIsMeant(who)
    const rows: Adw.PreferencesRow[] = [who]
    if (action.target === 'placement') {
      const pick = (targetPlacementId: string) =>
        this._replaceLater(action.id, (held) => ({ ...held, targetPlacementId }) as ActionData)
      const picked = action.targetPlacementId ?? ''
      rows.push(thingPickerRow(this._refOptions, _('Thing'), picked, pick, `${action.id}/thing`).row)
    }
    const problem = thingProblem(action, this._placeFacts())
    if (problem === 'removed') rows.push(this._warningRow(_('Pick another thing, or the game skips this step.')))
    if (problem === 'other-map')
      rows.push(this._warningRow(_('Pick a thing on this map, or the game skips this step here.')))
    rows.push(
      new Adw.ActionRow({
        title: _('Gone until somebody starts a new game'),
        subtitle: _('What follows in this list still happens'),
        titleLines: 0,
        subtitleLines: 0,
      }),
    )
    return rows
  }

  /** "Show something over a head": over whose, what, and the picture where it is one of the game. */
  private _buildSignRows(action: ShowSignAction): Adw.PreferencesRow[] {
    const targets: { value: SignTarget; label: string }[] = [
      { value: 'this', label: this._ctx.session.thingName || _('This thing') },
      { value: 'player', label: _('The player') },
      { value: 'placement', label: _('Another thing') },
    ]
    const change = (how: (held: ShowSignAction) => ActionData) =>
      this._replaceLater(action.id, (held) => how(held as ShowSignAction))
    // Translators: over whose head a small picture is shown.
    const who = comboRow(_('Over whom'), targets, action.target, (value) =>
      change((held) => setSignTarget(held, value as SignTarget)),
    )
    if (action.target === 'this') this._sayWhoIsMeant(who)
    const rows: Adw.PreferencesRow[] = [who, ...this._whomItMeans(action)]
    if (action.target === 'placement') {
      const pick = (targetPlacementId: string) => change((held) => ({ ...held, targetPlacementId }))
      const picked = action.targetPlacementId ?? ''
      rows.push(thingPickerRow(this._refOptions, _('Thing'), picked, pick, `${action.id}/thing`).row)
    }
    const problem = thingProblem(action, this._placeFacts())
    if (problem === 'removed') rows.push(this._warningRow(_('Pick another thing, or the game skips this step.')))
    if (problem === 'other-map')
      rows.push(this._warningRow(_('Pick a thing on this map, or the game skips this step here.')))

    const words = signWords()
    const signs: RowOption[] = HEAD_SIGNS.map((value) => ({ value, label: words[value] }))
    // One of a newer version stays until somebody picks another one.
    if (!isHeadSign(action.sign)) signs.push({ value: action.sign, label: _('From a newer version') })
    const what = comboRow(_('What one sees'), signs, action.sign, (value) =>
      change((held) => setSign(held, value as HeadSign)),
    )
    if (isHeadSign(action.sign) && action.sign !== 'own') {
      const paintable = pixelTexture(SIGN_PICTURES[action.sign], SIGN_PIXEL)
      what.add_prefix(new Gtk.Image({ paintable, pixelSize: SIGN_PX, valign: Gtk.Align.CENTER }))
    }
    rows.push(what)
    if (action.sign === 'own') {
      rows.push(this._pictureOf(action, (pick) => change((held) => setSignPicture(held, pick))))
    }
    rows.push(new Adw.ActionRow({ title: _('It goes by itself after a moment'), titleLines: 0 }))
    return rows
  }

  /** "Leave a trace": what lies on the floor afterwards, and on how many tiles. */
  private _buildTraceRows(action: LeaveTraceAction, setTiles: (tiles: number) => void): Adw.PreferencesRow[] {
    const picture = this._pictureOf(action, ({ spriteSetId, spriteId }) =>
      this._replaceLater(action.id, (held) => ({ ...held, spriteSetId, spriteId }) as ActionData),
    )
    const tiles = spinRow(_('For how many tiles'), action.tiles, TRACE_RANGE, setTiles)
    // Translators: below the step "Leave a trace".
    const goes = _('It lies there until the game ends. A game that is loaded begins with a clean floor.')
    // Translators: below it. "It" is the picture somebody leaves on the floor, as a footprint.
    const points = _('It points the way they walk. So the picture for it has to point up.')
    const about = new Adw.ActionRow({ title: goes, titleLines: 0, subtitle: points, subtitleLines: 0 })
    return [picture, tiles, ...this._whomItMeans(action), about]
  }

  /** The row with the picture of the game a step shows. */
  private _pictureOf(
    { type, spriteSetId, spriteId }: ShowSignAction | LeaveTraceAction,
    onPick: (pick: Picture) => void,
  ): Adw.PreferencesRow {
    const { row, show } = pictureRow({
      refOptions: () => this._refOptions,
      setKey: 'spriteSetId',
      isCarried: true,
      fullView: this._ctx.fullView(),
      onPick,
    })
    show({ type, spriteSetId, spriteId })
    return row
  }

  /** A list that belongs to no thing of its own: which thing "this" is. */
  private _sayWhoIsMeant(row: Adw.ComboRow): void {
    if (this._ctx.hostRoutine() !== null) row.set_subtitle(_('The thing that starts this scene'))
    else if (this._ctx.session.ofItem) row.set_subtitle(_('The thing whose list opened the bag'))
  }

  private _buildGoodbyeRows(action: FriendLeaveAction): Adw.PreferencesRow[] {
    const targets: { value: GoodbyeTarget | 'all'; label: string }[] = [
      { value: 'all', label: _('All friends') },
      { value: 'this', label: this._ctx.session.thingName || _('This thing') },
      { value: 'person', label: _('Somebody else') },
    ]
    const who = comboRow(_('Who goes home'), targets, action.target ?? 'all', (value) =>
      this._replaceLater(action.id, (held) =>
        setGoodbyeTarget(held as FriendLeaveAction, value as GoodbyeTarget | 'all'),
      ),
    )
    if (action.target === 'this') this._sayWhoIsMeant(who)
    const rows: Adw.PreferencesRow[] = [who]
    if (action.target === 'person') {
      const pick = (entityId: string) => this._replaceLater(action.id, (held) => ({ ...held, entityId }) as ActionData)
      rows.push(
        personPickerRow(this._refOptions, 'comes-along', action.entityId ?? '', pick, `${action.id}/person`).row,
      )
    }
    rows.push(
      new Adw.ActionRow({
        title: _('Whoever goes home stops here'),
        subtitle: _('After the next door they are at home again'),
        subtitleLines: 0,
      }),
    )
    return rows
  }

  /** What the action needs was switched off after it came: why nothing happens, and the way back. */
  private _systemOffRows(action: ActionData): Adw.PreferencesRow[] {
    const system = systemNeededBy(action.type)
    return system && isSystemOff(system, this._refOptions) ? [systemOffRow(system)] : []
  }

  /** "Change the music": a piece, none, or what the map has. */
  private _buildMusicRows(action: ChangeMusicAction): Adw.PreferencesRow[] {
    const choices: { value: MusicChange; label: string }[] = [
      { value: 'sound', label: _('Other music') },
      { value: 'silence', label: _('No music') },
      { value: AS_THE_MAP, label: _('The music of the map') },
    ]
    const what = comboRow(_('What plays'), choices, action.to, (to) =>
      this._replaceLater(action.id, (held) => setMusicChange(held as ChangeMusicAction, to as MusicChange)),
    )
    if (action.to === AS_THE_MAP) return [what]
    const stays = this._staysRow(_('An area with its own music keeps it'))
    if (action.to === 'silence') return [what, stays]
    const pick = (soundId: string) => this._replaceLater(action.id, (held) => ({ ...held, soundId }) as ActionData)
    // Not "(None)": that would be the silence of the choice above.
    const words = { place: `${action.id}/music`, none: _('Not picked yet') }
    return [what, soundPickerRow(this._refOptions, 'music', action.soundId ?? '', _('Music'), pick, words).row, stays]
  }

  /** "Change the mood": one of them, or the one the map has. */
  private _buildMoodRows(action: ChangeMoodAction): Adw.PreferencesRow[] {
    const choices: RowOption[] = [
      ...MAP_MOODS.map((value) => ({ value, label: moodWord(value) })),
      { value: AS_THE_MAP, label: _('The mood of the map') },
    ]
    // A mood of a newer version stays until somebody picks another one.
    const isKnown = choices.some(({ value }) => value === action.mood)
    if (!isKnown) choices.push({ value: action.mood, label: _('From a newer version') })
    const mood = comboRow(_('Mood'), choices, action.mood, (value) =>
      this._replaceLater(action.id, (held) => ({ ...held, mood: value }) as ActionData),
    )
    return action.mood === AS_THE_MAP ? [mood] : [mood, this._staysRow(_('An area with its own mood keeps it'))]
  }

  private _staysRow(subtitle: string): Adw.ActionRow {
    return new Adw.ActionRow({
      title: _('Stays on this map until a step changes it again'),
      subtitle,
      titleLines: 0,
      subtitleLines: 0,
    })
  }

  /** A combo over named timings; picking one stores its milliseconds, which are never shown. */
  private _timingRow<K extends string>(
    title: string,
    timing: { choices: TimingChoice<K>[]; selected: number },
    labels: Record<K | 'other', string>,
    store: (ms: number | undefined) => void,
  ): Adw.ComboRow {
    const options = timing.choices.map((choice) => ({ value: choice.key, label: labels[choice.key] }))
    return comboRow(title, options, timing.choices[timing.selected].key, (key) => {
      store(timing.choices.find((choice) => choice.key === key)?.value)
      this._emitChange()
    })
  }

  /** In a game for several: whom this step is for, see `whom-it-means.model.ts`. */
  private _whomItMeans(action: ActionData): Adw.PreferencesRow[] {
    const { players } = this._refOptions
    const line = whomStepMeans(action, { players, startsByItself: this._ctx.startsByItself() })
    if (!line) return []
    return [new Adw.ActionRow({ title: meantWords(line), titleLines: 0, cssClasses: ['dim-label', 'caption'] })]
  }

  private _warningRow(text: string): Adw.ActionRow {
    const row = new Adw.ActionRow({ title: text, titleLines: 0, useMarkup: false })
    row.add_prefix(new Gtk.Image({ iconName: 'dialog-warning-symbolic', cssClasses: ['warning'] }))
    return row
  }

  /**
   * Change action `id` and draw its card again, keeping the focus. Later,
   * not inside the signal of a row this redraw destroys; looked up by id,
   * because a picker may answer after the list changed under it.
   */
  private _replaceLater(id: string, change: (action: ActionData) => ActionData): void {
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      const list = this._ctx.session.resolve(this._path)?.list
      const index = list?.findIndex((a) => a.id === id) ?? -1
      if (list && index >= 0) {
        const restoreFocus = this._rememberFocus()
        list[index] = change(list[index])
        this._ctx.walks.touch(id)
        this._commit()
        restoreFocus()
      }
      return GLib.SOURCE_REMOVE
    })
  }

  /** Whether a run would pass over this action, as far as the editor can tell. */
  private _isSkipped(action: ActionData): boolean {
    if (!isKnownAction(action)) return true
    if (action.type === 'teleport' && this._refOptions.maps) return this._teleportState(action).kind !== 'set'
    if (action.type === 'call-routine') return this._runsItself(action.routineId)
    if (action.type === 'move-route') return this._moveProblems(action).length > 0
    if (isSystemOff(systemNeededBy(action.type), this._refOptions)) return true
    if (action.type === 'change-music' || action.type === 'change-mood') {
      return changesNothing(action, this._refOptions.sounds)
    }
    if (action.type === 'go-away') return thingProblem(action, this._placeFacts()) !== null
    if (action.type === 'leave-trace') return !action.spriteSetId
    if (action.type === 'show-sign') return showsNoSign(action) || thingProblem(action, this._placeFacts()) !== null
    if (action.type === 'friend-join') return walkerProblem(action, this._placeFacts()) !== null
    if (action.type !== 'camera-look-at' || action.target !== 'placement' || !action.targetPlacementId) return false
    const { placements, currentMap } = this._refOptions
    if (!placements) return false
    const found = findThing(placements, action.targetPlacementId, currentMap?.id)
    return !found || (currentMap !== undefined && found.mapId !== currentMap.id)
  }

  private _takenIds(): Set<string> {
    return collectActionIds(this._ctx.session.root)
  }

  private readonly _routineEnds = (routineId: string): boolean =>
    (this._refOptions.routines?.find((r) => r.value === routineId)?.ends ?? false) && !this._runsItself(routineId)

  private _runsItself(routineId: string): boolean {
    const choice = this._refOptions.routines?.find((r) => r.value === routineId)
    return choice !== undefined && runsItself(choice, this._ctx.hostRoutine())
  }

  /**
   * The body of an `if`: the condition rows of the state editor, then one
   * row per branch. Editing the condition rewrites `condition` alone.
   */
  private _addIfRows(row: Adw.ExpanderRow, list: ActionData[], index: number, afterEdit: () => void): void {
    const block = () => list[index] as IfAction
    const { id } = block()
    const items = () => this._refOptions.items ?? []
    const handOver = switchRow(_('Hand it over'), isHandedOver(block(), items()) === true, (on) => {
      if (isHandedOver(block(), items()) === on) return
      // Only a thing remembers what it got, see `newAction`.
      const once = !this._ctx.session.ofItem && this._ctx.hostRoutine() === null && !this._isInRepeat()
      list[index] = withHandOver(block(), items(), on, makeActionId('take-item', this._takenIds()), once)
      afterEdit()
      this.fieldChanged()
    })
    handOver.set_subtitle(_('It is no longer in the bag then.'))
    // Translators: whether somebody wants an item again and again, like a shopkeeper, or only once.
    const everyTime = switchRow(_('Wants it every time'), isWantedEveryTime(block(), items()) === true, (every) => {
      if (isWantedEveryTime(block(), items()) !== !every) return
      list[index] = withEveryTime(block(), items(), every)
      afterEdit()
      this.fieldChanged()
    })
    const showHandOver = () => {
      const now = isHandedOver(block(), items())
      handOver.set_visible(now !== null)
      handOver.set_active(now === true)
      const every = isWantedEveryTime(block(), items())
      // An item's use belongs to no thing that could remember it.
      everyTime.set_visible(every !== null && !this._ctx.session.ofItem)
      everyTime.set_active(every === true)
      everyTime.set_subtitle(
        every
          ? // Translators: "Otherwise" is the second list of an "Only if" step.
            _('The next time, “Otherwise” happens again.')
          : // Translators: "Then" is the first list of an "Only if" step.
            _('Once is enough. After that, “Then” happens without it.'),
      )
    }
    showHandOver()
    this._bodySays.set(`${list[index].id}/hand-over`, showHandOver)
    const bodies = [handOver, everyTime, ...this._buildBodyRows(list, index, afterEdit)]
    let shown = false
    const rows = new ConditionRows(
      { add: (child) => row.add_row(child), remove: (child) => row.remove(child) },
      (condition, created) => {
        if (list[index]?.id !== id) return
        list[index] = askingFor(block(), condition, items())
        this.fieldChanged()
        // A new flag or item: the host re-sends the options, and this shows it selected.
        if (created) this._commit()
        else afterEdit()
      },
      // The branches stay below the condition rows, which are replaced as a whole.
      () => {
        for (const body of bodies) {
          if (shown) row.remove(body)
          row.add_row(body)
        }
        shown = true
      },
      id,
    )
    rows.setCondition(block().condition, this._refOptions)
  }

  /**
   * One row per body of an `if` or `repeat`, with how many actions it
   * holds: tapping it opens the body as a page. An `if` without
   * "otherwise" gets "Otherwise…" instead, which adds the branch and opens
   * it — most conditions need no second branch, so none is there until
   * asked for.
   *
   * What the branches of an `if` say first stands right in the card, above
   * those rows: both sentences and the question between them are read at one
   * glance, and no sentence is hidden behind a page.
   */
  private _buildBodyRows(list: ActionData[], index: number, afterEdit: () => void): Adw.PreferencesRow[] {
    const action = list[index] as IfAction | RepeatAction
    const titles = new Map([
      ['then', _('Then')],
      ['otherwise', _('Otherwise')],
      ['actions', _('Each time')],
    ])
    // Both sentences side by side, and only then the ways to more.
    const said: Adw.PreferencesRow[] = []
    const notes: Adw.PreferencesRow[] = []
    const rows: Adw.PreferencesRow[] = blockBodyRows(action).map(({ body }) => {
      const key = bodyKey(action.id, body)
      const held = () => ((list[index] as unknown as Record<string, unknown>)[body] ?? []) as ActionData[]
      const adds = body === 'otherwise' ? this._lockWordsRow(held) : null
      const edited = () => {
        adds?.refresh()
        afterEdit()
      }
      const texts = action.type === 'if' ? this._branchTextRows(held, body, edited) : []
      const says = () => this._bodySaysOf(held(), texts.length === 0)
      const row = this._openRow(key, titles.get(body) ?? body, says(), () => this._openBody(list[index].id, body))
      this._bodySays.set(key, () => {
        row.set_subtitle(says())
        for (const text of texts) text.refresh()
        adds?.refresh()
      })
      said.push(...texts.map((text) => text.row))
      if (adds && texts.length > 0) notes.push(adds.row)
      return row
    })
    this._saidRows.set(action.id, said)
    if (action.type === 'if' && action.otherwise === undefined) {
      const add = new Adw.ButtonRow({ title: _('Otherwise…'), startIconName: 'list-add-symbolic' })
      signalsOf(add).connect(add, 'activated', () => {
        list[index] = withOtherwise(list[index] as IfAction)
        this._commit()
        this._openBody(list[index].id, 'otherwise')
      })
      rows.push(add)
    }
    return [...said, ...notes, ...rows]
  }

  /** Below the words of a new lock, which are not all that the game says. */
  private _lockWordsRow(held: () => ActionData[]): { row: Adw.PreferencesRow; refresh(): void } {
    // Translators: below the words “It is locked.” of a gate; the game adds which key opens it.
    const title = _('In the game it also says what is missing, like the key.')
    const row = new Adw.ActionRow({ title, titleLines: 0, cssClasses: ['dim-label'] })
    const isLock = ({ text }: ShowTextAction) =>
      (typeof text === 'string' ? [text] : Object.values(text)).some(isLockedText)
    const refresh = () => row.set_visible(leadingTexts(held()).some(isLock))
    refresh()
    return { row, refresh }
  }

  /**
   * What the row that opens a list says of it: its one text (unless that stands
   * beside the row) or question, else how many actions, and the question among them.
   */
  private _bodySaysOf(actions: readonly ActionData[], saysText: boolean): string {
    const [only] = actions
    if (actions.length === 1 && (only.type === 'ask' || (saysText && only.type === 'show-text'))) {
      return this._summary(only)
    }
    const ask = askIn(actions)
    const count = actionCountLabel(actions.length)
    return ask ? `${count} · ${this._summary(ask)}` : count
  }

  private _asksOn(ask: AskAction): string {
    return asksOn(ask, outlineWords(this._textLanguage.words)).join('\n')
  }

  /** The texts a branch begins with, each to be read and written where the question is. */
  private _branchTextRows(held: () => ActionData[], body: string, afterEdit: () => void): LocalizedEntryRow[] {
    // Translators: above the words of a branch: “If the key is in the bag. Then it says: …. Otherwise it says: …”.
    const title = body === 'then' ? _('Then it says') : _('Otherwise it says')
    return leadingTexts(held()).map(({ id }) => {
      const at = () => held().findIndex((action) => action.id === id)
      const text = localizedEntryRow({
        title,
        state: this._textLanguage,
        get: () => (held()[at()] as ShowTextAction | undefined)?.text,
        set: (next) => {
          const place = at()
          if (place < 0) return false
          this._patch(held(), place, id, { text: next })
          afterEdit()
          return true
        },
      })
      this._textRowsOfCard.push(text.dispose)
      return text
    })
  }

  /** A 48 px row that opens a list as a page: one tap, the arrow says it leads somewhere. */
  private _openRow(key: string, title: string, subtitle: string, open: () => void): Adw.ActionRow {
    const row = new Adw.ActionRow({ title, subtitle, activatable: true, useMarkup: false })
    this._bodyRows.set(key, row)
    row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', cssClasses: ['dim-label'] }))
    signalsOf(row).connect(row, 'activated', open)
    return row
  }

  /** "Heal": a number of hearts, or switch on "Fill all hearts". */
  private _buildHealRows(
    amount: number | 'full',
    patch: (fields: Record<string, unknown>) => void,
  ): Adw.PreferencesRow[] {
    let hearts = typeof amount === 'number' ? amount : 1
    const spin = spinRow(_('Hearts'), hearts, QUANTITY_RANGE, (v) => {
      hearts = v
      patch({ amount: v })
    })
    spin.set_sensitive(amount !== 'full')
    const all = switchRow(_('Fill all hearts'), amount === 'full', (on) => {
      spin.set_sensitive(!on)
      patch({ amount: on ? 'full' : hearts })
    })
    return [all, spin]
  }

  /** One authored text: the shared language-aware row (see `localizedEntryRow`). */
  private _textRow(
    title: string,
    get: () => LocalizedText | undefined,
    set: (next: LocalizedText) => void,
  ): Adw.EntryRow {
    const { row, dispose } = localizedEntryRow({ title, state: this._textLanguage, get, set })
    this._textRowsOfCard.push(dispose)
    return row
  }

  private _answerName(i: number): string {
    return _('Answer %d').replace('%d', String(i + 1))
  }

  /**
   * The Ask card body: prompt, 2–4 answers, "Add an answer", cancel choice.
   * Each answer is its text row — reordered and removed from its "⋯" — and
   * the row that opens its action list as a page, like any block's body.
   */
  private _buildAskRows(list: ActionData[], index: number, afterEdit: () => void): Adw.PreferencesRow[] {
    const ask = (): AskAction => list[index] as AskAction
    const { id } = ask()
    const set = (change: (held: AskAction) => AskAction) => {
      if (list[index]?.id === id) list[index] = change(ask())
    }
    const rows: Adw.PreferencesRow[] = []
    rows.push(
      this._textRow(
        _('Question'),
        () => ask().prompt,
        (v) => {
          set((held) => ({ ...held, prompt: v }))
          afterEdit()
        },
      ),
    )

    let refreshCancel: () => void = () => {}
    ask().options.forEach((option, i) => {
      const label = this._textRow(
        this._answerName(i),
        () => ask().options[i].label,
        (text) => {
          set((held) => setAnswerLabel(held, i, text))
          refreshCancel()
          afterEdit()
        },
      )
      label.add_prefix(new Gtk.Image({ iconName: 'mail-reply-sender-symbolic' }))
      label.add_suffix(this._buildRowMenu(ask().options, i, _('Remove answer'), canRemoveAnswer(ask())))
      this._attachReorder(label, ask().options, i)
      this._answerRows.set(option.id, label)
      rows.push(label)
      const key = bodyKey(ask().id, option.id)
      const says = () => this._bodySaysOf(ask().options.find(({ id }) => id === option.id)?.actions ?? [], true)
      const then = this._openRow(key, _('Then'), says(), () => this._openBody(ask().id, option.id))
      this._bodySays.set(key, () => then.set_subtitle(says()))
      rows.push(then)
    })

    const addAnswerRow = new Adw.ButtonRow({ title: _('Add an answer'), startIconName: 'list-add-symbolic' })
    addAnswerRow.set_sensitive(canAddAnswer(ask()))
    signalsOf(addAnswerRow).connect(addAnswerRow, 'activated', () => {
      const added = addAnswer(ask())
      set(() => added)
      this._commit()
      this._revealAnswer(added.options[added.options.length - 1].id)
    })
    rows.push(addAnswerRow)

    let refreshing = false
    const choices = () => [
      { value: '', label: _('(None)') },
      ...ask().options.map((o, i) => ({
        value: o.id,
        label: this._textLanguage.words(o.label) || this._answerName(i),
      })),
    ]
    const cancel = comboRow(_('When one goes back'), choices(), ask().cancelOptionId ?? '', (v) => {
      if (refreshing) return
      set((held) => setCancelOption(held, v || undefined))
      afterEdit()
    })
    cancel.set_subtitle(_('The answer picked when the player backs out.'))
    refreshCancel = () => {
      refreshing = true
      const all = choices()
      cancel.set_model(Gtk.StringList.new(all.map((c) => c.label)))
      cancel.set_selected(
        Math.max(
          0,
          all.findIndex((c) => c.value === (ask().cancelOptionId ?? '')),
        ),
      )
      refreshing = false
    }
    this._textRowsOfCard.push(this._textLanguage.track(refreshCancel))
    rows.push(cancel)
    return rows
  }

  /**
   * The flag picker (see {@link flagPickerRow}). A flag of another kind
   * swaps the value editor and the value with it.
   */
  private _flagRow(list: ActionData[], index: number, afterEdit: () => void, onlyKind?: FlagKind): Adw.ActionRow {
    const held = () => list[index] as Extract<ActionData, { type: 'set-flag' | 'change-counter' }>
    const { id: actionId } = held()
    // Store a pick; true when the value editor has to change with it.
    const store = (id: string): boolean => {
      const kind = this._flagKind(id)
      const action = held()
      if (!kind || action.type !== 'set-flag') {
        this._patch(list, index, actionId, { flag: id })
        return false
      }
      const before = valueEditorKind(this._flagKind(action.flag), action.value)
      this._patch(list, index, actionId, { flag: id, value: flagValueForKind(action.value, kind) })
      return kind !== before
    }
    const pick = (id: string, created: boolean) => {
      if (held()?.id !== actionId) return
      const rebuild = store(id)
      if (created) {
        // The host re-sends the options with the new flag; this rebuild shows it selected.
        this._commit()
      } else if (rebuild) {
        // Not inside the signal that this rebuild would destroy the row of.
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
          this._commit()
          return GLib.SOURCE_REMOVE
        })
      } else afterEdit()
    }
    return flagPickerRow(this._refOptions, held().flag, onlyKind, pick, `${actionId}/flag`)
  }

  /** The value of a `set-flag`, edited the way the flag's kind asks: a switch, a number or a word. */
  private _flagValueRow(
    flagId: string,
    value: boolean | number | string,
    patch: (fields: Record<string, unknown>) => void,
  ): Adw.PreferencesRow {
    switch (valueEditorKind(this._flagKind(flagId), value)) {
      case 'yes-no':
        return switchRow(_('True from now on'), value === true, (on) => patch({ value: on }))
      case 'number':
        return spinRow(_('It is now'), typeof value === 'number' ? value : 0, FLAG_NUMBER_RANGE, (n) =>
          patch({ value: n }),
        )
      case 'text':
        return entryRow(_('It is now'), String(value), (text) => patch({ value: text }))
    }
  }

  private _flagKind(id: string): FlagKind | undefined {
    return this._refOptions.flags?.find((f) => f.value === id)?.kind
  }

  private _routineLabel(id: string): string | null {
    return this._refOptions.routines?.find((r) => r.value === id)?.label ?? null
  }

  /** `null` for a thing the maps no longer have. */
  private _placementLabel(id: string): string | null {
    const thing = findThing(this._refOptions.placements ?? [], id, this._refOptions.currentMap?.id)
    return thing ? thing.label || _('Thing without a name') : null
  }

  /** An item's name; an id the project no longer has reads "Missing item", never the raw id. */
  private _itemLabel(id: string): string {
    return itemDisplayName(this._refOptions.items ?? [], id, _('Missing item'))
  }

  private _soundLabel(id: string): string {
    return soundDisplayName(this._refOptions.sounds ?? [], id, _('Missing sound'))
  }

  private _flagLabel(id: string): string {
    return flagDisplayName(this._refOptions.flags ?? [], id, _('Not there any more'))
  }

  private _mapOptions(): RowOption[] {
    return [{ value: '', label: _('Not chosen yet') }, ...(this._refOptions.maps ?? [])]
  }
}

GObject.type_ensure(EventActionListEditor.$gtype)
