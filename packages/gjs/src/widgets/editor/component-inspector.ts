import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import {
  N_,
  type ActionData,
  type ComponentData,
  type ComponentSpec,
  defaultComponentData,
  type EntityDefinition,
  type FieldDescriptor,
  type FieldOption,
  type FlagKind,
  type FlagScope,
  isLocalizedText,
  type LocalizedText,
  type Named,
  type SlotId,
  nameText,
  type SoundKind,
  speakerChosen,
  type SpriteSetData,
  type TextLanguages,
  type MapBounds,
} from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { discard, signalsOf } from '../../utils/discard.ts'
import {
  fieldLabel,
  offeredOptions,
  overlayEditedField,
  readJson,
  renderedFieldsOf,
  showsField,
  withChoiceSets,
  withPartner,
  rowKindFor,
  isTime,
  spinGeometryFor,
  spinValueFor,
  storedNumber,
  switchValueFor,
} from './component-inspector.model.ts'
import { quietTip } from '../../utils/quiet-tip.ts'
import { wholeTitle } from '../../utils/whole-title.ts'
import { animationPickerRow } from './animation-picker-row.ts'
import { localizedEntryRow } from './language-text-row.ts'
import type { ItemChoice } from './item-picker.model.ts'
import type { ShopChoice } from './shop-stock.model.ts'
import { itemPickerRow, selectItemPickerValue } from './item-picker-row.ts'
import { pictureFieldOf, withPicture } from './picture-picker.model.ts'
import type { Picture, PictureSetData } from './picture-picker.model.ts'
import { pictureRow } from './picture-row.ts'
import type { CellsAround } from '../picture/in-game-view.ts'
import { soundPickerRow } from './sound-picker-row.ts'
import type { RoutineChoice } from './routine-picker.model.ts'
import type { ThingChoice } from './thing-picker.model.ts'
import { presentReferencePicker } from './reference-picker.ts'
import type { AskingPlace } from './action-list-path.model.ts'
import { arrivalSummary } from './arrival-summary.ts'
import { type DoorTeleport, doorTargetState } from './door-target.model.ts'
import { mapRow } from './map-row.ts'
import type { WalkLineage } from './walk-preview.model.ts'
import { speakerWritten, TextLanguageState } from './text-language.model.ts'
import { ACTION_ICONS } from './event-action-model.ts'
import { addLine, moveLine, removeLine, replaceLine } from './text-list.model.ts'
import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { DrawingSizeRow, type PictureSizes } from '../cast/drawing-size-row.ts'
import type { FigurePointsHost } from '../cast/figure-points-dialog.ts'
import { calmNumberRow, followNumber } from '../common/number-row.ts'
import { ProjectField } from '../common/project-field.ts'
import { millisecondsOf, secondsDigits } from '../common/seconds.ts'
import { wholeChoices } from '../common/whole-choices.ts'
import { putKeyboard, rememberFocus } from './keep-focus.ts'
import type { QuestionChoice } from './question-picker.model.ts'

/** The first line a thing says, or the button for one, by which a link finds it. */
export const FIRST_LINE_NAME = 'first-line'

/** What an action wants to be shown on a map. */
export type ActionMapQuestion =
  /** Where a teleport goes; `targetMapId` is the map it goes to so far. */
  | { readonly kind: 'arrival'; readonly targetMapId: string | null }
  /** Where the camera looks. */
  | { readonly kind: 'look' }
  /** The way of a walk: the last of `walks`, after what its list did before. `who` is `null` where nobody can say. */
  | ({ readonly kind: 'way'; readonly who: string | null } & WalkLineage)

/** An action, or the thing it is about, that asks for a map and taps on it. */
export interface ActionMapAsk {
  readonly place: AskingPlace
  readonly question: ActionMapQuestion
  /** Close the pages that are open above the list: the map to tap on comes next. */
  leave(): void
}

/** What a new item is besides its name. */
export interface NewItemLook {
  readonly picture?: Picture
  /** It is held in the hand and makes every hit stronger. */
  readonly isWeapon?: boolean
  /** It is gear for this place on somebody. */
  readonly slot?: SlotId
}

/** An edit of a thing whose Undo is offered at once, and the way back in what that thing is by then. */
export interface EditToUndo {
  /** What to tell the person. */
  readonly words: string
  /** The id of the thing. */
  readonly of: string
  /** Whether there is still something to undo in `now`; `null` for a thing that is gone. */
  canUndo(now: EntityDefinition | null): boolean
  undo(now: EntityDefinition): EntityDefinition
}

/** For what an opener is asked. */
export interface LockAsk {
  /** It has no state for "open", so the lock needs a flag to remember that. */
  readonly remembers?: boolean
  /** It is a gate that is there already, not a door that is to be locked. */
  readonly isGate?: boolean
  /** One thing on a map has the states of its kind, so a switch cannot open it alone. */
  readonly keysOnly?: boolean
}

/** Project-scoped options injected by the host for the `*-ref` field pickers. */
/** The way to the drawing page for a picture that is there. */
export interface DrawingOn {
  /** Whether the pictures of the sheet can be drawn on. */
  fits(sheet: SpriteSetData): boolean
  /** `place` is what the person came from. Without one the picture changes everywhere, and nobody is asked. */
  open(parent: Gtk.Widget, picture: Picture, from: { readonly place?: DrawnPlace; onClosed(): void }): void
}

/** One thing that shows a picture, and can get a picture of its own instead. */
export interface DrawnPlace {
  /** It has the picture in the game already, not only in a form that is still open. */
  readonly isStored: boolean
  /** Whether it still shows the picture; asked again after each wait. */
  isThere?(): boolean
  /** What lies around it on the map, where it is a cell of one. */
  cells?(): Promise<CellsAround>
  onCopied(picture: Picture, sheet: GdkSpriteSetResource): void
}

