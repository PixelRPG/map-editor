import {
  type ComponentData,
  type ComponentSpec,
  type FieldDescriptor,
  type FieldOption,
  hasOtherLabel,
  N_,
  simpleViewFields,
} from '@pixelrpg/engine'
import { millisecondsOf, secondsDigits, secondsOf } from '../common/seconds.ts'

/**
 * Which Adwaita row renders a field — the REDESIGN § 4.4 mapping, named
 * after the decision rather than the widget class so the switch that
 * builds the row has nothing left to decide.
 */
export type RowKind =
  | 'switch'
  | 'spin'
  | 'toggle-group'
  | 'combo'
  | 'entry'
  | 'text'
  | 'text-list'
  | 'reference'
  | 'animation'
  | 'item'
  | 'sound'
  | 'json'

/**
 * Above this many choices even pictures get an `Adw.ComboRow` instead of an
 * inline `Adw.ToggleGroup`.
 */
export const TOGGLE_GROUP_MAX_OPTIONS = 4

/** Fallback upper bound for a numeric field whose spec names no `max`. */
export const SPIN_UPPER_DEFAULT = 100000

/**
 * The row kind for one field, given how many choices its options list
 * actually resolved to (the engine can't know a project's maps, so the
 * host counts them).
 *
 * Only choices with a picture are segments: words cut to "Sta…" and "D…" in
 * the sidebar and on a phone, so those are a combo row, which shows the chosen
 * one in full.
 *
 * `optionCount` only decides between toggle group and combo; a reference
 * field is a reference row however many targets exist, because its job is
 * to show a thumbnail and open a picker, not to list values inline.
 */
export function rowKindFor(field: FieldDescriptor, optionCount: number): RowKind {
  switch (field.input) {
    case 'bool':
      return 'switch'
    case 'int':
    case 'float':
      return 'spin'
    case 'map-ref':
    case 'appearance-ref':
    case 'sprite-ref':
      return 'reference'
    case 'animation-ref':
      return 'animation'
    case 'item':
      return 'item'
    case 'sound':
      return 'sound'
    case 'json':
      return 'json'
    case 'localized-text':
      return 'text'
    case 'localized-text-list':
      return 'text-list'
    case 'select':
    case 'facing':
      return optionCount > 0 && optionCount <= TOGGLE_GROUP_MAX_OPTIONS && field.options?.every((o) => o.icon)
        ? 'toggle-group'
        : 'combo'
    default:
      return 'entry'
  }
}

/** The `Gtk.Adjustment` + digits a numeric field's `Adw.SpinRow` needs. */
export interface SpinGeometry {
  lower: number
  upper: number
  step: number
  digits: number
}

/** Whether the row shows seconds where the data has milliseconds. */
export const isTime = (field: FieldDescriptor): boolean => field.unit === 'milliseconds'

/** Bounds, step and decimal places for a numeric field, as its row shows them. */
export function spinGeometryFor(field: FieldDescriptor): SpinGeometry {
  const isInt = field.input === 'int'
  if (isTime(field)) {
    return {
      lower: secondsOf(field.min ?? 0),
      upper: secondsOf(field.max ?? SPIN_UPPER_DEFAULT),
      step: secondsOf(field.step ?? 100),
      digits: secondsDigits(0),
    }
  }
  return {
    lower: field.min ?? 0,
    upper: field.max ?? SPIN_UPPER_DEFAULT,
    step: field.step ?? (isInt ? 1 : 0.5),
    digits: isInt ? 0 : 2,
  }
}

/**
 * What a numeric row should display for `value`, clamped into the field's
 * bounds and rounded for an `int`.
 *
 * An absent or non-numeric value falls back to the field's `default`, NOT
 * to its `min`: a `min: 0, default: 64` speed showed a flat 0 for every
 * entity that had never been edited, which reads as "this entity cannot
 * move" rather than "this field is untouched".
 */
export function spinValueFor(field: FieldDescriptor, value: unknown): number {
  const lower = field.min ?? 0
  const fallback = typeof field.default === 'number' ? field.default : lower
  const raw = typeof value === 'number' && Number.isFinite(value) ? value : fallback
  const clamped = Math.min(Math.max(raw, lower), field.max ?? SPIN_UPPER_DEFAULT)
  const stored = field.input === 'int' ? Math.round(clamped) : clamped
  return isTime(field) ? secondsOf(stored) : stored
}

/** What the data gets for the number `shown` in the row. */
export function storedNumber(field: FieldDescriptor, shown: number): number {
  if (isTime(field)) return millisecondsOf(shown)
  return field.input === 'int' ? Math.round(shown) : shown
}

/** What a switch should show for `value`; like {@link spinValueFor}, an absent one is the field's `default`. */
export function switchValueFor(field: FieldDescriptor, value: unknown): boolean {
  return typeof value === 'boolean' ? value : field.default === true
}

