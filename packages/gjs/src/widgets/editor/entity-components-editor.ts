import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import {
  type ActionData,
  BUILT_IN_COMPONENT_SPECS,
  type ComponentData,
  type ComponentSpec,
  type ComponentSpecRegistry,
  type Condition,
  chasesHero,
  defaultComponentData,
  type EntityDefinition,
  type EntityState,
  hiddenSettingsCount,
  isSimpleViewComponent,
  simpleViewRegistry,
  definitionCanWalk,
  withAbility,
  withMissing,
  withoutAbility,
  isPerson,
  missingNeeds,
  missingTrigger,
  needsWords,
  isDraftCondition,
  type Named,
  resolveText,
} from '@pixelrpg/engine'
import { gettext as _, ngettext } from 'gettext'
import { discard, signalsOf } from '../../utils/discard.ts'
import { UntilShown } from '../../utils/until-shown.ts'
import { openRowsAround } from '../../utils/reveal-words.ts'
import { usesFinger } from '../../utils/input-kind.ts'
import { scrollRectToStart } from '../../utils/scroll-into-view.ts'
import { whenShown } from '../../utils/when-shown.ts'
import { wholeTitle } from '../../utils/whole-title.ts'
import type { AskingPlace } from './action-list-path.model.ts'
import { presentAddComponentDialog } from './add-component-dialog.ts'
import { type BespokeEditorKey, bespokeEditorKeyFor } from './bespoke-editors.model.ts'
import { renderedFieldsOf, unusedKeysOf } from './component-inspector.model.ts'
import { ComponentInspector, type ComponentRefOptions, type LockAsk } from './component-inspector.ts'
import {
  type AddableComponentGroup,
  addableComponentGroups,
  type StepAbility,
  stepAbilities,
  displayOrder,
  type DormantComponentFacts,
  dormantComponentFacts,
  runsWhenDefeated,
} from './entity-components-editor.model.ts'
import { uiLocale } from '../../utils/ui-locale.ts'
import { confirmDestructive } from '../common/dialogs.ts'
import { finishTyping, takeTyping } from '../common/project-field.ts'
import { LootGroup } from './loot-group.ts'
import { lootOf, waitingForDefeat } from './loot.model.ts'
import { DoorLockGroup } from './door-lock-group.ts'
import {
  canBeLocked,
  isDoor,
  isLockedByHand,
  type LockableThing,
  lockedLike,
  lockedWith,
  lockOf,
  staysOpen,
} from './door-lock.model.ts'
import { gateOpenerOf, gateWith, isGateByHand } from './gate-lock.model.ts'
import { sayGone } from './keep-focus.ts'
import { PresenceGroup } from './presence-group.ts'
import { questionOf } from './condition-model.ts'
import { clip } from './action-crumbs.model.ts'
import { leadingTexts, type ShowTextAction } from './event-action-model.ts'
import { asPlainWords, type Words, withOtherWords } from './other-words.model.ts'
import { talkOf, withoutCase } from './talk.model.ts'
import { isTalkMissing, isWords, takenTalk, TalkOrder, withTalkBack, withWordsOf } from './talk-back.model.ts'
import { StateCard, type StateCardOptions } from './state-card.ts'
import { lookOf, withStateLook } from './state-look.model.ts'
import { TalkGroup } from './talk-group.ts'
import { EventActionListEditor } from './event-action-list-editor.ts'
import { ShopStockEditor } from './shop-stock-editor.ts'

/** The template of a thing that gives a weapon. */
const WEAPON_TEMPLATE = 'weapon'

/** A per-component editor widget in the stack — the generic inspector or a bespoke one. */
type ComponentEditor = ComponentInspector | EventActionListEditor | ShopStockEditor

/** Where a row's component stands in the definition; it moves when one above it comes or goes. */
interface RowPlace {
  index: number
}

interface DrawnRow {
  readonly widget: Gtk.Widget
  readonly place: RowPlace
  readonly editor?: ComponentEditor
}

/** The first rows of a group: its header holds only buttons, and nobody added the ability for those. */
function firstRows(widget: Gtk.Widget | null): Gtk.Widget | null {
  if (!widget || (widget instanceof Gtk.ListBox && widget.get_first_child())) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const found = firstRows(child)
    if (found) return found
  }
  return null
}

const isComponentEditor = (widget: Gtk.Widget): widget is ComponentEditor =>
  widget instanceof ComponentInspector || widget instanceof EventActionListEditor || widget instanceof ShopStockEditor

/** Whether two registries hold the same component specs. */
function sameSpecs(a: ComponentSpecRegistry, b: ComponentSpecRegistry): boolean {
  const types = Object.keys(a)
  return types.length === Object.keys(b).length && types.every((type) => a[type] === b[type])
}

/** The key of the button below the words of a thing that has no actions yet. */
const THEN_ROW = 'then-actions'

/** The key of the words that stand in the list of actions, see {@link TalkGroup}. */
const TALK_ROW = 'talk'

/** As much of the words as a message has room for on a phone. */
const TAKEN_OUT_LENGTH = 40

/** The message about a talk that was taken out, by its first words. */
function takenOutWords(texts: readonly ShowTextAction[]): string {
  const first = texts.map(({ text }) => resolveText(text, uiLocale(), 'en').trim()).find((text) => text !== '')
  return first ? _('Removed “%s”').replace('%s', () => clip(first, TAKEN_OUT_LENGTH)) : _('Removed the other words')
}

/** The key of the button that locks a door. */
const LOCK_ROW = 'lock'

/** The key of the row that says what an enemy leaves behind. */
const LOOT_ROW = 'loot'

/** The key of the row that says when the thing is there. */
const PRESENCE_ROW = 'presence'

/** What of a thing is set for itself on maps, by the ability, with the names of those maps. */
export type OwnOnMaps = ReadonlyMap<string, readonly string[]>

/** The key of the row that says that nothing sets this thing off, and mends it. */
const START_ROW = 'start'

/** What the button in that row goes by, for `revealNamed`. */
export const START_BUTTON_NAME = 'start-button'

/** What one sees above an ability that was just added, in px. */
const ADDED_MARGIN = 12

/**
 * The bespoke editors, one factory per key `bespoke-editors.model.ts`
 * declares. Typed against that list, so adding a key without a factory
 * (or the reverse) fails the type-check rather than the user.
 */
const BESPOKE_EDITORS: Record<
  Exclude<BespokeEditorKey, 'presence.when'>,
  () => EventActionListEditor | ShopStockEditor
> = {
  'actions.actions': () => new EventActionListEditor(),
  'shop.stock': () => new ShopStockEditor(),
}