export interface ComponentRefOptions {
  maps?: ReadonlyArray<{ value: string; label: string }>
  appearances?: ReadonlyArray<{ value: string; label: string }>
  spriteSets?: ReadonlyArray<{ value: string; label: string }>
  /** A map as a small picture, wherever one chooses a map. A function, like `createItem`. */
  mapPicture?: (mapId: string) => Gtk.Widget
  /** The pictures of one set, for the "Picture" row. A function, like `createItem`. */
  pictureSheet?: (spriteSetId: string) => Promise<GdkSpriteSetResource | null>
  /** The same set with the names a search finds its pictures by, where the set lacks them. */
  searchedPictures?: (sheet: GdkSpriteSetResource) => PictureSetData
  /** Let the person choose a picture file of their own and put it into the project; nothing happens when they change their mind. */
  importPicture?: (parent: Gtk.Widget, onImported: (pick: Picture, sheet: GdkSpriteSetResource) => void) => void
  /** Let the person draw a picture; like {@link importPicture}. */
  drawPicture?: (parent: Gtk.Widget, onDrawn: (pick: Picture, sheet: GdkSpriteSetResource) => void) => void
  /** Draw on a picture the project has. */
  drawOnPicture?: DrawingOn
  /** Draw on a figure the game has, all of its sides and steps. Without it the pencil at a figure is left out. */
  drawFigure?: {
    fits(sheet: SpriteSetData | null | undefined): boolean
    open(parent: Gtk.Widget, figure: { readonly id: string; readonly spriteSetId: string; readonly name: string }): void
  }
  /** How large those pictures stand in the game, for the row below it. */
  pictureSizes?: PictureSizes
  /** Where the hand and the head of a figure are, for the row below that. */
  figurePoints?: FigurePointsHost
  /** The project's languages; with 2+ every text row offers a language switch. */
  languages?: TextLanguages
  /** What the people of the project are called, in every language. A function, like `createItem`. */
  peopleNames?: () => readonly LocalizedText[]
  /** The project's flags by name; the flag pickers of actions list these. */
  flags?: ReadonlyArray<{ value: string; label: string; kind?: FlagKind; own?: boolean }>
  /** The project's items by name and picture; the item pickers list these. */
  items?: ReadonlyArray<ItemChoice>
  /** The project's tasks by what they say; a condition can ask about one. */
  tasks?: ReadonlyArray<{ value: string; label: string }>
  /** The questions of the game by their words; a condition can ask what was answered. */
  questions?: ReadonlyArray<QuestionChoice>
  /** The project's routines by name, with what the routine picker's rules read. */
  routines?: ReadonlyArray<RoutineChoice>
  /** Create a routine called `name` and return its id, or `null`. A function, like `createItem`. */
  createRoutine?: (name: string) => string | null
  /** The things placed on the maps, by name; an action that looks at one picks from these. */
  placements?: ReadonlyArray<ThingChoice>
  /**
   * Ask for a map and taps on it, for what `ask` names; the host stores the
   * answer and shows who asked again. A function, like `createItem`.
   * Without it places are set in numbers and a way with arrows.
   */
  askOnMap?: (ask: ActionMapAsk) => void
  /**
   * Ask what opens a door or a gate; `onChosen` gets the list of a gate that
   * wants it. A function, like `createItem`. Without it no door offers to be
   * locked, and no gate to be opened by something else.
   */
  askForLock?: (onChosen: (gate: readonly ActionData[]) => void, ask: LockAsk) => void
  /** Say what was done, with the way back. A function, like `createItem`. */
  onEditToUndo?: (edit: EditToUndo) => void
  /** What is sold in the game, for a shop that wants to sell the same. A function, like `createItem`. */
  shops?: () => readonly ShopChoice[]
  /** The map the edited lists are on, where the host knows it. */
  currentMap?: MapBounds & { readonly id: string }
  /** The game does not use friends, so nobody comes along; absent = it does, or the host cannot know. */
  friendsOff?: boolean
  /** How many can play the game; absent = one. */
  players?: number
  /** The game has no sound, so no music plays; absent as for {@link friendsOff}. */
  soundOff?: boolean
  /** The game shows no moods; absent as for {@link friendsOff}. */
  moodsOff?: boolean
  /** The game has fighting, so a friend can help in it. */
  hasFights?: boolean
  /**
   * Create an item called `name` and return its id, or `null` when it could
   * not be made. A function like `createFlag`, so it is invisible to the
   * options' JSON comparison.
   */
  createItem?: (name: string, look?: NewItemLook) => string | null
  /** The project's sound bank, named for the UI language; the sound pickers list these. */
  sounds?: ReadonlyArray<{ value: string; label: string; kind: SoundKind }>
  /** Play a sound of the bank once (a looping one until `stopSound`). Functions, like `createItem`. */
  previewSound?: (soundId: string) => void
  /** Stop whatever `previewSound` started. */
  stopSound?: () => void
  /**
   * Copy the audio file at `sourcePath` into the project, add it to the bank and
   * the credits; answers its id, or `null` after the host said why not.
   */
  importSound?: (kind: SoundKind, sourcePath: string) => Promise<string | null>
  /** Let the person record a sound over `anchor`; answers the id it has in the bank, or `null` when they left. */
  recordSound?: (kind: SoundKind, anchor: Gtk.Widget) => Promise<string | null>
  /**
   * Create a flag called `name` and return its id, or `null` when it could
   * not be made. A function, so the host's undo toast rides along; it is
   * invisible to the options' JSON comparison, which is fine — the host
   * passes the same one every time.
   */
  createFlag?: (name: string, kind?: FlagKind, scope?: FlagScope) => string | null
}

/**
 * Whether two option sets fill the same fields. The things on the maps and the
 * questions are left out: only action lists name them, and a rebuild for a thing placed by
 * a peer would take the focus from the person typing.
 */
