import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { type ComponentSpecRegistry, type EntityDefinition, renamedThing } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { SignalScope } from '../../utils/signal-scope.ts'
import { finishTyping, ProjectField } from '../common/project-field.ts'
import type { AskingPlace } from './action-list-path.model.ts'
import type { ArrivalSummary } from './arrival-summary.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { fieldsOfGoesTo, isUnseenWay } from './door-target.model.ts'
import { EntityComponentsEditor } from './entity-components-editor.ts'
import { tilePlace } from './tile-place.ts'

import Template from './selected-page.blp'

/** What the next click on the map is for: a place for the thing `name`, or for the hero to arrive. */
export type MapAsk =
  | { readonly kind: 'place'; readonly name: string }
  | { readonly kind: 'arrival' | 'look' | 'way' | 'marked' }

/**
 * The placement this page edits, fed into {@link SelectedPage.setPlacement}.
 *
 * Everything here is plain data the host computed: the page neither
 * reaches into the map nor resolves a definition, so the strings stay
 * translatable at the host and the page stays testable by eye.
 */
export interface SelectedPlacementDescriptor {
  /** Placement id (unique within the map) — the id every signal carries. */
  placementId: string
  /** Library definition id, or `null` for an inline definition. */
  defId: string | null
  /**
   * What KIND of thing this is: the base definition's name for a
   * library-backed placement, a generic label for an inline one.
   */
  kind: string
  tileX: number
  tileY: number
  /** The layer's display name — not its id; the user never typed an id. */
  layerName: string
  /** The thing's sprite, or `null` when its sprite set failed to load. */
  paintable: Gdk.Paintable | null
  /**
   * The definition as it currently resolves — base **with** this
   * placement's overrides merged in. This is what the user sees and
   * edits; the host diffs the result back into overrides.
   */
  definition: EntityDefinition
  /**
   * Component types the BASE definition carries. They render but cannot
   * be removed: the override model replaces wholesale per `type` and has
   * no tombstone, so "removing" one would only let the library's value
   * show through again.
   */
  baseComponentTypes: readonly string[]
  /**
   * Where this door leads, or `null` when the placement is not a door —
   * a required field rather than a second setter, so a host that forgets
   * it fails to compile instead of showing a stale destination from
   * whatever was selected before.
   */
  doorTarget: ArrivalSummary | null
  /** The stops of its round as a sentence — "4 stops", "No stops yet" — or `null` when it walks none. */
  round: string | null
}

/**
 * Typed view of the signals {@link SelectedPage} registers, layered on the
 * parent's own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface SelectedPageSignals extends Adw.Bin.SignalSignatures {
  'object-open-requested': (defId: string) => void
  'object-remove-requested': (placementId: string) => void
  'object-duplicate-requested': (placementId: string) => void
  'overrides-changed': (placementId: string, entityJson: string) => void
  'door-target-requested': (placementId: string) => void
  'round-draw-requested': (placementId: string) => void
  'walk-preview-changed': (placementId: string, walksJson: string) => void
}

/**
 * The editor's "Selected" page — the properties of the one placement
 * tapped on the canvas: sprite, name, kind, position, "Goes to" when the
 * thing is a door, "Draw its round" when it walks one, "Edit in Library", then the generated component groups for *this placement's overrides*,
 * then Duplicate and Delete.
 *
 * With nothing selected it shows its empty state (and the host makes the
 * switcher item insensitive). Scene-wide metadata used to live here and
 * does not any more — a map's name, music and size belong to the map,
 * not to a selection, and get their own dialog (REDESIGN § 5.4).
 *
 * Edits leave as `overrides-changed::<placementId, entityJson>` carrying
 * the WHOLE edited definition; the host diffs it against the base to
 * produce the per-instance overrides. Words count when they are finished, see
 * {@link ProjectField}: a character each would be one undo entry and one
 * collaboration op each.
 */
