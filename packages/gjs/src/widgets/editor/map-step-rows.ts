import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import {
  type ActionData,
  CAMERA_EASE_DEFAULT_MS,
  type CameraLookTarget,
  isInBounds,
  mapBottom,
  mapLeft,
  mapRight,
  mapTop,
  type MoveRouteTarget,
} from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { comboRow, type RowOption, spinRow, switchRow } from '../common/preference-rows.ts'
import type { ActionPath } from './action-list-path.model.ts'
import { arrivalSummary } from './arrival-summary.ts'
import { type LookAction, setLookTarget, speedChoices, stayChoices, type TimingChoice } from './camera-look.model.ts'
import type { ActionMapQuestion, ComponentRefOptions } from './component-inspector.ts'
import { type DoorTargetState, doorTargetState } from './door-target.model.ts'
import { mapRow } from './map-row.ts'
import { type MoveAction, type MoveProblem, moveProblems, setMoveTarget } from './move-route.model.ts'
import { describeWay } from './move-route-words.ts'
import { type StepHost, warningRow, whoRows } from './step-rows.ts'
import { findThing, isOnAnotherMap } from './thing-picker.model.ts'
import { thingPickerRow } from './thing-picker-row.ts'
import { tilePlace } from './tile-place.ts'
import { walkLineage } from './walk-preview.model.ts'

/** A tile of a map: one that was given room on the left or above has some below 0. */
const TILE_RANGE = { min: -100000, max: 100000, step: 1 }

/** Teleport facing choices — a function so the labels follow the active locale. */
const FACING_OPTIONS = (): RowOption[] => [
  { value: '', label: _('(None)') },
  { value: 'up', label: _('Up') },
  { value: 'down', label: _('Down') },
  { value: 'left', label: _('Left') },
  { value: 'right', label: _('Right') },
]

type TeleportAction = Extract<ActionData, { type: 'teleport' }>

/** What the steps that are answered on a map need besides what every step asks its list. */
export interface MapStepHost extends StepHost {
  /** Where the list sits in the component. */
  readonly path: () => ActionPath
  /** The component's own list. */
  readonly root: () => ActionData[]
  /** The name of a placed thing, `null` for one that is gone. */
  readonly placementLabel: (id: string) => string | null
  /** Close every page of the component: the map to tap on comes next. */
  readonly closePages: () => void
  /** Change fields of the step `id`, if it is still at `index`; the card stays as it is. */
  readonly patch: (list: ActionData[], index: number, id: string, patch: Record<string, unknown>) => void
  /** Store the list. */
  readonly changed: () => void
  /** The walk `id` was edited, so it is the one the map shows. */
  readonly walkChanged: (id: string) => void
  /** The row that opens the steps of the walk `id` as a page. */
  readonly stepsRow: (id: string, title: string, subtitle: string) => Adw.ActionRow
}

/** Where a teleport step leads, among the maps there are. */
export function teleportState(action: TeleportAction, { maps }: ComponentRefOptions): DoorTargetState {
  return doorTargetState(action, new Map(maps?.map(({ value, label }) => [value, label])))
}

/**
 * The cards of the steps that are answered by a tap on a map: teleport, look
 * and walk. It knows the row each of them asks from, so the list can put the
 * focus back there.
 */
export class MapStepRows {
  private readonly _rows = new Map<string, Gtk.Widget>()

  constructor(private readonly _host: MapStepHost) {}

  /** The row that asks for the map in the card of `actionId`. */
  rowOf(actionId: string): Gtk.Widget | undefined {
    return this._rows.get(actionId)
  }

  /** All cards are drawn again. */
  clear(): void {
    this._rows.clear()
  }

  /**
   * "Teleport": where to, asked the way a door asks it, with the numbers
   * behind the tap in Full view. A host that has no map to tap on gets a
   * list of maps and the numbers.
   */
  teleport(list: ActionData[], index: number, patch: (fields: Record<string, unknown>) => void): Adw.PreferencesRow[] {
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
    if (!this._host.refOptions().askOnMap) {
      const map = comboRow(_('Goes to'), this._mapOptions(), action.targetMapId, (v) => patch({ targetMapId: v }))
      return [map, ...tileRows(), facing]
    }

    const goesTo = this._mapRow(_('Goes to'), action.id, () => ({
      kind: 'arrival',
      targetMapId: held().targetMapId || null,
    }))
    if (teleportState(action, this._host.refOptions()).kind === 'broken') {
      goesTo.add_suffix(new Gtk.Image({ iconName: 'dialog-warning-symbolic', cssClasses: ['warning'] }))
    }
    showTarget = () => goesTo.set_subtitle(arrivalSummary(teleportState(held(), this._host.refOptions())).summary)
    showTarget()
    return [goesTo, ...(this._host.fullView() && action.targetMapId ? tileRows() : []), facing]
  }