/**
 * Typed view of the signals {@link EntityComponentsEditor} registers, layered on the
 * parent's own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface EntityComponentsEditorSignals extends Adw.Bin.SignalSignatures {
  'entity-changed': (entityJson: string) => void
  'show-more-requested': () => void
  'walk-preview-changed': (walksJson: string) => void
}

/**
 * The components editor for one {@link EntityDefinition}: a vertical
 * stack of {@link ComponentInspector}s (one per component, generated from
 * the registry) + an "Add an ability" row opening a chooser of the
 * not-yet-present types, grouped by the game system that owns them.
 * Any edit / add / remove emits `entity-changed` with the whole
 * definition as a JSON string. The host (objects / cast controller)
 * persists + broadcasts it.
 *
 * One widget, two view tiers. In **Full view** (`full-view: true`, the
 * default for a bare widget) every component renders with every field.
 * In **Simple view** the engine's disclosure rules filter what is on
 * screen — Simple-view components only, their basic fields only, the Add
 * chooser trimmed to match — and what the filter trimmed is counted into
 * one "Show N more settings" row at the foot, absent when N is 0.
 * Activating that row emits `show-more-requested`; the host flips the
 * app-wide tier, so there is no per-panel state to remember. Filtering
 * is render-only: the definition is edited by index into `_components`,
 * so a hidden component survives every edit of a visible one.
 */