export function sameFieldOptions(a: ComponentRefOptions, b: ComponentRefOptions): boolean {
  const fields = (options: ComponentRefOptions) =>
    JSON.stringify({ ...options, placements: undefined, questions: undefined })
  return fields(a) === fields(b)
}

/** The four directions a `facing` field can hold; labels are msgids. */
const FACING_OPTIONS: readonly FieldOption[] = [
  { value: 'up', label: N_('Up') },
  { value: 'down', label: N_('Down') },
  { value: 'left', label: N_('Left') },
  { value: 'right', label: N_('Right') },
]

/** One option with its msgid label translated. */
const translated = (option: FieldOption): FieldOption => ({ ...option, label: _(option.label) })

/** Icon in a reference row where the host has no picture of what it names. */
const REF_ICONS: Record<string, string> = {
  'map-ref': 'map-symbolic',
  'appearance-ref': 'image-x-generic-symbolic',
  'sprite-ref': 'image-x-generic-symbolic',
}

/** One generated row: its descriptor + read/write accessors over the live widget. */
interface FieldRow {
  field: FieldDescriptor
  get: () => unknown
  set: (value: unknown) => void
  /** The values a choice row lists. */
  choices?: readonly string[]
  /** Its title follows another field (`FieldDescriptor.labelIf`). */
  retitle?: () => void
}

/**
 * Typed view of the signals {@link ComponentInspector} registers, layered on the
 * parent's own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface ComponentInspectorSignals extends Adw.PreferencesGroup.SignalSignatures {
  'data-changed': (dataJson: string) => void
  'remove-requested': () => void
  'question-requested': () => void
  'other-words-requested': () => void
}

/**
 * Inspector for ONE component — an `Adw.PreferencesGroup` whose rows are
 * **generated from the component spec's {@link FieldDescriptor}s** (no
 * hand-built template). Each `input` maps to an Adwaita row; edits emit
 * `data-changed` with the whole {@link ComponentData} as a JSON string
 * (GObject param-friendly + wholesale-replace semantics). A header remove
 * button emits `remove-requested`.
 *
 * The host (`EntityComponentsEditor` / the objects + cast controllers)
 * supplies `setSpec` + `setData` + `setRefOptions` and applies the
 * resulting `data-changed`.
 */