/** The edited row's current value, keyed by its field. */
export interface EditedFieldValue {
  key: string
  value: unknown
}

/**
 * Re-assemble a component's data from the last payload the host set
 * (`base`) and the one row that was edited. GTK-free so the
 * {@link ComponentInspector}'s one piece of data logic is unit-testable.
 *
 * Only the edited field is written. A field no row shows — because a view
 * tier filtered it out, or the spec does not describe it — keeps the value
 * the host set; a row nobody touched may be showing a default the data
 * does not hold, and writing that would change the file behind the
 * author's back.
 *
 * A row reporting `undefined` (an emptied text entry, an unset "(None)"
 * reference) removes its key, so clearing a field still clears it.
 */
export function overlayEditedField(
  type: string,
  base: ComponentData | null,
  { key, value }: EditedFieldValue,
): ComponentData {
  const data: ComponentData = { ...(base ?? {}), type }
  if (value === undefined) delete data[key]
  else data[key] = value
  return data
}

/**
 * The descriptors one tier renders for a component: all of them in Full
 * view, the basic non-`json` ones in Simple view, minus `hiddenKeys` — the
 * fields a host edits through a friendlier control of its own, so one
 * field never has two controls.
 */
export function renderedFieldsOf(
  spec: Pick<ComponentSpec, 'fields'>,
  fullView: boolean,
  hiddenKeys: readonly string[] = [],
): readonly FieldDescriptor[] {
  const tier = fullView ? spec.fields : simpleViewFields(spec).filter((field) => field.input !== 'json')
  return hiddenKeys.length === 0 ? tier : tier.filter((field) => !hiddenKeys.includes(field.key))
}

/** The fields of a component that do nothing for a thing with the components `present`. */
export function unusedKeysOf(
  spec: Pick<ComponentSpec, 'fields'> | undefined,
  present: readonly string[],
): readonly string[] {
  const unused = (spec?.fields ?? []).filter(({ unusedBeside }) => unusedBeside && present.includes(unusedBeside))
  return unused.map(({ key }) => key)
}

/**
 * The choices a `select` field shows for a thing that has the components
 * `present`. A choice that needs one it lacks is left out, unless it is the
 * one that is set: that one stays, and so does one this version does not know.
 */
export function offeredOptions(
  field: Pick<FieldDescriptor, 'options'>,
  value: unknown,
  present: readonly string[],
): FieldOption[] {
  const offered = (field.options ?? []).filter(
    (option) => option.value === value || !option.needs || present.includes(option.needs),
  )
  const isNewer = typeof value === 'string' && value !== '' && !offered.some((option) => option.value === value)
  return isNewer ? [...offered, { value, label: N_('From a newer version') }] : offered
}

/** The label of `field` while its component holds `data` (a msgid). */
export function fieldLabel(field: Pick<FieldDescriptor, 'label' | 'labelIf'>, data: ComponentData | null): string {
  return (hasOtherLabel(field, data) && field.labelIf?.label) || field.label
}

/** Whether a row of `field` has something to say in this view while its component holds `data`. */
export function showsField(field: FieldDescriptor, data: ComponentData | null, fullView: boolean): boolean {
  return fullView || !field.labelIf?.elseHidden || hasOtherLabel(field, data)
}

/** `after`, in which somebody picked a choice of `field`, with what comes with that choice instead of what came with the last one. */
export function withChoiceSets(
  field: FieldDescriptor,
  before: ComponentData | null,
  after: ComponentData,
): ComponentData {
  const setsOf = (data: ComponentData | null) => field.options?.find(({ value }) => value === data?.[field.key])?.sets
  const last = setsOf(before)
  const next = setsOf(after)
  if (last === next) return after
  const data: ComponentData = { ...after }
  for (const [key, value] of Object.entries(last ?? {})) if (data[key] === value) delete data[key]
  return { ...data, ...next }
}

/**
 * `after`, in which `field` was edited, with the field that goes along with it.
 * That one stays only where somebody gave it a value of its own.
 */
export function withPartner(field: FieldDescriptor, before: ComponentData | null, after: ComponentData): ComponentData {
  const { key, partner } = field
  if (!partner || before?.[key] === after[key]) return after
  const own = before?.[partner]
  return own === undefined || own === before?.[key] ? { ...after, [partner]: after[key] } : after
}

/**
 * What the text of a JSON row stands for. Half-typed JSON stands for the last
 * good value (`ok: false`), so that typing never takes away what was saved.
 */
export function readJson(text: string, last: unknown): { value: unknown; ok: boolean } {
  if (!text.trim()) return { value: undefined, ok: true }
  try {
    return { value: JSON.parse(text), ok: true }
  } catch {
    return { value: last, ok: false }
  }
}