export class SelectedPage extends Adw.Bin {
  declare _stack: Gtk.Stack
  declare _empty_page: Adw.StatusPage
  declare _sprite_image: Gtk.Image
  declare _name_row: Adw.EntryRow
  declare _kind_row: Adw.ActionRow
  declare _position_row: Adw.ActionRow
  declare _door_row: Adw.ActionRow
  declare _door_warning: Gtk.Image
  declare _unseen_row: Adw.ActionRow
  declare _round_row: Adw.ActionRow
  declare _library_row: Adw.ActionRow
  declare _components_slot: Adw.Bin
  declare _duplicate_row: Adw.ButtonRow
  declare _delete_row: Adw.ButtonRow

  private readonly _name: ProjectField
  private _map: ComponentRefOptions['currentMap']
  private _placement: SelectedPlacementDescriptor | null = null
  /** The thing the page was scrolled in last; the same one is found as it was left. */
  private _readId: string | null = null
  private _isAtTopWanted = false
  private _runtimeStates: Readonly<Record<string, string | null>> | null = null
  /**
   * The definition as edited so far — the single source of truth for
   * what leaves this page. The name row and the components editor each
   * write only their own part of it, then the whole thing is emitted.
   */
  private _edited: EntityDefinition | null = null
  private _editor = new EntityComponentsEditor()
  /** The components editor's last `walk-preview-changed`. */
  private _walks = ''
  private _fullView = true
  private _signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgSelectedPage',
        Template,
        InternalChildren: [
          'stack',
          'empty_page',
          'name_row',
          'sprite_image',
          'kind_row',
          'position_row',
          'door_row',
          'door_warning',
          'unseen_row',
          'round_row',
          'library_row',
          'components_slot',
          'duplicate_row',
          'delete_row',
        ],
        Properties: {
          'full-view': GObject.ParamSpec.boolean(
            'full-view',
            'Full View',
            'Whether the advanced UI tier is on',
            GObject.ParamFlags.READWRITE,
            true,
          ),
        },
        Signals: {
          // "Edit in Library" on the selected placement (defId).
          'object-open-requested': { param_types: [GObject.TYPE_STRING] },
          // Delete (placementId).
          'object-remove-requested': { param_types: [GObject.TYPE_STRING] },
          // Duplicate (placementId).
          'object-duplicate-requested': { param_types: [GObject.TYPE_STRING] },
          // "Goes to" on a door (placementId) — the host owns the
          // picker, the pick mode and the door back.
          'door-target-requested': { param_types: [GObject.TYPE_STRING] },
          // "Draw its round" (placementId) — the taps are the engine's.
          'round-draw-requested': { param_types: [GObject.TYPE_STRING] },
          // Placement id + the whole edited definition as JSON. The id
          // guards a late emit from a placement that is no longer shown.
          'overrides-changed': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
          // Placement id + the walks to show the way of, as JSON; `''` for none.
          'walk-preview-changed': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
        },
      },
      SelectedPage,
    )
  }

  declare connect: GObject.SignalMethods<this, SelectedPageSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, SelectedPageSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, SelectedPageSignals>['emit']

  constructor() {
    super()
    this._editor.fullView = this._fullView
    this._components_slot.set_child(this._editor)
    this.setMapAsk(null)
    // Not in the map/unmap scope: the page is unmapped before its children,
    // and their "nothing is shown any more" has to get out.
    this._editor.connect('walk-preview-changed', (_e: EntityComponentsEditor, walks: string) => {
      this._walks = walks
      this._emitWalks()
    })
    // The same for the words in a field, which it stores as it goes.
    this._editor.connect('entity-changed', (_e: EntityComponentsEditor, json: string) => this._onEntityChanged(json))
    this._name = new ProjectField(this._name_row, { isName: true, write: (name) => this._applyName(name) })
  }

  private _emitWalks(): void {
    this.emit('walk-preview-changed', this._placement?.placementId ?? '', this._walks)
  }

  get fullView(): boolean {
    return this._fullView
  }

  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this.notify('full-view')
    this._editor.fullView = value
    this._hideSaidFields()
  }

  /** Which component types this project may edit — the project's effective registry. */
  setComponentRegistry(registry: ComponentSpecRegistry): void {
    this._editor.setRegistry(registry)
  }

  /** Project-scoped picker options for the `*-ref` component fields. */
  setRefOptions(options: ComponentRefOptions): void {
    this._editor.setRefOptions(options)
    this._map = options.currentMap
    this._sayPlace()
  }

  private _sayPlace(): void {
    if (!this._placement) return
    const { tileX, tileY, layerName } = this._placement
    this._position_row.set_subtitle(`${tilePlace(tileX, tileY, this._map)} · ${layerName}`)
  }

  /** Show the action at `place` of the selected thing open; `done` runs after that. */
  revealAction(place: AskingPlace, done?: () => void): void {
    this._editor.revealAction(place, done)
  }

  /**
   * Reflect a running game's resolved states on the state cards. `null`
   * (no run) shows no badge; otherwise `states` maps placement id to the
   * state the engine resolved (`null` = base).
   */
  setRuntimeStates(states: Readonly<Record<string, string | null>> | null): void {
    this._runtimeStates = states
    this._applyRuntimeState()
  }

  /** The snapshot is kept: a thing selected between two flag events still needs its badge. */
  private _applyRuntimeState(): void {
    const states = this._runtimeStates
    const id = this._placement?.placementId
    this._editor.setActiveState(states && id && id in states ? states[id] : undefined)
  }

  /** Say in the empty state what the map waits for; `null` = nothing, a click picks a thing. */
  setMapAsk(ask: MapAsk | null): void {
    const [title, description] = wordsFor(ask)
    this._empty_page.set_title(title)
    this._empty_page.set_description(GLib.markup_escape_text(description, -1))
  }

  /** The name of what the shown thing is one of; it may be renamed while it is shown. */
  set kind(name: string) {
    this._kind_row.set_subtitle(name)
  }

  /** Another thing begins with its name. In the sheet the scroller may still hold another page, which stays where it is. */
  private _beginAtTop(): void {
    this._isAtTopWanted = !this.get_mapped()
    if (!this._isAtTopWanted) this.showTop()
  }

  /** Begin with the name of the thing. At once: whoever leads to a row further down scrolls after that. */
  showTop(): void {
    const viewport = this.get_ancestor(Gtk.Viewport.$gtype) as Gtk.Viewport | null
    viewport?.vadjustment?.set_value(0)
  }

  /**
   * Show one placement, or the empty state for `null`. Driven by the
   * host from the engine's `PLACEMENT_SELECTED` event and after every
   * edit that changes what a placement is.
   */
  setPlacement(desc: SelectedPlacementDescriptor | null): void {
    // Words typed for the thing shown until now are stored for that one.
    const isOther = desc?.placementId !== this._placement?.placementId
    if (isOther) finishTyping(this)
    this._placement = desc
    // A copy: the descriptor's definition belongs to the caller's
    // resolve, and this page mutates its own as the user edits.
    this._edited = desc ? (JSON.parse(JSON.stringify(desc.definition)) as EntityDefinition) : null
    this._stack.set_visible_child_name(desc ? 'placement' : 'empty')
    if (!desc) {
      this._emitWalks()
      return
    }
    if (desc.placementId !== this._readId) this._beginAtTop()
    this._readId = desc.placementId
    this.setPaintable(desc.paintable)
    if (isOther) this._name.reset(desc.definition.name)
    else this._name.show(desc.definition.name)
    this.kind = desc.kind
    this._kind_row.set_visible(desc.defId !== null)
    this._sayPlace()
    this._door_row.set_visible(!!desc.doorTarget)
    this._door_row.set_subtitle(desc.doorTarget?.summary ?? '')
    this._door_warning.set_visible(desc.doorTarget?.broken === true)
    this._unseen_row.set_visible(isUnseenWay(desc.definition.components))
    this.setRound(desc.round)
    // Nothing to open for an inline definition: it has no library entry.
    this._library_row.set_visible(!!desc.defId)
    this._editor.setNonRemovableTypes(desc.baseComponentTypes)
    this._editor.setStatesFixed(desc.defId !== null)
    this._hideSaidFields()
    this._editor.setEntity(desc.definition)
    this._applyRuntimeState()
    // Two placements of one thing list the same walks: the owner still changed.
    this._emitWalks()
  }

  /** Leave out what another row of the page says, or what does nothing. */
  private _hideSaidFields(): void {
    if (!this._placement) return
    const { baseComponentTypes } = this._placement
    // An enemy does what its own behaviour says; the one of its route says nothing.
    const isEnemy = this._edited?.components.some((c) => c.type === 'hostile')
    const ofRoute = isEnemy ? ['npc-route.behavior'] : []
    this._editor.setHiddenFields([...ofRoute, ...fieldsOfGoesTo(baseComponentTypes, this._fullView)])
  }

  /** What the page shows. */
  get placement(): SelectedPlacementDescriptor | null {
    return this._placement
  }

  /** What the thing is called now; `placement` has the name it was shown with. */
  get nameNow(): string {
    return this._edited?.name ?? ''
  }

  /** The picture beside the name; an edit on this page changes it without a re-read of the whole page. */
  setPaintable(paintable: SelectedPlacementDescriptor['paintable']): void {
    this._sprite_image.set_from_paintable(paintable)
    this._sprite_image.set_visible(!!paintable)
  }

  /** The row about the round; an edit on this page may start or end one. */
  setRound(round: SelectedPlacementDescriptor['round']): void {
    this._round_row.set_visible(round !== null)
    this._round_row.set_subtitle(round ?? '')
  }

  vfunc_map(): void {
    super.vfunc_map()
    if (this._isAtTopWanted) this.showTop()
    this._isAtTopWanted = false
    // The honesty row at the foot of the components editor: flipping the
    // app-wide tier is the window's job, not this page's.
    this._signals.connect(this._editor, 'show-more-requested', () => {
      this.activate_action('win.show-full-view', null)
    })
    this._signals.connect(this._door_row, 'activated', () => {
      if (this._placement) this.emit('door-target-requested', this._placement.placementId)
    })
    this._signals.connect(this._round_row, 'activated', () => {
      if (this._placement) this.emit('round-draw-requested', this._placement.placementId)
    })
    this._signals.connect(this._library_row, 'activated', () => {
      if (this._placement?.defId) this.emit('object-open-requested', this._placement.defId)
    })
    this._signals.connect(this._duplicate_row, 'activated', () => {
      if (this._placement) this.emit('object-duplicate-requested', this._placement.placementId)
    })
    this._signals.connect(this._delete_row, 'activated', () => {
      if (this._placement) this.emit('object-remove-requested', this._placement.placementId)
    })
  }

  vfunc_unmap(): void {
    // While somebody still listens.
    finishTyping(this)
    this._signals.disconnectAll()
    super.vfunc_unmap()
  }

  /**
   * The name row committed. The editor carries the name too (it emits
   * whole definitions), so it is re-seeded rather than left to echo the
   * old one back on the next component edit.
   */
  private _applyName(name: string): void {
    if (!this._placement || !this._edited) return
    this._edited = renamedThing(this._edited, name)
    this._editor.setEntity(this._edited)
    this.emit('overrides-changed', this._placement.placementId, JSON.stringify(this._edited))
  }

  /** A component was edited, added or removed — the editor hands back the whole definition. */
  private _onEntityChanged(json: string): void {
    if (!this._placement) return
    let edited: EntityDefinition
    try {
      edited = JSON.parse(json) as EntityDefinition
    } catch {
      return
    }
    this._edited = edited
    this._hideSaidFields()
    this._unseen_row.set_visible(isUnseenWay(edited.components))
    this.emit('overrides-changed', this._placement.placementId, json)
  }
}

function wordsFor(ask: MapAsk | null): [title: string, description: string] {
  switch (ask?.kind) {
    case 'place':
      return [_('Where should it go?'), _('Click or tap the map to put “%s” there.').replace('%s', () => ask.name)]
    case 'arrival':
      return [_('Where does the hero arrive?'), _('Click or tap that place on the map.')]
    case 'look':
      return [_('Where does the camera look?'), _('Click or tap that place on the map.')]
    case 'way':
      return [_('Where does the walk go?'), _('Click or tap one place after the other on the map.')]
    case 'marked':
      // Translators: a house or a tree on the map was tapped and has a frame now.
      return [_('A picture is selected'), _('Drag it to move it.')]
    default:
      return [_('Nothing selected'), _('Click or tap a thing on the map to edit it here.')]
  }
}

GObject.type_ensure(SelectedPage.$gtype)