export class EntityComponentsEditor extends Adw.Bin {
  private _box: Gtk.Box
  private _addGroup: Adw.PreferencesGroup
  private _addRow: Adw.ButtonRow
  private _moreGroup: Adw.PreferencesGroup
  private _moreRow: Adw.ButtonRow
  /**
   * The per-component children this widget put in the box, in box order.
   *
   * Tracked rather than rediscovered by `instanceof`: a component can
   * render as an editor OR as a dormant {@link Adw.PreferencesGroup},
   * and the group is indistinguishable by type from the two permanent
   * ones around it.
   */
  private _rendered: Gtk.Widget[] = []
  /** The same children by what decides their looks, see {@link _rowKey}. */
  private _drawn = new Map<string, DrawnRow>()
  /** The editor built for each component index, so a re-send of the same entity can refill them in place. */
  private _editors = new Map<number, ComponentEditor>()
  private _id = ''
  /** The thing as the host sent it. What no row here is about (its words in other languages, a field of a newer app) stays in it. */
  private _entity: EntityDefinition = { id: '', name: '', components: [] }
  private _states: EntityDefinition['states']
  private _statesAreFixed = false
  private _stateCards = new Map<string, StateCard>()
  /** The state the running game resolved; `undefined` outside a run, `null` = base composition. */
  private _activeState: string | null | undefined
  private _components: ComponentData[] = []
  private _refOptions: ComponentRefOptions = {}
  private _fullView = true
  private readonly _otherView = new UntilShown(this)
  /**
   * Component types a host edits through a friendlier surface of its own
   * (the Characters page's appearance + speed rows). They render no
   * group here, are not offered by the Add menu and are never counted as
   * hidden — they are on screen, just not in this widget.
   */
  private _excludedTypes: readonly string[] = []
  /**
   * Component types that render but cannot be removed here. The
   * placement inspector sets this to the types the BASE definition
   * carries: the per-placement override model replaces wholesale per
   * `type` and has no tombstone, so "removing" a base component would
   * silently let the library's value show through again. Only the types
   * the placement itself added are removable.
   *
   * Unlike `_excludedTypes` these still count as present — they are
   * editable, just not deletable.
   */
  private _nonRemovableTypes: readonly string[] = []
  /**
   * `type.key` of fields the host edits through a control of its own (the
   * Things detail's "What it does" choice). They get no row here; a
   * component left with no row at all renders no group.
   */
  private _hiddenFields: readonly string[] = []
  /**
   * Which component types this project may edit. The host injects the
   * project's EFFECTIVE registry (`effectiveComponentRegistry`), so a
   * component whose game system is switched off never appears in the Add
   * menu. The full built-in set is the fallback for hosts without a
   * project — the storybook, and any consumer outside this repo.
   */
  private _registry: ComponentSpecRegistry = BUILT_IN_COMPONENT_SPECS
  /** The hero, whom nobody sets off: a trigger would let them talk to themselves. */
  private _isHero = false
  private _ownOnMaps: OwnOnMaps = new Map()
  private readonly _talkOrder = new TalkOrder()
  /** The ability that was added last, and what came along with it. */
  private _cameAlong: { readonly type: string; readonly labels: readonly string[] } | null = null
  /** Suppresses `entity-changed` while the host populates. */
  private _silent = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgEntityComponentsEditor',
        Properties: {
          'full-view': GObject.ParamSpec.boolean(
            'full-view',
            'Full view',
            'Render every component and field (true) or only the Simple-view subset (false)',
            GObject.ParamFlags.READWRITE,
            true,
          ),
        },
        Signals: {
          // The whole EntityDefinition, JSON-stringified, on any change.
          'entity-changed': { param_types: [GObject.TYPE_STRING] },
          // The "Show N more settings" row was activated (Simple view only).
          'show-more-requested': {},
          // An action list's `walk-preview-changed`, passed on.
          'walk-preview-changed': { param_types: [GObject.TYPE_STRING] },
        },
      },
      EntityComponentsEditor,
    )
  }

  declare connect: GObject.SignalMethods<this, EntityComponentsEditorSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, EntityComponentsEditorSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, EntityComponentsEditorSignals>['emit']

  constructor() {
    super()
    this._box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 18 })
    // The count row lives in its own group so it reads as the foot of the
    // component list, not as a component.
    this._moreGroup = new Adw.PreferencesGroup({ visible: false })
    this._moreRow = new Adw.ButtonRow()
    this._moreRow.set_start_icon_name('view-more-symbolic')
    this._moreRow.connect('activated', () => this.emit('show-more-requested'))
    this._moreGroup.add(this._moreRow)
    this._box.append(this._moreGroup)
    this._addGroup = new Adw.PreferencesGroup()
    this._addRow = new Adw.ButtonRow({ title: _('Add an ability') })
    this._addRow.set_start_icon_name('list-add-symbolic')
    this._addRow.connect('activated', () => this._presentAddDialog())
    this._addGroup.add(this._addRow)
    this._box.append(this._addGroup)
    this.set_child(this._box)
  }

  get fullView(): boolean {
    return this._fullView
  }

  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this.notify('full-view')
    // Every page has one of these, and at most one of them is on screen.
    this._otherView.fillWith(() => this._rebuild())
  }

  /**
   * Set the component types this editor offers and renders — normally
   * `effectiveComponentRegistry(projectData)`. Components already on the
   * definition whose type is absent from it are left alone (dormant data
   * is preserved, never rewritten); they simply render no inspector.
   */
  setRegistry(registry: ComponentSpecRegistry): void {
    // The host re-sends it on every project change. A rebuild then would
    // throw away the card somebody is working in, and with it an edit still
    // on its way: "New flag…" changes the project before it is picked.
    const same = sameSpecs(registry, this._registry)
    this._registry = registry
    if (!same) this._rebuild()
  }

  /** Whether the thing shown next is the hero; told before {@link setEntity}. */
  setIsHero(isHero: boolean): void {
    if (isHero === this._isHero) return
    this._isHero = isHero
    this._rebuild()
  }

  /** What the thing in the Library has for itself on maps: whoever writes here has to know that it is not said there. */
  setOwnOnMaps(own: OwnOnMaps): void {
    this._ownOnMaps = own
    this._refreshActionLists()
  }

  private _ownOnMapsNote(type: string): string | null {
    const names = this._ownOnMaps.get(type)?.join(', ')
    if (!names) return null
    const note =
      type === 'dialogue'
        ? // Translators: on the page of a person in the Library; %s is the name of a map, or some with commas.
          _('On “%s” it says something else. The map at the top leads there.')
        : // Translators: on the page of a thing in the Library; %s is the name of a map, or some with commas.
          _('On “%s” this is different. The map at the top leads there.')
    // A description is markup, and a map is called what its author likes.
    return note.replace('%s', () => GLib.markup_escape_text(names, -1))
  }

  /** Component types a host edits elsewhere; see `_excludedTypes`. */
  setExcludedTypes(types: readonly string[]): void {
    this._excludedTypes = [...types]
    this._rebuild()
  }

  /** Fields a host edits elsewhere, as `type.key`; see `_hiddenFields`. */
  setHiddenFields(fields: readonly string[]): void {
    if (JSON.stringify(fields) === JSON.stringify(this._hiddenFields)) return
    this._hiddenFields = [...fields]
    this._rebuild()
  }

  private _hiddenKeysOf(type: string): string[] {
    const prefix = `${type}.`
    const elsewhere = this._hiddenFields.filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length))
    return [...elsewhere, ...unusedKeysOf(this._registry[type], this._presentTypes())]
  }

  /** Component types whose group hides its remove button; see `_nonRemovableTypes`. */
  setNonRemovableTypes(types: readonly string[]): void {
    // A host re-sends this with every refill; a rebuild would replace the
    // editors and close whatever is open over one (pages, a chooser).
    if (JSON.stringify(types) === JSON.stringify(this._nonRemovableTypes)) return
    this._nonRemovableTypes = [...types]
    this._rebuild()
  }

  /** Project-scoped picker options for the `*-ref` fields. */
  setRefOptions(options: ComponentRefOptions): void {
    this._refOptions = options
    for (const editor of this._editors.values()) editor.setRefOptions(options)
    this._refreshLockRow()
    this._talkGroup?.setRefOptions(options)
    this._refreshPresenceRow()
    this._refreshLoot()
    for (const child of this._rendered) if (child instanceof StateCard) child.setRefOptions(options)
  }

  /**
   * Populate from an entity definition (no `entity-changed` echo).
   *
   * A host re-sends the entity it shows after every edit is stored. When
   * it is the same entity with the same components and states, the
   * editors already on screen are refilled instead of rebuilt — so an
   * action list's open pages, which belong to its editor, stay open while
   * the person works in them.
   */
  setEntity(def: EntityDefinition): void {
    if (this._sameShape(def)) {
      this._entity = def
      this._components = def.components.map((c) => ({ ...c }))
      this._silent = true
      for (const [index, editor] of this._editors) {
        if (editor instanceof EventActionListEditor) editor.setOwnerName(def.name, true)
        else if (editor instanceof ComponentInspector) editor.setPerson(this._person())
        editor.setData(this._components[index])
      }
      this._silent = false
      this._refreshActionLists()
      this._refreshMoreRow()
      return
    }
    if (def.id !== this._id) {
      // Words typed for the thing shown until now are stored for that one.
      finishTyping(this)
      for (const widget of this._rendered) discard(this._box, widget)
      this._drawn.clear()
      this._rendered = []
      this._cameAlong = null
    }
    this._id = def.id
    this._entity = def
    this._states = def.states
    this._components = def.components.map((c) => ({ ...c }))
    this._rebuild()
  }

  /** Same entity, same component types in the same order, same states: what {@link setEntity} may refill. */
  private _sameShape(def: EntityDefinition): boolean {
    return (
      this._rendered.length > 0 &&
      def.id === this._id &&
      def.components.length === this._components.length &&
      def.components.every((c, i) => c.type === this._components[i].type) &&
      JSON.stringify(def.states) === JSON.stringify(this._states)
    )
  }

  /** The registry as this tier offers it: trimmed to Simple-view specs, or whole. */
  private _offeredRegistry(): ComponentSpecRegistry {
    const registry = this._fullView ? this._registry : simpleViewRegistry(this._registry)
    return Object.fromEntries(Object.entries(registry).filter(([type]) => !this._excludedTypes.includes(type)))
  }

  /**
   * Bring the stack up to the definition. What is still wanted as it was stays,
   * the same widget, so an ability somebody else adds or takes away disturbs
   * nobody who types in another one.
   */
  private _rebuild(): void {
    this._silent = true
    const before = this._drawn
    this._drawn = new Map()
    this._rendered = []
    this._editors.clear()
    this._stateCards.clear()
    const lootStandsAt = this._lootStandsAt()
    for (const i of displayOrder(this._components.map(({ type }) => type))) {
      const comp = this._components[i]
      const key = this._rowKey(comp)
      const held = before.get(key)
      const row = held ?? this._drawRow(comp, i)
      if (!row) continue
      if (comp.type === lootStandsAt) {
        this._keep(
          LOOT_ROW,
          before.get(LOOT_ROW) ?? { widget: new LootGroup(() => this._openLoot()), place: { index: -1 } },
        )
      }
      if (comp.type === 'actions') {
        this._keep(TALK_ROW, before.get(TALK_ROW) ?? { widget: this._buildTalkGroup(), place: { index: -1 } })
      }
      row.place.index = i
      if (row.editor) {
        this._editors.set(i, row.editor)
        if (row.editor instanceof ComponentInspector) row.editor.setPresentTypes(this._presentTypes())
        // Read again: the line before may have stored words that were being typed.
        if (held) row.editor.setData(this._components[i])
      }
      this._keep(key, row)
      if (comp.type === 'dialogue' && this._mayAddActions()) {
        this._keep(THEN_ROW, before.get(THEN_ROW) ?? { widget: this._buildThenRow(), place: { index: -1 } })
      }
      if (comp.type === 'actions') {
        this._keep(LOCK_ROW, before.get(LOCK_ROW) ?? { widget: this._buildLockRow(), place: { index: -1 } })
      }
    }
    this._keepStartRow(before)
    // A hidden way does nothing but lead somewhere until it is locked.
    if (this._mayAddActions() && isDoor(this._lockable())) {
      this._keep(LOCK_ROW, before.get(LOCK_ROW) ?? { widget: this._buildLockRow(), place: { index: -1 } })
    }
    if (this._hasPresence()) {
      this._keep(PRESENCE_ROW, before.get(PRESENCE_ROW) ?? { widget: this._buildPresenceRow(), place: { index: -1 } })
    }
    this._renderStateConditions(before)
    for (const [key, { widget }] of before) if (!this._drawn.has(key)) this._drop(widget)
    this._refreshMoreRow()
    this._refreshAddRow()
    this._refreshActionLists()
    this._silent = false
  }

  /** What would set this thing off, when nothing does. */
  private _missingTrigger(): ComponentData | null {
    if (this._isHero || !this._offeredRegistry().trigger) return null
    return missingTrigger({ components: this._components, states: this._states }, this._registry)
  }

  private _keepStartRow(before: ReadonlyMap<string, DrawnRow>): void {
    if (!this._missingTrigger()) return
    this._keep(START_ROW, before.get(START_ROW) ?? { widget: this._buildStartRow(), place: { index: -1 } })
  }

  private _buildStartRow(): Gtk.Widget {
    const row = new Adw.ActionRow({
      // Translators: a thing has words or actions, but nothing in the game ever starts them.
      title: _('Nothing happens here in the game yet'),
      subtitle: this._components.some(({ type }) => type === 'trigger')
        ? _('It waits to be defeated and is no enemy.')
        : _('It is still missing when it happens.'),
      titleLines: 0,
      subtitleLines: 0,
    })
    row.add_prefix(new Gtk.Image({ iconName: 'dialog-warning-symbolic', valign: Gtk.Align.CENTER }))
    const fix = new Gtk.Button({ name: START_BUTTON_NAME, label: _('Fix'), valign: Gtk.Align.CENTER })
    signalsOf(fix).connect(fix, 'clicked', () => {
      const trigger = this._missingTrigger()
      if (!trigger) return
      this._components = withMissing(this._components, [trigger])
      this._rebuild()
      this._emitChange()
      this._reveal(trigger.type)
    })
    row.add_suffix(fix)
    const group = new Adw.PreferencesGroup()
    group.add(row)
    return group
  }

  private _mayAddActions(): boolean {
    return 'actions' in this._offeredRegistry() && !this._components.some(({ type }) => type === 'actions')
  }

  /** Right below the words, where one looks for more: the same as "Actions" of "Add an ability". */
  private _buildThenRow(): Gtk.Widget {
    const group = new Adw.PreferencesGroup()
    // Translators: a button below what a thing says; it adds a list of actions that run after the words.
    const row = wholeTitle(new Adw.ButtonRow({ title: _('Let something happen after that') }))
    row.set_start_icon_name('list-add-symbolic')
    signalsOf(row).connect(row, 'activated', () => {
      const spec = this._registry.actions
      if (!spec || !this._mayAddActions()) return
      this._addComponent(spec)
      for (const editor of this._editors.values()) {
        if (editor instanceof EventActionListEditor) whenShown(editor, () => editor.focusAdd())
      }
    })
    group.add(row)
    return group
  }

  /** Below what a door does: what a gate does, for a door, and the way back from it. */
  private _buildLockRow(): Gtk.Widget {
    const ask = (use: (gate: readonly ActionData[]) => void) => {
      const id = this._id
      this._refOptions.askForLock?.((gate) => {
        // Something else may have been opened meanwhile.
        if (id === this._id) use(gate)
      }, this._lockAsk())
    }
    return new DoorLockGroup({
      // Somebody may have locked it while the question was open.
      lock: () => ask((gate) => this._mayLock() && this._lock(gate)),
      change: () => ask((gate) => void this._changeLock(gate)),
      unlock: () => this._unlock(),
    })
  }

  /** The hero is always there, and so is a spot where one arrives. */
  private _hasPresence(): boolean {
    if (this._isHero || !this._offeredRegistry().presence) return false
    return !this._components.some(({ type }) => type === 'spawn-point')
  }

  private _buildPresenceRow(): PresenceGroup {
    return new PresenceGroup((when) => {
      this._setPresence(when)
      this._emitChange()
    })
  }

  /** On a map, "always" has to say so where the library entry says something else. */
  private _setPresence(when: Condition | undefined): void {
    const at = this._components.findIndex(({ type }) => type === 'presence')
    const isKept = when !== undefined || this._nonRemovableTypes.includes('presence')
    const next = isKept ? [{ type: 'presence', ...(when && { when }) }] : []
    this._components = [...this._components]
    this._components.splice(at < 0 ? this._components.length : at, at < 0 ? 0 : 1, ...next)
    this._rebuild()
  }

  private _refreshPresenceRow(): void {
    const group = this._drawn.get(PRESENCE_ROW)?.widget
    if (!(group instanceof PresenceGroup)) return
    const when = this._components.find(({ type }) => type === 'presence')?.when
    group.showWhen(isDraftCondition(when) ? (when as Condition) : undefined, this._refOptions)
  }

  /** Right above the actions that give it, for "Enemy" is far down the page. */
  private _lootStandsAt(): string | null {
    const has = (wanted: string) => this._components.some(({ type }) => type === wanted)
    if (!has('hostile') || !('actions' in this._offeredRegistry())) return null
    return has('actions') ? 'actions' : 'hostile'
  }

  private _refreshLoot(): void {
    const group = this._drawn.get(LOOT_ROW)?.widget
    if (group instanceof LootGroup) group.showLoot(lootOf(this._components), this._refOptions.items ?? [])
  }

  /** To the action that gives what an enemy leaves behind; the first tap makes one. */
  private _openLoot(): void {
    const loot = lootOf(this._components)
    if (!loot) return
    if (loot.place) {
      this.revealAction(loot.place)
      return
    }
    this._components = waitingForDefeat(this._components)
    this._rebuild()
    this._addStep('give-item')
  }

  private _lockable(): LockableThing {
    return { components: this._components, states: this._states }
  }

  private _mayLock(): boolean {
    if (!this._refOptions.askForLock || !('actions' in this._offeredRegistry())) return false
    return canBeLocked(this._lockable())
  }

  private _lock(gate: readonly ActionData[]): void {
    const actions = this._components.find(({ type }) => type === 'actions')?.actions ?? []
    const block = lockedLike(actions as ActionData[], gate, !staysOpen(this._lockable()))
    if (!block) return
    if (!this._components.some(({ type }) => type === 'actions'))
      this._components.push({ type: 'actions', actions: [] })
    this._setActions([block])
    for (const editor of this._editors.values()) if (editor instanceof EventActionListEditor) editor.showNew(block.id)
  }

  private _lockAsk(): LockAsk {
    const thing = this._lockable()
    if (isDoor(thing)) return { remembers: !staysOpen(thing) }
    return { isGate: true, keysOnly: this._statesAreFixed }
  }

  private async _changeLock(asking: readonly ActionData[]): Promise<void> {
    if (isDoor(this._lockable())) return this._setActions(lockedWith(this._lockable(), asking))
    const lost = gateWith(this._lockable(), asking)?.lost ?? []
    const thing = this._id
    if (lost.length > 0 && !(await this._mayGoToo(lost, _('Open it with a switch?'), _('Change')))) return
    // A friend may have changed it while the question was open.
    const next = this._id === thing ? gateWith(this._lockable(), asking) : null
    if (!next || next.lost.length > lost.length) return
    this._components = [...next.components]
    this._states = [...next.states]
    this._rebuild()
    this._emitChange()
  }

  private _unlock(): void {
    const lock = lockOf(this._lockable())
    if (!lock) return
    // The list of a hidden way came with its lock.
    if (lock.flag && lock.inside.length === 0 && !this._nonRemovableTypes.includes('actions')) {
      this._components = this._components.filter(({ type }) => type !== 'actions')
      this._rebuild()
      this._emitChange()
    } else this._setActions(lock.inside)
  }

  /** The whole list of actions anew; `null` changes nothing. */
  private _setActions(actions: readonly ActionData[] | null): void {
    const at = this._components.findIndex(({ type }) => type === 'actions')
    if (!actions || at < 0) return
    this._components[at] = { ...this._components[at], actions: [...actions] }
    this._rebuild()
    this._emitChange()
  }

  /** The row follows the list: a door says which item or switch it wants, or offers to want one. */
  private _refreshLockRow(): void {
    const group = this._drawn.get(LOCK_ROW)?.widget
    if (!(group instanceof DoorLockGroup)) return
    const mayChange = !!this._refOptions.askForLock && 'actions' in this._offeredRegistry()
    const lock = mayChange ? lockOf(this._lockable()) : null
    const { items = [], flags = [] } = this._refOptions
    const itemName = (id: string | null) => items.find(({ value }) => value === id)?.label ?? null
    const flagName = (id: string | null) => flags.find(({ value }) => value === id)?.label ?? null
    const gate = mayChange ? gateOpenerOf(this._lockable()) : null
    if (lock) group.showLocked(lock.switchFlag === null ? itemName(lock.itemId) : flagName(lock.switchFlag))
    else if (gate && 'itemId' in gate) group.showGate(itemName(gate.itemId), true)
    else if (gate && 'switchFlag' in gate) group.showGate(flagName(gate.switchFlag), !this._statesAreFixed)
    else if (mayChange && (isLockedByHand(this._lockable()) || isGateByHand(this._lockable()))) group.showByHand()
    else group.showOpen(this._mayLock())
  }

  /** Put a row at the end of the rendered ones, before the count row and the add row. */
  private _keep(key: string, row: DrawnRow): void {
    const last = this._lastRenderedOrNull()
    if (row.widget.get_parent() !== this._box) this._box.insert_child_after(row.widget, last)
    else if (row.widget.get_prev_sibling() !== last) this._box.reorder_child_after(row.widget, last)
    this._drawn.set(key, row)
    this._rendered.push(row.widget)
  }

  private _drop(widget: Gtk.Widget): void {
    const words = takeTyping(widget)
    if (words) sayGone(this, widget instanceof Adw.PreferencesGroup ? widget.title : '', words, false)
    if (widget instanceof StateCard || widget instanceof TalkGroup || widget instanceof PresenceGroup) widget.leave()
    discard(this._box, widget)
  }

  private _presentTypes(): string[] {
    return this._components.map(({ type }) => type).filter((type) => this._registry[type])
  }

  /** All that decides what a component's row looks like, apart from its value. */
  private _rowKey({ type }: ComponentData): string {
    return JSON.stringify([
      type,
      this._registry[type] ?? null,
      this._fullView,
      this._hiddenKeysOf(type),
      this._nonRemovableTypes.includes(type),
    ])
  }

  private _drawRow(comp: ComponentData, index: number): DrawnRow | null {
    const place = { index }
    const widget = this._buildRow(comp, place)
    if (!widget) return null
    return { widget, place, editor: isComponentEditor(widget) ? widget : undefined }
  }

  /**
   * What one component renders as, or `null` for nothing at all: a
   * host-excluded type, a component Simple view hides, or an UNKNOWN
   * type (the data stays on the definition and validation reports it —
   * there is nothing this widget can honestly offer).
   *
   * A type this build knows but the project switched OFF renders the
   * dormant group instead of an editor, in both tiers: "your settings
   * are still here" is the same honesty as the "Show N more settings"
   * row, and hiding it in Simple view would leave a child wondering why
   * an ability they gave a thing does nothing.
   */
  private _buildRow(comp: ComponentData, place: RowPlace): Gtk.Widget | null {
    if (this._excludedTypes.includes(comp.type) || comp.type === 'presence') return null
    const spec = this._registry[comp.type]
    if (!spec) {
      const facts = dormantComponentFacts(comp.type, this._registry)
      return facts ? this._buildDormantGroup(facts) : null
    }
    if (!this._fullView && !isSimpleViewComponent(spec)) return null
    const hidden = this._hiddenKeysOf(comp.type)
    if (hidden.length > 0 && renderedFieldsOf(spec, this._fullView, hidden).length === 0) return null
    return this._buildEditor(spec, comp, place)
  }

  private _buildEditor(spec: ComponentSpec, comp: ComponentData, place: RowPlace): ComponentEditor {
    const onDataChanged = (json: string) => {
      try {
        this._components[place.index] = JSON.parse(json) as ComponentData
      } catch {
        return
      }
      this._refreshActionLists()
      this._emitChange()
    }
    const bespokeKey = bespokeEditorKeyFor(spec)
    const editor =
      bespokeKey && bespokeKey !== 'presence.when' ? BESPOKE_EDITORS[bespokeKey]() : this._buildInspector(spec)
    if (editor instanceof ComponentInspector) editor.setPerson(this._person())
    if (editor instanceof EventActionListEditor) {
      editor.connect('walk-preview-changed', (_w: EventActionListEditor, walks: string) =>
        this.emit('walk-preview-changed', walks),
      )
      editor.setOwnerName(this._entity.name, true)
      this._tellAboutOwner(editor)
      editor.setTakeOutTalk((id) => {
        if (!withoutCase(this._talk(), id)) return false
        void this._takeOutTalk(id)
        return true
      })
    }
    if (editor instanceof EventActionListEditor) editor.setFullView(this._fullView)
    if (editor instanceof ShopStockEditor) editor.setOwner(this._id)
    editor.setRefOptions(this._refOptions)
    editor.setRemovable(!this._nonRemovableTypes.includes(comp.type))
    editor.setData(comp)
    // All three have these two signals, but their union has no callable `connect`.
    const common = editor as ShopStockEditor
    common.connect('data-changed', (_w: ShopStockEditor, json: string) => onDataChanged(json))
    common.connect('remove-requested', () => this._removeComponent(place.index))
    return editor
  }

  private _refreshActionLists(): void {
    this._refreshStates()
    this._refreshLockRow()
    this._refreshTalk()
    this._refreshPresenceRow()
    this._refreshLoot()
    for (const editor of this._editors.values()) {
      if (editor instanceof EventActionListEditor) this._tellAboutOwner(editor)
      else if (editor instanceof ComponentInspector) {
        editor.setOffersQuestion(this._canAsk())
        this._tellWhenSilent(editor)
      }
    }
    this._tellWhatCameAlong()
  }

  private get _talkGroup(): TalkGroup | null {
    const group = this._drawn.get(TALK_ROW)?.widget
    return group instanceof TalkGroup ? group : null
  }

  private _buildTalkGroup(): TalkGroup {
    const group = new TalkGroup(
      () => this._id,
      (actions) => this._setActions(actions),
      (id) => void this._takeOutTalk(id),
      (place) => this._actionList()?.reveal(place),
    )
    group.setRefOptions(this._refOptions)
    return group
  }

  /** On a map the emptied words stay behind as an ability of their own, which would say that it says nothing. */
  private _refreshTalk(): void {
    this._talkOrder.see(this._id, this._components)
    const group = this._talkGroup
    const isTalk = group?.showTalk(this._talk()) ?? false
    const words = this._editors.get(this._components.findIndex(({ type }) => type === 'dialogue'))
    words?.set_visible(!isTalk)
  }

  /** The actions, where they are what this thing says when one talks to it. */
  private _talk(): readonly ActionData[] {
    const isSilent = runsWhenDefeated(this._components) || chasesHero(this._components)
    // The words of a door are those of its lock.
    if (isSilent || isDoor(this._lockable()) || !this._hasNoWords()) return []
    return (this._components.find(({ type }) => type === 'actions')?.actions ?? []) as ActionData[]
  }

  private _hasNoWords(): boolean {
    const words = this._components.find(({ type }) => type === 'dialogue') as Partial<Words> | undefined
    return (words?.lines ?? []).every((line) => line === '')
  }

  /** What was added beside it stands far below, so it is said where one looks. */
  private _tellWhatCameAlong(): void {
    const added = this._cameAlong
    // Words and actions have just said their own; nobody else says anything here.
    for (const [index, editor] of this._editors) {
      if (!['dialogue', 'actions'].includes(this._components[index]?.type)) {
        const type = this._components[index]?.type ?? ''
        const about = this._registry[type]?.editor.about
        editor.set_description(this._ownOnMapsNote(type) ?? (about ? _(about) : null))
      }
    }
    if (!added?.labels.length) return
    const editor = this._editors.get(this._components.findIndex(({ type }) => type === added.type))
    // Translators: said above an ability that was just added; %s are others it needs, like “When it happens”.
    editor?.set_description(_('This came along: %s').replace('%s', () => added.labels.join(', ')))
  }

  /** Whether a question put into the action list follows the words of this thing: the list of an enemy waits for its defeat. */
  private _canAsk(): boolean {
    return this._offeredRegistry().actions !== undefined && !runsWhenDefeated(this._components)
  }

  /**
   * Put a step into the action list, which the thing gets if it has none yet:
   * "Ask a question" beside the words, or one of the {@link stepAbilities}.
   */
  private _addStep(type: ActionData['type']): void {
    const spec = this._registry.actions
    if (!spec) return
    if (!this._components.some((component) => component.type === 'actions')) {
      this._bring(spec)
      this._rebuild()
    }
    // Its change is the one the host hears of, new list and all.
    this._actionList()?.addStep(type)
  }

  /**
   * "Say something else when…" beside the words: they move into the action
   * list, which can ask first. It stands before what happened after them.
   */
  private _sayOtherWords(): void {
    const spec = this._registry.actions
    // What is being typed belongs to the words that move.
    finishTyping(this)
    const at = this._components.findIndex(({ type }) => type === 'dialogue')
    if (!spec || at < 0) return
    const words = this._components[at] as ComponentData & Words
    const list = this._components.find(({ type }) => type === 'actions') ?? defaultComponentData(spec)
    const actions = (list.actions ?? []) as ActionData[]
    const asked = withOtherWords(words, actions, questionOf(this._entity.id, this._refOptions))
    // On a map the thing keeps what its library entry has, so there the words are only emptied.
    const left = this._nonRemovableTypes.includes('dialogue') ? [{ ...words, lines: [] }] : []
    this._components.splice(at, 1, ...left)
    const asking = { ...list, actions: asked }
    const held = this._components.indexOf(list)
    if (held < 0) this._components.push(asking)
    else this._components[held] = asking
    this._rebuild()
    this._emitChange()
    this._talkGroup?.openNew(asked[0].id)
  }

  /**
   * Take one of several talks out. What else happened then goes with it, so
   * that is said before. A thing with one talk left has plain words again.
   */
  private async _takeOutTalk(id: string): Promise<void> {
    finishTyping(this)
    const asked = withoutCase(this._talk(), id)
    if (!asked) return
    const thing = this._id
    if (asked.others.length > 0 && !(await this._mayGoToo(asked.others))) return
    // A friend may have changed it while the question was open.
    const found = this._id === thing ? withoutCase(this._talk(), id) : null
    if (!found) return
    const taken = takenTalk(this._components, id, this._talkOrder.after(thing, id))
    this._putWords(this._wordsWith(found.actions))
    if (this._talkGroup?.visible) this._talkGroup.rest()
    else this._reveal('dialogue', false)
    if (!taken) return
    this._refOptions.onEditToUndo?.({
      words: takenOutWords(found.texts),
      of: thing,
      canUndo: (now) => isTalkMissing(now, taken),
      undo: (now) => withTalkBack(now, taken),
    })
  }

  private _actionList(): EventActionListEditor | undefined {
    return [...this._editors.values()].find((editor) => editor instanceof EventActionListEditor)
  }

  private _mayGoToo(
    others: readonly ActionData[],
    heading = _('No longer say this?'),
    destructiveLabel = _('Remove'),
  ): Promise<boolean> {
    const list = this._actionList()
    return confirmDestructive(this, {
      heading,
      body: `${_('This will not happen any more either:')}\n${others.map((action) => `• ${list?.titleOf(action) ?? ''}`).join('\n')}`,
      destructiveLabel,
    })
  }

  /** The same with `actions`: as plain words where these can hold what is left. */
  private _wordsWith(actions: ActionData[]): ComponentData[] {
    const list = this._components.find(({ type }) => type === 'actions')
    const held = this._components.find(({ type }) => type === 'dialogue')
    const plain = talkOf(actions) ? null : asPlainWords(actions)
    if (!list) return this._components.filter(isWords)
    if (!plain) return [...(held ? [held] : []), { ...list, actions }]
    const { speaker: _speaker, ...kept } = held ?? ({ type: 'dialogue' } as ComponentData)
    const staysEmpty = this._nonRemovableTypes.includes('actions')
    return [
      { ...kept, ...plain.words },
      ...(plain.actions.length > 0 || staysEmpty ? [{ ...list, actions: plain.actions }] : []),
    ]
  }

  private _putWords(words: readonly ComponentData[]): void {
    this._components = withWordsOf(this._components, words)
    this._rebuild()
    this._emitChange()
  }

  /**
   * An action list warns about a walk its own thing cannot take. That of an
   * enemy says when it runs: the trigger stands far below it, and nobody
   * expects "Your hero gets an item" to wait for a victory.
   */
  private _tellAboutOwner(list: EventActionListEditor): void {
    list.setOwnerWalks(definitionCanWalk({ components: this._components, states: this._states }))
    list.setStartsByItself(this._components.some(({ type, on }) => type === 'trigger' && on === 'auto'))
    const words = this._components.find(({ type }) => type === 'dialogue') as Partial<Words> | undefined
    list.setOwnerSpeaker(words?.speaker, this._person())
    const note = this._ownOnMapsNote('actions')
    list.set_description(
      note ?? (this._talkGroup?.visible ? _('What it says stands in here too.') : this._whenItRuns()),
    )
  }

  /** Under which name the game lets this thing speak by itself; `null` for one that is nobody. */
  private _person(): Named | null {
    return isPerson(this._entity) ? { name: this._entity.name, names: this._entity.names } : null
  }

  /** Words nobody will ever hear say so. */
  private _tellWhenSilent(inspector: ComponentInspector): void {
    if (inspector.componentType !== 'dialogue') return
    inspector.set_description(this._ownOnMapsNote('dialogue') ?? this._whySilent())
  }

  /** On a map the words that moved leave an empty line behind, which looks as if they were lost. */
  private _whySilent(): string | null {
    if (chasesHero(this._components)) return _('It chases your hero and does not talk.')
    if (!this._isHero && needsWords({ components: this._components, states: this._states })) {
      return _('It has nothing to say yet. Write some words here.')
    }
    const list = this._components.find(({ type }) => type === 'actions')?.actions as ActionData[] | undefined
    const first = list?.[0]
    const talksBelow = first?.type === 'if' && leadingTexts(first.otherwise ?? []).length > 0
    return this._hasNoWords() && talksBelow
      ? _('What it says is below, under “Actions”: it says different things there.')
      : null
  }

  private _whenItRuns(): string | null {
    if (runsWhenDefeated(this._components)) return _('This happens when it is defeated.')
    const trigger = this._components.find(({ type }) => type === 'trigger')
    if (trigger?.on === 'auto') {
      return trigger.once
        ? _('This happens on entering the map, only the first time.')
        : _('This happens every time one enters the map.')
    }
    if (this._components.some(({ type }) => type === 'dialogue')) return _('This happens after what it says.')
    if (trigger?.on !== 'near') return null
    return trigger.once
      ? _('This happens when your hero comes near, once per visit.')
      : _('This happens when your hero comes near, and again when they come back.')
  }

  private _buildInspector(spec: ComponentSpec): ComponentInspector {
    const inspector = new ComponentInspector()
    inspector.fullView = this._fullView
    inspector.setHiddenFields(this._hiddenKeysOf(spec.type))
    inspector.setPresentTypes(this._presentTypes())
    inspector.setIsWeapon(this._entity.editorData?.template === WEAPON_TEMPLATE)
    inspector.setFigure(() => {
      const sheet = this._components.find(({ type }) => type === 'visual')?.spriteSetId
      return typeof sheet === 'string' ? sheet : undefined
    })
    inspector.setSpec(spec)
    signalsOf(inspector).connect(inspector, 'question-requested', () => this._addStep('ask'))
    signalsOf(inspector).connect(inspector, 'other-words-requested', () => this._sayOtherWords())
    return inspector
  }

  /**
   * The dimmed stand-in for a dormant component: what is switched off,
   * where it was switched off, and one button that switches it back on.
   *
   * The button drives the window action rather than a signal of its own
   * so every host gets it for free — this widget has three, and the Game
   * › Rules page needs the same verb.
   */
  private _buildDormantGroup(facts: DormantComponentFacts): Adw.PreferencesGroup {
    const group = new Adw.PreferencesGroup({
      title: _(facts.componentLabel),
      cssClasses: ['dim-label'],
    })
    const row = new Adw.ActionRow({
      title: _('Switched off in Game › Rules'),
      subtitle: _('Its settings are kept, and work again once “%s” is on').replace('%s', () => _(facts.systemLabel)),
      subtitleLines: 0,
    })
    row.add_prefix(new Gtk.Image({ iconName: facts.icon, valign: Gtk.Align.CENTER }))
    const button = new Gtk.Button({ label: _('Turn on'), valign: Gtk.Align.CENTER })
    button.set_action_name('win.enable-game-system')
    button.set_action_target_value(GLib.Variant.new_string(facts.systemId))
    row.add_suffix(button)
    group.add(row)
    return group
  }

  /** The honesty row: exact N, or nothing. Full view has nothing to reveal. */
  private _refreshMoreRow(): void {
    const count = this._fullView
      ? 0
      : hiddenSettingsCount({ components: this._components }, this._registry, this._excludedTypes)
    this._moreRow.set_title(
      ngettext('Show %d more setting', 'Show %d more settings', count).replace('%d', String(count)),
    )
    this._moreGroup.set_visible(count > 0)
  }

  /**
   * One card per state, in the order the engine checks them: the first
   * state whose condition holds wins. A state without a condition is
   * shown too (as "switched on by an action") so the order is complete.
   */
  private _renderStateConditions(before: ReadonlyMap<string, DrawnRow>): void {
    const states = this._states ?? []
    if (states.length === 0) return
    const isFixed = this._statesAreFixed
    // Translators: shown above the list of a thing's states.
    const order = _('From top to bottom: what is true first counts.')
    const hint =
      before.get('states')?.widget ?? new Gtk.Label({ wrap: true, xalign: 0, cssClasses: ['dim-label', 'caption'] })
    const label = isFixed ? `${order} ${_('You can choose something else in the Library.')}` : order
    if (hint instanceof Gtk.Label) hint.set_label(label)
    this._keep('states', { widget: hint, place: { index: -1 } })
    const usual = lookOf({ components: this._components })
    for (const state of states) {
      const key = JSON.stringify(['state', state.id, state.when !== undefined, isFixed, this._fullView])
      const held = before.get(key)
      const card =
        (held?.widget as StateCard | undefined) ??
        this._buildStateCard(state, { usual, isFixed, fullView: this._fullView, refOptions: this._refOptions })
      this._stateCards.set(state.id, card)
      this._keep(key, held ?? { widget: card, place: { index: -1 } })
    }
    this.setActiveState(this._activeState)
  }

  private _buildStateCard({ id, ...state }: EntityState, options: StateCardOptions): StateCard {
    const card = new StateCard({ id, ...state }, options)
    card.connect('condition-changed', (_w: StateCard, json: string) => {
      const when = JSON.parse(json) as Condition
      this._changeStates((states) => states.map((one) => (one.id === id ? { ...one, when } : one)))
    })
    card.connect('look-changed', (_w: StateCard, json: string) => {
      const look = json ? (JSON.parse(json) as ComponentData) : null
      this._changeStates((states) => withStateLook(states, id, look))
    })
    return card
  }

  private _changeStates(change: (states: readonly EntityState[]) => EntityState[]): void {
    if (!this._states) return
    this._states = change(this._states)
    this._emitChange()
  }

  /** The cards follow the thing: when each is on, and what "as usual" looks like by now. */
  private _refreshStates(): void {
    const usual = lookOf({ components: this._components })
    for (const state of this._states ?? []) this._stateCards.get(state.id)?.setState(state, usual)
  }

  /** The host stores no states: those of one thing on a map are those of its kind. */
  setStatesFixed(areFixed: boolean): void {
    if (areFixed === this._statesAreFixed) return
    this._statesAreFixed = areFixed
    this._rebuild()
  }

  /** Mark the card of the state the running game resolved; `undefined` (no run) marks none. */
  setActiveState(stateId: string | null | undefined): void {
    this._activeState = stateId
    for (const [id, card] of this._stateCards) card.setActive(stateId !== undefined && stateId === id)
  }

  /** Show what asked at `place` open, once this editor is on screen; `done` runs after that. */
  revealAction(place: AskingPlace, done: () => void = () => {}): void {
    this._otherView.catchUp()
    openRowsAround(this)
    whenShown(this, () => {
      const editors = [...this._editors.values()]
      const list = editors.find((editor) => editor instanceof EventActionListEditor)
      // What it says stands at the top of the page, and once more in its actions.
      if (place && this._talkGroup?.goToLine(place.action)) return done()
      if (place && list) return list.reveal(place, done)
      const way = editors.find((editor) => editor instanceof ComponentInspector && editor.componentType === 'teleport')
      if (!place && way instanceof ComponentInspector) way.focusGoal()
      done()
    })
  }

  private _lastRenderedOrNull(): Gtk.Widget | null {
    return this._rendered.length > 0 ? this._rendered[this._rendered.length - 1] : null
  }

  private _removeComponent(index: number): void {
    this._cameAlong = null
    // A state may still need what the thing itself no longer does.
    const inStates = (this._states ?? []).flatMap(({ components }) => components)
    const kept = [...this._nonRemovableTypes, ...missingNeeds(inStates, this._registry).map(({ type }) => type)]
    this._components = withoutAbility(this._components, index, this._registry, kept)
    this._rebuild()
    this._emitChange()
  }

  /** What the chooser would offer right now, grouped by owning system. */
  private _addableGroups(): AddableComponentGroup[] {
    // When it is there has a row of its own.
    const { presence: _presence, ...offered } = this._offeredRegistry()
    return addableComponentGroups(
      offered,
      this._components.map((c) => c.type),
    )
  }

  /** Nothing left to add means an insensitive row, not an empty dialog. */
  private _refreshAddRow(): void {
    this._addRow.set_sensitive(this._addableGroups().length > 0 || this._stepAbilities().length > 0)
  }

  private _presentAddDialog(): void {
    const groups = this._addableGroups()
    const steps = this._stepAbilities()
    if (groups.length === 0 && steps.length === 0) return
    const add = (type: string) => {
      const spec = this._registry[type]
      if (spec) this._addComponent(spec)
    }
    presentAddComponentDialog(this, groups, add, steps, (type) => this._addStep(type))
  }

  /** None for the hero, whom nobody walks up to. */
  private _stepAbilities(): StepAbility[] {
    if (this._isHero || !this._canAsk()) return []
    return stepAbilities(definitionCanWalk({ components: this._components, states: this._states }))
  }

  /** One step for the host, whatever the ability brings along. */
  private _addComponent(spec: ComponentSpec): void {
    this._bring(spec)
    this._rebuild()
    this._emitChange()
    this._reveal(spec.type)
  }

  /** Take in `spec` and what it needs, and remember what to say of that. */
  private _bring(spec: ComponentSpec): void {
    const before = this._components.length
    this._components = this._with(spec)
    const came = this._components.slice(before + 1).filter(({ type }) => this._offeredRegistry()[type])
    this._cameAlong = { type: spec.type, labels: came.map(({ type }) => _(this._registry[type].editor.label)) }
  }

  private _with(spec: ComponentSpec): ComponentData[] {
    const { trigger, ...others } = this._registry
    return withAbility(this._components, spec, this._isHero || !trigger ? others : this._registry)
  }

  /**
   * Go to the ability `type`: words and actions are drawn first, wherever one pressed "Add".
   * `toWrite`: into its first field; else to its menu, or the next letter would write over what is in there.
   */
  private _reveal(type: string, toWrite = true): void {
    const editor = () => this._editors.get(this._components.findIndex((component) => component.type === type)) ?? null
    whenShown(this, () => {
      // A field with the focus raises the keyboard of a phone over what one is to see.
      const target = toWrite ? firstRows(editor()) : editor()?.get_header_suffix()
      if (!usesFinger(this)) target?.child_focus(Gtk.DirectionType.TAB_FORWARD)
      scrollRectToStart(() => {
        const widget = editor()
        return widget && { widget, rect: { x: 0, y: 0, width: 0, height: 0 } }
      }, ADDED_MARGIN)
    })
  }

  private _emitChange(): void {
    if (this._silent) return
    const def: EntityDefinition = {
      ...this._entity,
      components: this._components,
      ...(this._states ? { states: this._states } : {}),
    }
    this.emit('entity-changed', JSON.stringify(def))
  }
}

GObject.type_ensure(EntityComponentsEditor.$gtype)