export class ComponentInspector extends Adw.PreferencesGroup {
  private _spec: ComponentSpec | null = null
  private _refOptions: ComponentRefOptions = {}
  /** The language every text row of this inspector is writing in. */
  private readonly _textLanguage = new TextLanguageState()
  private _fullView = true
  /** Field keys a host edits through a surface of its own; no row is built for them. */
  private _hiddenFields: readonly string[] = []
  /** The component types the thing has and the project uses; some choices need one of them. */
  private _present: readonly string[] = []
  private _person: Named | null = null
  private _rows: FieldRow[] = []
  /** "Goes to", where it is asked on the map. */
  private _goalRow: Adw.ActionRow | null = null
  /** Redraws the "Picture" row, which shows several fields at once. */
  private _showPicture: (() => void) | null = null
  private _trackedRows: Gtk.Widget[] = []
  /**
   * The last payload the host set (or this widget emitted). Every edit
   * overlays the rendered rows onto it, so a field no row renders is
   * never dropped — see `overlayEditedField`.
   */
  private _data: ComponentData | null = null
  /** Suppresses `data-changed` while the host populates rows. */
  private _silent = false
  private _headerMenu: Gtk.MenuButton | null = null
  private _offersQuestion = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgComponentInspector',
        Properties: {
          'full-view': GObject.ParamSpec.boolean(
            'full-view',
            'Full view',
            'Render every field (true) or only the basic ones (false)',
            GObject.ParamFlags.READWRITE,
            true,
          ),
        },
        Signals: {
          // The whole component data, JSON-stringified, on any edit.
          'data-changed': { param_types: [GObject.TYPE_STRING] },
          // The header remove (✕) was clicked.
          'remove-requested': {},
          // "Ask a question" under the lines was pressed.
          'question-requested': {},
          // "Say something else when…" under the lines was pressed.
          'other-words-requested': {},
          // Whether this component can be removed (false for required ones).
        },
      },
      ComponentInspector,
    )
  }

  declare connect: GObject.SignalMethods<this, ComponentInspectorSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, ComponentInspectorSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, ComponentInspectorSignals>['emit']

  get fullView(): boolean {
    return this._fullView
  }

  /**
   * Which tier renders: Full view shows every field, Simple view only the
   * `basic` ones and never a raw `json` row. Render-only — `setData`'s
   * payload is kept whole either way.
   */
  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this.notify('full-view')
    if (this._spec) this._rebuild()
  }

  /**
   * Show / hide the header suffix menu (REDESIGN § 4.4: "Full view gets a
   * component header suffix menu (Remove, Reset)").
   *
   * It replaced a bare trash button, which offered the destructive half
   * of the pair only and offered it one slip of the finger away.
   */
  setRemovable(removable: boolean): void {
    if (removable && !this._headerMenu) {
      this._headerMenu = this._buildHeaderMenu()
      this.set_header_suffix(this._headerMenu)
    } else if (!removable && this._headerMenu) {
      this.set_header_suffix(null)
      this._headerMenu = null
    }
  }

  /**
   * The "⋯" menu. Its two items ride a `component` action group inserted
   * on this widget rather than window actions: several inspectors are on
   * screen at once, so "remove" has to mean *this* component — which a
   * group scoped to the widget resolves for free, and a window action
   * would need a target for.
   */
  private _buildHeaderMenu(): Gtk.MenuButton {
    const actions = new Gio.SimpleActionGroup()

    const reset = new Gio.SimpleAction({ name: 'reset' })
    signalsOf(this).connect(reset, 'activate', () => this._resetToDefaults())
    actions.add_action(reset)

    const remove = new Gio.SimpleAction({ name: 'remove' })
    signalsOf(this).connect(remove, 'activate', () => this.emit('remove-requested'))
    actions.add_action(remove)

    this.insert_action_group('component', actions)

    const menu = new Gio.Menu()
    menu.append(_('Reset to defaults'), 'component.reset')
    menu.append(_('Remove'), 'component.remove')

    return quietTip(
      new Gtk.MenuButton({
        iconName: 'view-more-symbolic',
        menuModel: menu,
        tooltipText: _('More'),
        cssClasses: ['flat'],
        valign: Gtk.Align.CENTER,
      }),
    )
  }

  /**
   * Put every field back to its spec default and tell the host, so a
   * component mangled past recognition can be recovered without removing
   * and re-adding it.
   */
  private _resetToDefaults(): void {
    if (!this._spec) return
    this._data = defaultComponentData(this._spec)
    this._applyData()
    this.emit('data-changed', JSON.stringify(this._data))
  }

  /** What it edits, or `null` before a spec is set. */
  get componentType(): string | null {
    return this._spec?.type ?? null
  }

  /** Project-scoped options for the `*-ref` pickers; rebuilds if a spec is set. */
  setRefOptions(options: ComponentRefOptions): void {
    // The host re-sends the same options after every edit; a rebuild then
    // would drop the focus of the row being typed in.
    if (sameFieldOptions(options, this._refOptions)) return
    this._refOptions = options
    this._textLanguage.setLanguages(options.languages)
    if (this._spec) this._rebuild()
  }

  /** Whether the thing is a weapon, so "New…" in its item row makes one. Before {@link setSpec}. */
  setIsWeapon(isWeapon: boolean): void {
    this._isWeapon = isWeapon
  }

  private _isWeapon = false

  /** The sheet of whoever has the component, asked each time: clothes are drawn for one figure. Before {@link setSpec}. */
  setFigure(figure: () => string | undefined): void {
    this._figure = figure
  }

  private _figure: () => string | undefined = () => undefined

  /** Set the component spec (title + which rows to render). */
  setSpec(spec: ComponentSpec): void {
    this._spec = spec
    this.set_title(_(spec.editor.label))
    this._rebuild()
  }

  /** Populate the rows from component data without echoing `data-changed`. */
  setData(data: ComponentData): void {
    this._data = { ...data }
    // A value the rows were not built for, like a choice whose system is off by now.
    const isNews = ({ field, choices }: FieldRow) => {
      const value = data[field.key]
      return choices !== undefined && typeof value === 'string' && value !== '' && !choices.includes(value)
    }
    if (this._rows.some(isNews)) this._rebuild()
    else this._applyData()
  }

  /** Whose name stands in an empty {@link FieldDescriptor.ownName} field; `null` for a thing. Before {@link setData}. */
  setPerson(person: Named | null): void {
    this._person = person
  }

  /** Which components the thing has that the project uses; see `FieldOption.needs`. */
  setPresentTypes(types: readonly string[]): void {
    if (JSON.stringify(types) === JSON.stringify(this._present)) return
    this._present = [...types]
    if (this._spec) this._rebuild()
  }

  /** Whether a question can follow the lines; its answers belong to the thing's action list. */
  setOffersQuestion(offers: boolean): void {
    if (offers === this._offersQuestion) return
    this._offersQuestion = offers
    if (this._spec) this._rebuild()
  }

  private _applyData(): void {
    const data = this._data
    if (!data) return
    this._silent = true
    try {
      for (const row of this._rows) {
        row.set(data[row.field.key])
        row.retitle?.()
      }
      this._showPicture?.()
    } finally {
      this._silent = false
    }
  }

  private _rebuild(): void {
    const restoreFocus = rememberFocus(this, () => this._trackedRows)
    this._redraw()
    restoreFocus()
  }

  /** See {@link PlaceKeeper}. */
  holdPlace(widget: Gtk.Widget): () => void {
    return rememberFocus(this, () => this._trackedRows, undefined, widget)
  }

  private _redraw(): void {
    this._clearRows()
    this._rows = []
    this._showPicture = null
    this._goalRow = null
    if (!this._spec) return
    const pictureKey = pictureFieldOf(this._spec)
    for (const field of this._renderedFields(this._spec)) {
      if (field.key === pictureKey) this._buildPictureRow(pictureKey)
      else if (this._isShownOnMap(field.key)) this._buildGoalRow(field)
      // The picture row writes the number together with the set.
      else if (!pictureKey || field.key !== 'spriteId') this._rows.push(this._buildRow(field))
    }
    // A heading with nothing under it reads as a page that did not load.
    const { note } = this._spec.editor
    if (this._trackedRows.length === 0 && note) this._appendRow(new Adw.ActionRow({ title: _(note), titleLines: 0 }))
    // A rebuild after `setData` (new ref options, a filter change) must
    // show the data, not the descriptors' defaults.
    this._applyData()
  }

  /** The descriptors this tier renders (see the engine's disclosure rules). */
  private _renderedFields(spec: ComponentSpec): readonly FieldDescriptor[] {
    const hidden = this._isShownOnMap('targetMapId') && !this._fullView ? ['targetTileX', 'targetTileY'] : []
    return renderedFieldsOf(spec, this._fullView, [...this._hiddenFields, ...hidden])
  }

  /** Field keys the host edits elsewhere; see `EntityComponentsEditor.setHiddenFields`. */
  setHiddenFields(keys: readonly string[]): void {
    this._hiddenFields = [...keys]
    this._rebuild()
  }

  private _clearRows(): void {
    this._textLanguage.reset()
    for (const r of this._trackedRows) discard(this, r)
    this._trackedRows = []
  }

  /** Where a thing leads is tapped on the map; Full view keeps the numbers. */
  private _isShownOnMap(key: string): boolean {
    return this._spec?.type === 'teleport' && key === 'targetMapId' && this._refOptions.askOnMap !== undefined
  }

  /** "Goes to" of the thing itself. The host stores the answer, so this row never reports one. */
  private _buildGoalRow(field: FieldDescriptor): void {
    const mapNow = () => (typeof this._data?.targetMapId === 'string' && this._data.targetMapId) || null
    const row = mapRow(_(field.label), () =>
      this._refOptions.askOnMap?.({
        place: null,
        question: { kind: 'arrival', targetMapId: mapNow() },
        leave: () => {},
      }),
    )
    const warning = new Gtk.Image({ iconName: 'dialog-warning-symbolic', cssClasses: ['warning'], visible: false })
    row.add_suffix(warning)
    const show = () => {
      const maps = new Map(this._refOptions.maps?.map(({ value, label }) => [value, label]))
      const { summary, broken } = arrivalSummary(doorTargetState(this._data as DoorTeleport | null, maps))
      row.set_subtitle(summary)
      warning.set_visible(broken)
    }
    this._goalRow = row
    this._appendRow(row)
    this._rows.push({ field, get: () => mapNow() ?? undefined, set: show })
  }

  /** Put the keyboard back on "Goes to", after its question was answered on a map. */
  focusGoal(): void {
    this._goalRow?.grab_focus()
  }

  private _buildPictureRow(setKey: string): void {
    const picture = pictureRow({
      refOptions: () => this._refOptions,
      setKey,
      // Only somebody has pictures by what they do.
      isFor: () => (typeof this._data?.animationId === 'string' ? 'somebody' : 'thing'),
      fullView: this._fullView,
      onPick: (pick, sheet) => {
        if (!this._spec || !this._data) return
        const next = withPicture(this._data, setKey, pick, sheet.data)
        if (!next) return
        this._data = next
        this._applyData()
        this.emit('data-changed', JSON.stringify(next))
      },
    })
    this._appendRow(picture.row)
    const size = new DrawingSizeRow({ visible: false })
    this._appendRow(size)
    this._showPicture = () => {
      if (!this._data) return
      picture.show(this._data)
      const id = this._data[setKey]
      void size.showSheet(this._refOptions.pictureSizes, typeof id === 'string' ? id : '')
    }
  }

  /**
   * Build the one row a field asks for. WHICH row is not decided here —
   * `rowKindFor` owns that, and is unit-tested without a display; this
   * method only knows how to assemble each kind.
   */
  private _buildRow(field: FieldDescriptor): FieldRow {
    const row = this._buildPlainRow(field)
    if (field.input === 'select') row.choices = this._optionsFor(field).map((option) => option.value)
    const widget = this._trackedRows.at(-1)
    if (field.labelIf && widget instanceof Adw.PreferencesRow) {
      row.retitle = () => {
        widget.set_title(_(fieldLabel(field, this._data)))
        widget.set_visible(showsField(field, this._data, this._fullView))
      }
    }
    return row
  }

  private _buildPlainRow(field: FieldDescriptor): FieldRow {
    const label = _(field.label)
    const options = this._optionsFor(field)
    const onEdit = () => {
      if (!this._silent) this._emitChange(field)
    }
    switch (rowKindFor(field, options.length)) {
      case 'spin':
        return this._buildSpinRow(field, label, onEdit)
      case 'switch':
        return this._buildSwitchRow(field, label, onEdit)
      case 'toggle-group':
        return this._buildToggleRow(field, label, options, onEdit)
      case 'combo':
        return this._buildComboRow(field, label, options, onEdit)
      case 'reference':
        return this._buildReferenceRow(field, label, options, onEdit)
      case 'animation':
        return this._buildAnimationRow(field, label, onEdit)
      case 'item':
        return this._buildItemRow(field, label, onEdit)
      case 'sound':
        return this._buildSoundRow(field, label, onEdit)
      case 'json':
        return this._buildJsonRow(field, label, onEdit)
      case 'text':
        return this._buildTextRow(field, label, onEdit)
      case 'text-list':
        return this._buildTextListRow(field, label, onEdit)
      default:
        return this._buildEntryRow(field, label, onEdit)
    }
  }

  private _buildSpinRow(field: FieldDescriptor, label: string, onEdit: () => void): FieldRow {
    const geometry = spinGeometryFor(field)
    const adjustment = new Gtk.Adjustment({
      lower: geometry.lower,
      upper: geometry.upper,
      stepIncrement: geometry.step,
      pageIncrement: geometry.step * 10,
      value: spinValueFor(field, undefined),
    })
    const row = calmNumberRow(new Adw.SpinRow({ title: label, adjustment, digits: geometry.digits }))
    if (isTime(field)) row.set_subtitle(_('Seconds'))
    signalsOf(row).connect(row, 'notify::value', onEdit)
    this._appendRow(row)
    return {
      field,
      get: () => storedNumber(field, row.get_value()),
      set: (v) =>
        followNumber(row, () => {
          const wasSilent = this._silent
          this._silent = true
          const shown = spinValueFor(field, v)
          if (isTime(field)) row.set_digits(secondsDigits(millisecondsOf(shown)))
          row.set_value(shown)
          this._silent = wasSilent
        }),
    }
  }

  private _buildSwitchRow(field: FieldDescriptor, label: string, onEdit: () => void): FieldRow {
    const row = new Adw.SwitchRow({ title: label, active: switchValueFor(field, undefined) })
    signalsOf(row).connect(row, 'notify::active', onEdit)
    this._appendRow(row)
    return { field, get: () => row.get_active(), set: (v) => row.set_active(switchValueFor(field, v)) }
  }

  /**
   * A short enum as inline segments: at four choices or fewer every label
   * is readable at a glance and one tap away, where a `ComboRow` hides
   * them all behind a popover.
   */
  private _buildToggleRow(
    field: FieldDescriptor,
    label: string,
    options: readonly FieldOption[],
    onEdit: () => void,
  ): FieldRow {
    const group = new Adw.ToggleGroup({ canShrink: true, valign: Gtk.Align.CENTER })
    // A picture choice is icon-only (the narrow inspector truncates words
    // to "…"); the tooltip and the caption under the group carry the name.
    for (const option of options) {
      group.add(new Adw.Toggle({ name: option.value, iconName: option.icon, tooltip: option.label }))
    }
    const fallback = typeof field.default === 'string' ? field.default : options[0]?.value
    if (fallback !== undefined) group.set_active_name(fallback)
    // Connected after the toggles are in: `add` moves `active` onto the
    // first one, which is setup rather than an edit.
    signalsOf(group).connect(group, 'notify::active-name', onEdit)

    // Stack title, pictures and the active choice's name at full width.
    const box = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 8,
      marginTop: 12,
      marginBottom: 12,
      marginStart: 12,
      marginEnd: 12,
    })
    const title = new Gtk.Label({ label, xalign: 0, wrap: true })
    group.set_halign(Gtk.Align.FILL)
    const caption = new Gtk.Label({ xalign: 0, wrap: true, cssClasses: ['dim-label', 'caption'] })
    const sync = () => caption.set_label(options.find((o) => o.value === group.get_active_name())?.label ?? '')
    signalsOf(group).connect(group, 'notify::active-name', sync)
    sync()
    box.append(title)
    box.append(group)
    box.append(caption)
    group.update_property([Gtk.AccessibleProperty.LABEL], [label])
    // The row does nothing itself: one stop for the choice, not two.
    this._appendRow(new Adw.PreferencesRow({ child: box, title: label, focusable: false }))
    return {
      field,
      get: () => group.get_active_name() ?? undefined,
      set: (v) => {
        const value = typeof v === 'string' && options.some((o) => o.value === v) ? v : fallback
        group.set_active_name(value ?? null)
      },
    }
  }

  private _buildComboRow(
    field: FieldDescriptor,
    label: string,
    options: readonly FieldOption[],
    onEdit: () => void,
  ): FieldRow {
    const values = options.map((o) => o.value)
    const model = Gtk.StringList.new(options.map((o) => o.label))
    // The choice stands under the title and wraps: beside it, a long one is cut.
    // `useSubtitle` before the model: the other way round the first choice is not shown.
    const row = wholeChoices(new Adw.ComboRow({ title: label, useSubtitle: true, model }))
    signalsOf(row).connect(row, 'notify::selected', onEdit)
    this._appendRow(row)
    return {
      field,
      get: () => {
        const i = row.get_selected()
        return i >= 0 && i < values.length ? values[i] : undefined
      },
      set: (v) => {
        const i = typeof v === 'string' ? values.indexOf(v) : -1
        if (i >= 0) row.set_selected(i)
      },
    }
  }

  /**
   * A pointer at another thing in the project: picture, the thing's name,
   * and a tap that opens the picker. The id itself is never shown unless
   * it resolves to nothing — then it IS the honest answer, because the
   * alternative is an empty row for data that is set but dangling.
   */
  private _buildReferenceRow(
    field: FieldDescriptor,
    label: string,
    options: readonly FieldOption[],
    onEdit: () => void,
  ): FieldRow {
    const icon = REF_ICONS[field.input] ?? 'image-x-generic-symbolic'
    let current = typeof field.default === 'string' ? field.default : ''

    const pictureOf = field.input === 'map-ref' ? this._refOptions.mapPicture : undefined
    const thumbnail = new Adw.Bin({ valign: Gtk.Align.CENTER })
    let drawn: string | null = null
    const row = new Adw.ActionRow({ title: label, activatable: true })
    row.add_prefix(thumbnail)
    row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))

    let picker: { mark(value: string): void } | null = null
    const render = () => {
      picker?.mark(current)
      const match = options.find((o) => o.value === current)
      row.set_subtitle(match?.label ?? current)
      thumbnail.visible = current !== ''
      if (drawn === current) return
      drawn = current
      thumbnail.child = (current && pictureOf?.(current)) || new Gtk.Image({ iconName: icon, pixelSize: 24 })
    }
    render()

    signalsOf(row).connect(row, 'activated', () => {
      picker = presentReferencePicker(this, { title: label, options, selected: current, icon, pictureOf }, (value) => {
        if (value === current) return
        current = value
        render()
        onEdit()
      })
    })
    this._appendRow(row)
    return {
      field,
      get: () => current || undefined,
      set: (v) => {
        current = typeof v === 'string' ? v : ''
        render()
      },
    }
  }

  /** An animation of the pictures this component shows. Drawn with the data, which names both. */
  private _buildAnimationRow(field: FieldDescriptor, label: string, onEdit: () => void): FieldRow {
    let current = ''
    const setKey = this._spec && pictureFieldOf(this._spec)
    const picker = animationPickerRow({
      title: label,
      pictureSheet: (id) => this._refOptions.pictureSheet?.(id) ?? Promise.resolve(null),
      onPick: (id) => {
        current = id
        onEdit()
        // The game draws an animation over the number, so the picture above is another one now.
        this._showPicture?.()
      },
    })
    this._appendRow(picker.row)
    return {
      field,
      get: () => current || undefined,
      set: (v) => {
        current = typeof v === 'string' ? v : ''
        const setId = setKey && this._data?.[setKey]
        picker.show(typeof setId === 'string' ? setId : '', current)
      },
    }
  }

  /**
   * An item of the project, picked by name. "New…" makes the host re-send the
   * ref options, which rebuilds the rows with the new item listed.
   */
  private _buildItemRow(field: FieldDescriptor, label: string, onEdit: () => void): FieldRow {
    let current = typeof field.default === 'string' ? field.default : ''
    const { slot } = field
    const options = { ...this._refOptions, isWeapon: this._isWeapon, slot, figure: this._figure }
    const row = itemPickerRow(options, current, label, (id) => {
      this._setLiveRow(field, id)
      onEdit()
    })
    this._appendRow(row)
    return {
      field,
      get: () => current || undefined,
      set: (v) => {
        current = typeof v === 'string' ? v : ''
        selectItemPickerValue(row, current)
      },
    }
  }

  /**
   * Put `value` into the row that shows `field` now. Making an item or adding a
   * sound can replace the rows before the pick arrives, so the row that asked
   * may be gone.
   */
  private _setLiveRow(field: FieldDescriptor, value: string): void {
    const wasSilent = this._silent
    this._silent = true
    this._rows.find((r) => r.field.key === field.key)?.set(value)
    this._silent = wasSilent
  }

  /** A sound of the bank, picked by name with a preview. */
  private _buildSoundRow(field: FieldDescriptor, label: string, onEdit: () => void): FieldRow {
    let current = typeof field.default === 'string' ? field.default : ''
    const picker = soundPickerRow(this._refOptions, 'sfx', current, label, (id) => {
      this._setLiveRow(field, id)
      onEdit()
    })
    this._appendRow(picker.row)
    return {
      field,
      get: () => current || undefined,
      set: (v) => {
        current = typeof v === 'string' ? v : ''
        picker.select(current)
      },
    }
  }

  /** Raw JSON for data the flat field DSL can't describe. Text that is no JSON yet is marked and not written. */
  private _buildJsonRow(field: FieldDescriptor, label: string, onEdit: () => void): FieldRow {
    const row = new Adw.EntryRow({ title: label })
    let last: unknown
    const check = () => {
      const { value, ok } = readJson(row.get_text(), last)
      if (ok) row.remove_css_class('error')
      else row.add_css_class('error')
      return { value, ok }
    }
    signalsOf(row).connect(row, 'changed', check)
    const input = new ProjectField(row, {
      write: () => {
        const { value, ok } = check()
        if (!ok) return false
        last = value
        onEdit()
        return true
      },
    })
    this._appendRow(row)
    return {
      field,
      get: () => last,
      set: (v) => {
        last = v
        input.show(v === undefined ? '' : JSON.stringify(v))
      },
    }
  }

  /**
   * One authored text. The row edits the project's default-language
   * wording; a per-language map keeps its other languages.
   */
  private _buildTextRow(field: FieldDescriptor, label: string, onEdit: () => void): FieldRow {
    let current: LocalizedText | undefined
    const ownName = () =>
      field.ownName && this._person ? nameText(this._person, this._textLanguage.languages) : undefined
    const { row } = localizedEntryRow({
      title: label,
      state: this._textLanguage,
      get: () => current ?? ownName(),
      set: (next) => {
        const before = current
        const chosen = field.ownName
          ? speakerChosen(before, next, this._refOptions.peopleNames?.() ?? [], this._textLanguage.languages)
          : next
        current = speakerWritten(before, chosen, ownName())
        if (JSON.stringify(before) !== JSON.stringify(current)) onEdit()
      },
    })
    this._appendRow(row)
    return {
      field,
      get: () => current,
      set: (v) => {
        current = isLocalizedText(v) ? v : undefined
        this._textLanguage.refreshAll()
      },
    }
  }

  /**
   * An ordered list of authored texts: one entry row per line, "Add a
   * line" at the end. A line is reordered by dragging its handle or from
   * its "⋯" menu (Move up / Move down), so the keyboard and a phone reach
   * it without a drag. Structural edits rebuild the rows; typing does not.
   */
  private _buildTextListRow(field: FieldDescriptor, label: string, onEdit: () => void): FieldRow {
    let lines: LocalizedText[] = []
    let dragFrom = -1
    let built: Adw.EntryRow[] = []
    let menus: Gtk.MenuButton[] = []
    let disposers: Array<() => void> = []
    const heading = new Gtk.Label({ label, xalign: 0, cssClasses: ['heading'], marginTop: 18, marginBottom: 6 })
    const list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, cssClasses: ['boxed-list'] })
    const addRow = new Adw.ButtonRow({ title: _('Add a line'), startIconName: 'list-add-symbolic' })
    const askRow = new Adw.ButtonRow({ title: _('Ask a question'), startIconName: 'dialog-question-symbolic' })
    signalsOf(list).connect(askRow, 'activated', () => this.emit('question-requested'))
    // Translators: a button below what a person says; it asks when, and for the other words.
    const otherRow = new Adw.ButtonRow({ title: _('Say something else when…'), startIconName: ACTION_ICONS.if })
    wholeTitle(otherRow)
    signalsOf(list).connect(otherRow, 'activated', () => this.emit('other-words-requested'))

    /** The lines are other ones; the keyboard is on the menu at `at` then, and not in the words of a line. */
    const change = (next: LocalizedText[], at: number) => {
      lines = next
      render()
      onEdit()
      putKeyboard(list, () => menus[Math.min(at, menus.length - 1)] ?? addRow)
    }

    const buildLine = (index: number): Adw.EntryRow => {
      const { row, dispose } = localizedEntryRow({
        title: _('Line %d').replace('%d', String(index + 1)),
        state: this._textLanguage,
        get: () => lines[index],
        set: (next) => {
          lines = replaceLine(lines, index, next)
          onEdit()
        },
      })
      disposers.push(dispose)

      const handle = new Gtk.Image({ iconName: 'list-drag-handle-symbolic', valign: Gtk.Align.CENTER })
      const source = new Gtk.DragSource({ actions: Gdk.DragAction.MOVE })
      signalsOf(row).connect(source, 'prepare', () => {
        dragFrom = index
        const value = new GObject.Value()
        value.init(GObject.TYPE_STRING)
        value.set_string(String(index))
        return Gdk.ContentProvider.new_for_value(value)
      })
      signalsOf(row).connect(source, 'drag-begin', () => source.set_icon(Gtk.WidgetPaintable.new(row), 0, 0))
      handle.add_controller(source)
      row.add_prefix(handle)

      const target = Gtk.DropTarget.new(GObject.TYPE_STRING, Gdk.DragAction.MOVE)
      signalsOf(row).connect(target, 'drop', () => {
        const from = dragFrom
        dragFrom = -1
        if (from < 0 || from === index) return false
        change(moveLine(lines, from, index), index)
        return true
      })
      row.add_controller(target)

      const actions = new Gio.SimpleActionGroup()
      const act = (name: string, enabled: boolean, run: () => void) => {
        const action = new Gio.SimpleAction({ name, enabled })
        signalsOf(row).connect(action, 'activate', run)
        actions.add_action(action)
      }
      act('up', index > 0, () => change(moveLine(lines, index, index - 1), index - 1))
      act('down', index < lines.length - 1, () => change(moveLine(lines, index, index + 1), index + 1))
      act('remove', true, () => change(removeLine(lines, index), index))
      row.insert_action_group('line', actions)
      const menu = new Gio.Menu()
      menu.append(_('Move up'), 'line.up')
      menu.append(_('Move down'), 'line.down')
      menu.append(_('Remove'), 'line.remove')
      const more = new Gtk.MenuButton({
        iconName: 'view-more-symbolic',
        menuModel: menu,
        tooltipText: _('Line options'),
        cssClasses: ['flat'],
        valign: Gtk.Align.CENTER,
      })
      menus[index] = more
      row.add_suffix(quietTip(more))
      return row
    }

    const render = () => {
      for (const dispose of disposers) dispose()
      disposers = []
      for (const row of built) discard(list, row)
      // The buttons below the lines stay the same ones.
      list.remove_all()
      menus = []
      built = lines.map((_line, i) => buildLine(i))
      addRow.name = built.length === 0 ? FIRST_LINE_NAME : ''
      if (built.length > 0) built[0].name = FIRST_LINE_NAME
      for (const row of built) list.append(row)
      list.append(addRow)
      if (this._offersQuestion) list.append(askRow)
      if (this._offersQuestion && lines.length > 0) list.append(otherRow)
    }

    signalsOf(list).connect(addRow, 'activated', () => {
      lines = addLine(lines)
      render()
      built.at(-1)?.grab_focus()
      onEdit()
    })
    this._appendRow(heading)
    this._appendRow(list)
    render()
    return {
      field,
      get: () => lines.slice(),
      set: (v) => {
        const next = Array.isArray(v) ? v.filter(isLocalizedText) : []
        if (JSON.stringify(next) === JSON.stringify(lines)) return
        // By its words, so a line keeps the cursor when one above it comes or goes.
        const isByPlace = next.length === lines.length
        const keyOf = (row: Gtk.Widget) => {
          const at = built.indexOf(row as Adw.EntryRow)
          if (at < 0) return undefined
          return isByPlace ? String(at) : JSON.stringify(lines[at])
        }
        const restoreFocus = rememberFocus(list, () => built, keyOf)
        lines = next
        render()
        restoreFocus()
      },
    }
  }

  private _buildEntryRow(field: FieldDescriptor, label: string, onEdit: () => void): FieldRow {
    const row = new Adw.EntryRow({ title: label })
    let current = ''
    const input = new ProjectField(row, {
      write: (words) => {
        current = words
        onEdit()
      },
    })
    this._appendRow(row)
    return {
      field,
      get: () => current || undefined,
      set: (v) => {
        current = typeof v === 'string' ? v : ''
        input.show(current)
      },
    }
  }

  private _appendRow(row: Gtk.Widget): void {
    const before = this._trackedRows.at(-1)
    // The group keeps its rows above everything else, so one that comes after a list has a list of its own.
    const isAfterList = before !== undefined && !(before instanceof Adw.PreferencesRow)
    const shown = isAfterList && row instanceof Adw.PreferencesRow ? listOf(row) : row
    this.add(shown)
    this._trackedRows.push(shown)
  }

  /**
   * Options for a select/ref field, with labels ready to DISPLAY — every
   * caller renders them, so translating once here beats each row builder
   * remembering to, and remembering which half to leave alone.
   *
   * Which half: a built-in label (the `facing` directions, a spec's
   * `field.options`) is a msgid and gets `_()`; a map / appearance /
   * sprite-set name is the user's own text and is passed through, because
   * `_()` on user data returns a hit from the catalogue for anything that
   * happens to collide with a msgid.
   *
   * `*-ref` lists get a leading "(None)" sentinel (value `''`) so an unset
   * reference shows honestly + maps back to empty — without it the row
   * would silently display the first option for a value it has not got.
   */
  private _optionsFor(field: FieldDescriptor): readonly FieldOption[] {
    const none: FieldOption = { value: '', label: field.required ? _('Not chosen yet') : _('(None)') }
    switch (field.input) {
      case 'facing':
        return FACING_OPTIONS.map(translated)
      case 'map-ref':
        return [none, ...(this._refOptions.maps ?? [])]
      case 'appearance-ref':
      case 'sprite-ref':
        return [none, ...(this._refOptions.appearances ?? this._refOptions.spriteSets ?? [])]
      default:
        return offeredOptions(field, this._data?.[field.key], this._present).map(translated)
    }
  }

  /**
   * Overlay the rendered rows onto the last payload + emit the result.
   * Starting from the payload rather than from the rows is what keeps a
   * field that is not on screen from being silently dropped.
   */
  private _emitChange(field: FieldDescriptor): void {
    const row = this._rows.find((r) => r.field === field)
    if (!this._spec || !row) return
    const edited = overlayEditedField(this._spec.type, this._data, { key: field.key, value: row.get() })
    const data = withPartner(field, this._data, withChoiceSets(field, this._data, edited))
    this._data = data
    if (data !== edited) this._applyData()
    for (const other of this._rows) other.retitle?.()
    this.emit('data-changed', JSON.stringify(data))
  }
}

GObject.type_ensure(ComponentInspector.$gtype)

function listOf(row: Gtk.Widget): Gtk.ListBox {
  const list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, marginTop: 12, cssClasses: ['boxed-list'] })
  list.append(row)
  return list
}
