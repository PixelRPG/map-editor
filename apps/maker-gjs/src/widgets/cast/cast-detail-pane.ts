import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'
import type { CharacterDefinition, ComponentSpecRegistry, EntityDefinition, MirrorSide } from '@pixelrpg/engine'
import {
  ActionDirectionMatrix,
  CastInspector,
  CharacterPreview,
  type AskingPlace,
  type ComponentRefOptions,
  EntityComponentsEditor,
  type GdkSpriteSetResource,
  SignalScope,
  type SpriteSetChoice,
  finishTyping,
} from '@pixelrpg/gjs'

import { visualOf } from '../../services/entity-visuals.ts'
import { EmptyPage } from '../empty-page.ts'
import { OnMapsGroup } from '../find/on-maps-group.ts'
import { scrollToTop } from '../scroll-to-top.ts'
import Template from './cast-detail-pane.blp'
import { characterSubtitle } from './cast-detail.ts'
import { wireAnimationMatrix, wireCastInspector, wireDetailActions } from './cast-view.wiring.ts'

GObject.type_ensure(EmptyPage.$gtype)
GObject.type_ensure(CharacterPreview.$gtype)
GObject.type_ensure(CastInspector.$gtype)
GObject.type_ensure(OnMapsGroup.$gtype)
GObject.type_ensure(ActionDirectionMatrix.$gtype)

/**
 * Everything the detail can ask for on behalf of the character it shows.
 * The pane never knows WHICH character that is — it renders what it was
 * handed and reports the gesture; the gallery half owns the roster, the
 * active id and the mutation callbacks.
 */
export interface CastDetailActions {
  rename(name: string): void
  setPlayer(isPlayer: boolean): void
  setSpeed(tilesPerSec: number): void
  changeSheet(sheetId: string): void
  editAppearance(): void
  importOwnPicture(): void
  placeOnMap(): void
  drawFigure(): void
  addAnimation(): void
  editAnimation(animId: string): void
  clearAnimation(animId: string): void
  mirrorSide(side: MirrorSide): void
  entityChanged(entityJson: string): void
}

/** One character as the detail needs to render it. */
export interface CastDetailContent {
  character: CharacterDefinition
  /** The figure as the project holds it: what it does stands there. */
  entity: EntityDefinition | null
  spriteSet: GdkSpriteSetResource | null
  sheets: SpriteSetChoice[]
  /** How many characters wear the same appearance — a rename warning. */
  appearanceUsage: number
  /** Whether one can draw on the pictures of the figure. */
  canDraw: boolean
  /** Whether they ever have something in the hands: then they can have pictures for it. */
  canCarry: boolean
}

/**
 * The Characters detail pane — the content half of the Library's
 * gallery → detail pattern (REDESIGN.md § 4.4).
 *
 * It is a separate widget from {@link CastView} on purpose: the
 * Library's single `Adw.NavigationSplitView` unmaps the sidebar while a
 * collapsed split shows the content, so one `SignalScope` covering both
 * halves would tear down the detail's handlers exactly when the phone
 * drilled into it. Each half connects in its own `vfunc_map` instead.
 *
 * The two are joined once, at construction time, by
 * `CastView.attachDetail()`; from then on the gallery pushes content in
 * and the pane pushes gestures back out through {@link CastDetailActions}.
 */
export class CastDetailPane extends Adw.Bin {
  declare _detail_stack: Gtk.Stack
  declare _none_slot: Gtk.Box
  declare _none_page: EmptyPage
  declare _none_new: Gtk.Button
  declare _preview: CharacterPreview
  declare _detail_name: Gtk.Label
  declare _detail_player_badge: Gtk.Label
  declare _detail_subtitle: Gtk.Label
  declare _place_button: Gtk.Button
  declare _draw_button: Gtk.Button
  declare _on_maps: OnMapsGroup
  declare _inspector: CastInspector
  declare _matrix: ActionDirectionMatrix
  declare _advanced_slot: Gtk.Box

