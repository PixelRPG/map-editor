import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'
import type { ComponentSpecRegistry, EntityDefinition } from '@pixelrpg/engine'
import {
  type AskingPlace,
  type ComponentRefOptions,
  discardChildren,
  EntityComponentsEditor,
  SignalScope,
  finishTyping,
  ProjectField,
} from '@pixelrpg/gjs'
import type { EntityTemplate } from '../../services/entity-templates.ts'
import type { OfferedChoices } from '../../services/behaviour-choice.ts'
import { EmptyPage } from '../empty-page.ts'
import { OnMapsGroup } from '../find/on-maps-group.ts'
import { scrollToTop } from '../scroll-to-top.ts'
import { BehaviourChoiceGroup } from './behaviour-choice.ts'
import { buildTemplateRows } from './object-gallery.ts'

import Template from './object-detail-pane.blp'

GObject.type_ensure(EmptyPage.$gtype)
GObject.type_ensure(EntityComponentsEditor.$gtype)
GObject.type_ensure(BehaviourChoiceGroup.$gtype)
GObject.type_ensure(OnMapsGroup.$gtype)

/**
 * Everything the detail can ask for on behalf of the thing it shows.
 * The pane never knows WHICH thing that is — it renders what it was
 * handed and reports the gesture; the gallery half owns the list, the
 * active id and the mutation callbacks.
 */
export interface ObjectDetailActions {
  rename(name: string): void
  setCast(isCast: boolean): void
  /** The "What it does" pick of a person or an enemy. */
  setBehaviour(behaviour: string): void
  /** The "How strong it is" pick of an enemy. */
  setLevel(level: string): void
  entityChanged(entityJson: string): void
  /** A template tile on the "no things yet" page was clicked. */
  createFromTemplate(templateId: string): void
  /** Arm the open thing as the object brush — the detail's one pill. */
  placeOnMap(): void
}

/** One entity definition as the detail needs to render it. */
export interface ObjectDetailContent {
  object: EntityDefinition
  /** Whether the "Character" promotion toggle applies to this entity. */
  canBeCast: boolean
  isCast: boolean
  /** What a person or an enemy can do and does, or `null` for any other thing (the group stays hidden). */
  behaviour: OfferedChoices | null
  /** How strong an enemy can be and is, `null` likewise. */
  level: OfferedChoices | null
  refOptions: ComponentRefOptions
}

/**
 * The Things detail pane — the content half of the Library's
 * gallery → detail pattern (REDESIGN.md § 4.4).
 *
 * Split out of {@link ObjectsView} for the same reason as the Characters
 * pane: the Library's single `Adw.NavigationSplitView` unmaps the sidebar
 * while a collapsed split shows the content, so one `SignalScope`
 * covering both halves would tear down the detail's handlers exactly when
 * the phone drilled into it. Each half connects in its own `vfunc_map`.
 *
 * The two are joined once, at construction time, by
 * `ObjectsView.attachDetail()`; from then on the gallery pushes content
 * in and the pane reports gestures back out through
 * {@link ObjectDetailActions}.
 */
export class ObjectDetailPane extends Adw.Bin {
  declare _detail_stack: Gtk.Stack
  declare _none_slot: Gtk.Box
  declare _none_page: EmptyPage
  declare _none_templates: Gtk.ListBox
  declare _place_button: Gtk.Button
  declare _on_maps: OnMapsGroup
  declare _name_row: Adw.EntryRow
  declare _cast_row: Adw.SwitchRow
  declare _behaviour_choice: BehaviourChoiceGroup
  declare _level_choice: BehaviourChoiceGroup
  declare _editor: EntityComponentsEditor