  /**
   * "Look at something": what, and for a thing or a place which one, how fast
   * the camera travels and how long the list waits there.
   */
  look(list: ActionData[], index: number, afterEdit: () => void): Adw.PreferencesRow[] {
    const action = list[index] as LookAction
    const targets: { value: CameraLookTarget; label: string }[] = [
      { value: 'placement', label: _('A thing') },
      { value: 'tile', label: _('A place on the map') },
      { value: 'player', label: _('Back to the player') },
    ]
    // A short title: the choices need the width on a phone.
    const what = comboRow(_('Target'), targets, action.target, (value) =>
      this._host.replaceLater(action.id, (held) => setLookTarget(held as LookAction, value as CameraLookTarget)),
    )
    const rows: Adw.PreferencesRow[] = [what]
    if (action.target === 'placement') rows.push(...this._lookThingRows(action))
    if (action.target === 'tile') rows.push(...this._lookTileRows(list, index, afterEdit))

    const speed = speedChoices(action.easeMs)
    const speedLabels = {
      jump: _('Jump'),
      quick: _('Quick'),
      gentle: _('Gentle'),
      other: (action.easeMs ?? CAMERA_EASE_DEFAULT_MS) === CAMERA_EASE_DEFAULT_MS ? _('Normal') : _('Its own speed'),
    }
    rows.push(
      this._timingRow(_('How fast it moves'), speed, speedLabels, (easeMs) =>
        this._host.patch(list, index, action.id, { easeMs }),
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
        this._host.patch(list, index, action.id, { holdMs }),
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

  private _lookThingRows(action: LookAction): Adw.PreferencesRow[] {
    const current = action.targetPlacementId ?? ''
    const picker = thingPickerRow(
      this._host.refOptions(),
      _('Thing'),
      current,
      (picked) => this._host.replaceLater(action.id, (held) => ({ ...held, targetPlacementId: picked }) as ActionData),
      `${action.id}/thing`,
    ).row
    const { placements = [], currentMap } = this._host.refOptions()
    if (current && !findThing(placements, current)) {
      return [picker, warningRow(_('The game skips this step. Pick another thing.'))]
    }
    if (isOnAnotherMap(placements, current, currentMap?.id)) {
      return [picker, warningRow(_('This thing is on another map. The game skips this step here.'))]
    }
    return [picker]
  }

  /**
   * A place, tapped on the map; its two numbers, bounded by the map where it is
   * known, in Full view and where there is no map to tap on.
   */
  private _lookTileRows(list: ActionData[], index: number, afterEdit: () => void): Adw.PreferencesRow[] {
    const action = list[index] as LookAction
    const map = this._host.refOptions().currentMap
    // A value the file holds outside the map is shown as it is, not clamped.
    const spin = (title: string, key: 'tileX' | 'tileY', first: number | undefined, end: number | undefined) => {
      const value = action[key] ?? 0
      const min = first === undefined ? TILE_RANGE.min : Math.min(first, value)
      const max = end === undefined ? TILE_RANGE.max : Math.max(end - 1, value)
      return spinRow(title, value, { ...TILE_RANGE, min, max }, (next) => {
        const held = list[index] as LookAction | undefined
        this._host.patch(list, index, action.id, { tileX: held?.tileX ?? 0, tileY: held?.tileY ?? 0, [key]: next })
        afterEdit()
      })
    }
    const { tileX = 0, tileY = 0 } = action
    const rows: Adw.PreferencesRow[] = []
    const canAsk = this._host.refOptions().askOnMap !== undefined
    if (canAsk) {
      const where = this._mapRow(_('Where on the map'), action.id, () => ({ kind: 'look' }))
      where.set_subtitle(tilePlace(tileX, tileY, map))
      rows.push(where)
    }
    if (!canAsk || this._host.fullView()) {
      rows.push(
        spin(map?.origin ? _('Tile X') : _('Tiles from the left'), 'tileX', map && mapLeft(map), map && mapRight(map)),
        spin(map?.origin ? _('Tile Y') : _('Tiles from the top'), 'tileY', map && mapTop(map), map && mapBottom(map)),
      )
    }
    if (map && !isInBounds(map, tileX, tileY)) {
      rows.push(warningRow(_('This place is outside the map. The game skips this step here.')))
    }
    return rows
  }

  /**
   * "Make someone walk": who, the way (a page of its own) and the two
   * switches. A switch writes its field only when the author flips it.
   */
  walk(list: ActionData[], index: number): Adw.PreferencesRow[] {
    const action = list[index] as MoveAction
    const targets: { value: MoveRouteTarget; label: string }[] = [
      { value: 'this', label: _('This thing') },
      { value: 'player', label: _('The player') },
      { value: 'placement', label: _('Another thing') },
    ]
    const rows = whoRows(this._host, action, {
      title: _('Who walks'),
      targets,
      set: (held, target) => setMoveTarget(held, target),
    })

    const problems = moveProblems(action, this._host.facts())
    const warnings: Record<MoveProblem, string> = {
      removed: _('Pick another thing, or the game skips this walk.'),
      'other-map': _('Pick a thing on this map, or the game skips this walk here.'),
      'thing-cannot-walk': _('Give this thing “Movement” or pick another one: it cannot walk.'),
      'self-cannot-walk': _('Give this thing “Movement” or choose another walker: it cannot walk.'),
      'no-steps': _('Open “The way” and add a step, or nobody moves.'),
    }
    const warningRows = (wanted: (problem: MoveProblem) => boolean) =>
      problems.filter(wanted).map((problem) => warningRow(warnings[problem]))
    rows.push(...warningRows((problem) => problem !== 'no-steps'))

    const canDraw = this._host.refOptions().askOnMap !== undefined
    if (canDraw) {
      const way = this._mapRow(_('The way'), action.id, () => this._wayQuestion(action.id))
      way.set_subtitle(describeWay(action.steps))
      rows.push(way)
    }
    const steps = canDraw
      ? { title: _('Step by step'), subtitle: _('Also to turn and to wait') }
      : { title: _('The way'), subtitle: describeWay(action.steps) }
    rows.push(
      this._host.stepsRow(action.id, steps.title, steps.subtitle),
      ...warningRows((problem) => problem === 'no-steps'),
    )
    // A switch changes no other row, so nothing is drawn again.
    const store = (patch: Partial<MoveAction>) => {
      this._host.patch(list, index, action.id, patch)
      this._host.walkChanged(action.id)
      this._host.changed()
    }
    rows.push(
      switchRow(_('Wait until the walk is over'), action.wait ?? true, (wait) => store({ wait })),
      switchRow(_('Walk through walls'), action.throughWalls ?? false, (throughWalls) => store({ throughWalls })),
    )
    return rows
  }

  private _wayQuestion(actionId: string): ActionMapQuestion | null {
    const lineage = walkLineage(this._host.root(), actionId)
    const walk = lineage?.walks.at(-1)
    if (!lineage || !walk) return null
    const named =
      walk.target === 'this' ? this._host.thingName() : this._host.placementLabel(walk.targetPlacementId ?? '')
    // Translators: goes into "Click where %s walks next."
    return { kind: 'way', ...lineage, who: (walk.target === 'player' ? _('the player') : named) || null }
  }

  /** A row whose answer is tapped on a map: one way in and out, whatever is asked. */
  private _mapRow(title: string, actionId: string, question: () => ActionMapQuestion | null): Adw.ActionRow {
    const row = mapRow(title, () => {
      const asked = question()
      if (!asked) return
      this._host.refOptions().askOnMap?.({
        place: { path: this._host.path(), action: actionId },
        question: asked,
        leave: () => this._host.closePages(),
      })
    })
    this._rows.set(actionId, row)
    return row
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
      this._host.changed()
    })
  }

  private _mapOptions(): RowOption[] {
    return [{ value: '', label: _('Not chosen yet') }, ...(this._host.refOptions().maps ?? [])]
  }
}