  private _actions: CastDetailActions | null = null
  private _fullView = false
  private _advancedEditor = new EntityComponentsEditor()
  private _silentAdvanced = false
  private signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgCastDetailPane',
        Template,
        InternalChildren: [
          'detail_stack',
          'none_slot',
          'none_page',
          'none_new',
          'preview',
          'detail_name',
          'detail_player_badge',
          'detail_subtitle',
          'place_button',
          'draw_button',
          'on_maps',
          'inspector',
          'matrix',
          'advanced_slot',
        ],
        Properties: {
          'full-view': GObject.ParamSpec.boolean(
            'full-view',
            'Full view',
            'Whether the detail renders everything (Full view) or the Simple-view subset',
            GObject.ParamFlags.READWRITE,
            false,
          ),
        },
      },
      CastDetailPane,
    )
  }

  private _shownId: string | null = null

  constructor() {
    super()
    // The generated components editor, inline — the same widget the
    // Things page uses, filtered by the view tier. It used to sit behind
    // an unremembered "All components" expander, which was a wall the
    // child re-found every session; now Simple view shows the basic
    // groups and counts the rest into "Show N more settings". Appearance
    // and speed are edited by the friendly inspector above, so their
    // components are left out here rather than shown twice.
    this._advancedEditor.setExcludedTypes(['visual', 'movement'])
    this._advancedEditor.set_margin_top(8)
    this._advanced_slot.append(this._advancedEditor)
    this._advancedEditor.fullView = this._fullView
    this._on_maps.tellOwn = (own) => this._advancedEditor.setOwnOnMaps(own)
    this._advancedEditor.connect('entity-changed', (_e: EntityComponentsEditor, json: string) => {
      if (!this._silentAdvanced) this._actions?.entityChanged(json)
    })
    this._advancedEditor.connect('show-more-requested', () => {
      this.activate_action('win.show-full-view', null)
    })
  }

  vfunc_map(): void {
    super.vfunc_map()
    this._inspector.setMode('character')

    wireCastInspector(this.signals, this._inspector, {
      rename: (name) => this._actions?.rename(name),
      setPlayer: (isPlayer) => this._actions?.setPlayer(isPlayer),
      setSpeed: (tilesPerSec) => this._actions?.setSpeed(tilesPerSec),
      changeSheet: (sheetId) => this._actions?.changeSheet(sheetId),
      editAppearance: () => this._actions?.editAppearance(),
      importOwnPicture: () => this._actions?.importOwnPicture(),
    })
    wireAnimationMatrix(
      this.signals,
      { matrix: this._matrix, preview: this._preview },
      {
        addAnimation: () => this._actions?.addAnimation(),
        editAnimation: (animId) => this._actions?.editAnimation(animId),
        clearAnimation: (animId) => this._actions?.clearAnimation(animId),
        mirrorSide: (side) => this._actions?.mirrorSide(side),
      },
    )
    this.signals.connect(this._draw_button, 'clicked', () => this._actions?.drawFigure())
    wireDetailActions(this.signals, { place: this._place_button }, { placeOnMap: () => this._actions?.placeOnMap() })
  }

  vfunc_unmap(): void {
    // While somebody still listens.
    finishTyping(this)
    this.signals.disconnectAll()
    super.vfunc_unmap()
  }

  /** Join the pane to its gallery half. Called once, before any content. */
  bindActions(actions: CastDetailActions): void {
    this._actions = actions
  }

  /** The project has nobody at all. */
  showNobody(): void {
    this._detail_stack.set_visible_child_name('none')
  }

  /** Where the page of an empty list stands. */
  placeEmptyPage(list: Gtk.Box, isInList: boolean): void {
    this._none_page.moveTo({ list, detail: this._none_slot, isInList })
    // Below the list the same button is always there.
    this._none_new.set_visible(!isInList)
  }

  /** Nothing selected — the roster is empty (§ 4.4 never shows this otherwise). */
  showEmpty(): void {
    this._detail_stack.set_visible_child_name('empty')
    this._preview.setCharacter(null, null)
  }

  /** Render one character, replacing whatever was shown before. */
  showCharacter(content: CastDetailContent): void {
    const { character, spriteSet, sheets, appearanceUsage, canCarry, canDraw } = content
    this._detail_stack.set_visible_child_name('info')
    if (character.id !== this._shownId) scrollToTop(this)
    this._shownId = character.id
    this._on_maps.showPlaces(character.id)
    this._preview.setCharacter(character, spriteSet)
    this._draw_button.set_visible(canDraw)
    this._detail_name.set_label(character.name)
    this._detail_player_badge.set_visible(character.isPlayer === true)
    this._advancedEditor.setIsHero(character.isPlayer === true)
    this._detail_subtitle.set_label(characterSubtitle(character, content.entity))
    this._inspector.setCharacter(character)
    this._inspector.setSheets(sheets, character.spriteSetId)
    this._inspector.setAppearanceUsage(appearanceUsage)
    this._matrix.canCarry = canCarry
    this._matrix.setCharacter(character, spriteSet)
  }

  /** Re-offer the appearance choices without touching the rest of the detail. */
  /** Open a matrix cell's "⋯" menu; `false` when that cell has none. */
  popupAnimationMenu(animId: string): boolean {
    return this._matrix.popupCellMenu(animId)
  }

  setSheets(sheets: SpriteSetChoice[], selectedId: string | null): void {
    this._inspector.setSheets(sheets, selectedId)
  }

  /**
   * Populate the "all components" disclosure with a raw entity def.
   * Silent — it must not report back the value it was just given.
   * `registry` is the project's EFFECTIVE component registry, so a
   * component whose game system is off is not offered here either.
   */
  setEntity(def: EntityDefinition, refOptions: ComponentRefOptions, registry?: ComponentSpecRegistry): void {
    this._silentAdvanced = true
    try {
      if (registry) this._advancedEditor.setRegistry(registry)
      this._advancedEditor.setRefOptions(refOptions)
      this._advancedEditor.setEntity(def)
      const sheetId = visualOf(def)?.spriteSetId ?? ''
      this._inspector.setSize(refOptions.pictureSizes, sheetId)
      this._inspector.setPoints(refOptions.figurePoints, sheetId)
    } finally {
      this._silentAdvanced = false
    }
  }

  /** Where the figure on the page stands. */
  get onMaps(): OnMapsGroup {
    return this._on_maps
  }

  setRefOptions(options: ComponentRefOptions): void {
    this._advancedEditor.setRefOptions(options)
  }

  /** Show the action at `place` open; `then` runs once it is on screen. */
  revealAction(place: AskingPlace, then: () => void): void {
    this._advancedEditor.revealAction(place, then)
  }

  get fullView(): boolean {
    return this._fullView ?? false
  }

  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this._advancedEditor.fullView = value
    this._matrix.fullView = value
    this.notify('full-view')
  }
}

GObject.type_ensure(CastDetailPane.$gtype)