  private _actions: ObjectDetailActions | null = null
  private _fullView = false
  private readonly _name: ProjectField
  private _shownId = ''
  private _silentCast = false
  private signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgObjectDetailPane',
        Template,
        InternalChildren: [
          'detail_stack',
          'none_slot',
          'none_page',
          'none_templates',
          'place_button',
          'on_maps',
          'name_row',
          'cast_row',
          'behaviour_choice',
          'level_choice',
          'editor',
        ],
        Properties: {
          'full-view': GObject.ParamSpec.boolean(
            'full-view',
            'Full view',
            'Whether the detail editor renders everything (Full view) or the Simple-view subset',
            GObject.ParamFlags.READWRITE,
            false,
          ),
        },
      },
      ObjectDetailPane,
    )
  }

  constructor() {
    super()
    this._name = new ProjectField(this._name_row, { isName: true, write: (name) => this._actions?.rename(name) })
    // "What it does" replaces the generic select of the same field.
    this._editor.setHiddenFields(['npc-route.behavior', 'hostile.behaviour'])
    this._on_maps.tellOwn = (own) => this._editor.setOwnOnMaps(own)
  }

  vfunc_map(): void {
    super.vfunc_map()
    this.signals.connect(this._place_button, 'clicked', () => {
      this._actions?.placeOnMap()
    })
    this.signals.connect(this._cast_row, 'notify::active', () => {
      if (this._silentCast) return
      this._actions?.setCast(this._cast_row.get_active())
    })
    this.signals.connect(this._behaviour_choice, 'behaviour-changed', (_g: BehaviourChoiceGroup, value: string) => {
      this._actions?.setBehaviour(value)
    })
    this.signals.connect(this._level_choice, 'behaviour-changed', (_g: BehaviourChoiceGroup, value: string) => {
      this._actions?.setLevel(value)
    })
    this.signals.connect(this._editor, 'entity-changed', (_e: EntityComponentsEditor, json: string) => {
      this._actions?.entityChanged(json)
    })
    // "Show N more settings" flips the app-wide tier (and the window
    // raises the toast with the way back).
    this.signals.connect(this._editor, 'show-more-requested', () => {
      this.activate_action('win.show-full-view', null)
    })
  }

  vfunc_unmap(): void {
    // While somebody still listens.
    finishTyping(this)
    this.signals.disconnectAll()
    super.vfunc_unmap()
  }

  /** Join the pane to its gallery half. Called once, before any content. */
  bindActions(actions: ObjectDetailActions): void {
    this._actions = actions
  }

  /**
   * Put the keyboard on the detail's one pill — what § 6.6 asks for
   * right after a thing is created. No-op unless a thing is actually
   * shown, so a stray call cannot pull focus off the empty state.
   */
  focusPrimaryAction(): void {
    if (this._detail_stack.get_visible_child_name() !== 'info') return
    this._place_button.grab_focus()
  }

  /** Nothing selected — the library holds no thing to show. */
  showEmpty(): void {
    this._detail_stack.set_visible_child_name('empty')
  }

  /** The project has no things at all. */
  showNoThings(): void {
    this._detail_stack.set_visible_child_name('none')
  }

  /** What the page of an empty list offers to make. At once: on a phone it is seen while this pane is not. */
  setTemplates(templates: readonly EntityTemplate[]): void {
    discardChildren(this._none_templates)
    for (const row of buildTemplateRows(templates, (id) => this._actions?.createFromTemplate(id)))
      this._none_templates.append(row)
  }

  /** Where the page of an empty list stands. */
  placeEmptyPage(list: Gtk.Box, isInList: boolean): void {
    this._none_page.moveTo({ list, detail: this._none_slot, isInList })
  }

  /**
   * Render one thing, replacing whatever was shown before. Silent — the
   * rows must not report back the values they were just given.
   */
  showObject(content: ObjectDetailContent): void {
    const { object, canBeCast, isCast, behaviour, level, refOptions } = content
    this._detail_stack.set_visible_child_name('info')
    if (object.id === this._shownId) this._name.show(object.name)
    else {
      this._name.reset(object.name)
      scrollToTop(this)
    }
    this._shownId = object.id
    this._on_maps.showPlaces(object.id)
    this._cast_row.set_visible(canBeCast)
    this._silentCast = true
    try {
      this._cast_row.set_active(isCast)
    } finally {
      this._silentCast = false
    }
    this.setChoices(behaviour, level)
    this._editor.setRefOptions(refOptions)
    this._editor.setEntity(object)
  }

  /** What the thing can do and does, and how strong it is, without touching the rest of the page. */
  setChoices(behaviour: OfferedChoices | null, level: OfferedChoices | null): void {
    for (const [group, offered] of [
      [this._behaviour_choice, behaviour],
      [this._level_choice, level],
    ] as const) {
      group.set_visible(offered !== null)
      if (offered === null) continue
      group.setChoices(offered.choices)
      group.setNote(offered.note)
      group.setBehaviour(offered.picked)
    }
  }

  /** Where the thing on the page stands. */
  get onMaps(): OnMapsGroup {
    return this._on_maps
  }

  /** Project-scoped picker options for the inspector's `*-ref` fields. */
  setRefOptions(options: ComponentRefOptions): void {
    this._editor.setRefOptions(options)
  }

  /** Show the action at `place` open; `then` runs once it is on screen. */
  revealAction(place: AskingPlace, then: () => void): void {
    this._editor.revealAction(place, then)
  }

  /**
   * The components this project may edit — `effectiveComponentRegistry`,
   * so a component whose game system is switched off is not offered in
   * the Add menu. Data already on an entity is left untouched either way.
   */
  setRegistry(registry: ComponentSpecRegistry): void {
    this._editor.setRegistry(registry)
  }

  get fullView(): boolean {
    return this._fullView ?? false
  }

  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this.notify('full-view')
  }
}

GObject.type_ensure(ObjectDetailPane.$gtype)
