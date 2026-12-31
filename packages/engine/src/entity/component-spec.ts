import type { Component, Entity } from 'excalibur'
import type { ComponentData } from '../types/data/EntityDefinition.ts'
import type { SlotId } from '../types/data/slots.ts'

/**
 * Component spec — the engine-side description of one component type:
 * how to validate + edit its data (`fields`), how to instantiate it at
 * spawn (`build`), and how the editor presents it (`editor`).
 *
 * Specs are collected into `BUILT_IN_COMPONENT_SPECS` (registry.ts) by
 * barrel discovery, and each one names its owning game system
 * (`system`) — see `docs/concepts/game-systems.md`.
 * Mirrors the `BUILT_IN_COMMANDS` discipline: an `EntityDefinition`
 * referencing an unregistered component `type` fails validation loudly
 * (no silent-skip), and the registry is open — the future code editor
 * registers user specs the same way (spread on top).
 *
 * See `docs/concepts/entity-and-appearance-model.md`.
 */

/**
 * Input kind for one editable field. Maps 1:1 onto an Adwaita row in the
 * generated inspector (text → EntryRow, int/float → SpinRow, bool →
 * SwitchRow, select/facing/*-ref → ComboRow, item → the project's item picker, json → EntryRow + parse
 * guard). `localized-text` is one authored text (`LocalizedText`) and
 * `localized-text-list` an ordered list of them. The `*-ref` kinds are pickers the editor feeds with
 * project-scoped options (`animation-ref`: an animation of the pictures the same component names; the engine can't know the project's maps /
 * appearances); the engine validates them as plain strings.
 */
export type FieldInput =
  | 'text'
  | 'int'
  | 'float'
  | 'bool'
  | 'select'
  | 'map-ref'
  | 'appearance-ref'
  | 'sprite-ref'
  | 'animation-ref'
  | 'item'
  | 'sound'
  | 'facing'
  | 'localized-text'
  | 'localized-text-list'
  | 'json'

/**
 * What a number field counts. The stored number stays in this unit; the editor
 * shows `milliseconds` in seconds, for whoever reads or types them.
 */
export type FieldUnit = 'milliseconds' | 'tiles' | 'tiles-per-second' | 'share' | 'count'

/** One choice for a `select` field. */
export interface FieldOption {
  value: string
  label: string
  /** Symbolic icon drawn on the choice (a toggle segment), beside its label. */
  icon?: string
  /**
   * A component the same thing must have for this choice to be offered. One
   * that is chosen already stays, and is shown, without it.
   */
  needs?: string
  /** What else is set when somebody picks this choice; picking another one takes it away again. */
  sets?: Readonly<Record<string, unknown>>
}

/**
 * One editable field of a component's data — the single source for both
 * validation (entity/validate.ts) and the generated inspector UI.
 */
export interface FieldDescriptor {
  /** Flat key into the {@link ComponentData}. */
  key: string
  /** Display label (a gettext msgid; the widget translates it). */
  label: string
  input: FieldInput
  /** Validation rejects missing/empty when true. */
  required?: boolean
  /**
   * Progressive-disclosure tier: `true` = surfaced by default (the
   * friendly inspector + templates), `false`/absent = behind "all
   * components".
   */
  basic?: boolean
  default?: unknown
  /** Numeric bounds (int/float). */
  min?: number
  max?: number
  step?: number
  /** Every number field (int/float) says what it counts; `entity/registry.spec.ts` holds it. */
  unit?: FieldUnit
  /** For an `item`: only things for this place on somebody are offered. */
  slot?: SlotId
  /** Choices for a `select` field. */
  options?: readonly FieldOption[]
  /**
   * Another field of the same component that is meant along with this one: it
   * takes the same value while both are equal, or while it has none.
   */
  partner?: string
  /**
   * A `select` that may hold a choice of a newer version: it is kept, does
   * nothing here and is a warning, where another field would be an error and
   * the project would not open.
   */
  keepsUnknown?: boolean
  /**
   * The name of somebody: without a value a person speaks under their own, so
   * the field shows that one, and an empty text is kept as "no name".
   */
  ownName?: boolean
  /** A component that does this field's work itself: a thing that has it shows no row for the field. */
  unusedBeside?: string
  /**
   * Another label while the field `key` of the same component holds one of
   * `is`. `elseHidden`: without it the field shows in the full view only.
   */
  labelIf?: {
    readonly key: string
    readonly is: readonly (string | boolean)[]
    readonly label: string
    readonly elseHidden?: boolean
  }
}

/** Editor presentation metadata for a component type. */
export interface ComponentEditorMeta {
  /** Group label in the inspector (a gettext msgid). */
  label: string
  /** Symbolic icon name for the component + the library card. */
  icon: string
  /** A gettext msgid above the settings, for what nobody can see from them. */
  about?: string
  /** A gettext msgid saying what the component does, shown when it has no setting to show. */
  note?: string
  /**
   * Outline colour for a sprite-less placement carrying this component
   * (replaces the old per-kind `KIND_MARKER_COLORS`). The placement takes
   * the highest-priority component's colour; absent = not a marker source.
   */
  markerColor?: string
  /** Whether this component is part of the friendly default surface. */
  basic?: boolean
}

/**
 * Spawn-time helper passed to a spec's `build`. Minimal by design — most
 * components map data → component with no context. The visual graphic +
 * actor positioning are the spawn pipeline's job, not `build`'s.
 */
export interface SpawnContext {
  readonly placementId: string
  readonly tileX: number
  readonly tileY: number
  readonly tileWidth: number
  readonly tileHeight: number
}

/**
 * How the live data of one component gets into the save record and back.
 * Called by `services/save-snapshot.ts` and by nothing else.
 */
export interface ComponentSave {
  /**
   * The data to remember as plain JSON, or `undefined` when this entity has
   * none. An object names all its keys every time: a key left out counts as
   * a newer build's and keeps its old value.
   */
  read: (entity: Entity) => unknown
  /**
   * Put remembered data back on a freshly built entity. `data` may come from
   * a file, so nothing about it is known: check it, leave out what makes no
   * sense with one warning, and never throw. An entity without the
   * component is left alone.
   */
  apply: (entity: Entity, data: unknown) => void
}

/**
 * The registered description of one component type. `build` narrows the
 * loose {@link ComponentData} internally (same pattern as the command
 * registry's `(payload) => new X(payload as XPayload)`), so the whole
 * registry stays a uniform `Record<string, ComponentSpec>` with no
 * generic-variance friction.
 *
 * `build` returns `null` for data-only components that carry no runtime
 * component (e.g. `movement`, read by `PlayerSystem` from the definition
 * data rather than instantiated as an ECS component).
 */
export interface ComponentSpec {
  type: string
  /**
   * Id of the {@link GameSystemSpec} that OWNS this component. Exactly
   * one game system may claim a given component type — the ownership
   * guard (`game-systems/registry.spec.ts`) fails the build otherwise, so
   * a component cannot exist without a system that can render and run it.
   */
  system: string
  fields: readonly FieldDescriptor[]
  editor: ComponentEditorMeta
  /**
   * Components without which this one does nothing, each with what it starts
   * as. Whoever gives a thing this one gives those too (`entity/abilities.ts`).
   */
  needs?: readonly ComponentData[]
  /** What is set from the start beside the defaults of the fields, for a thing with the components `beside`. */
  startsAs?: (beside: readonly ComponentData[]) => Readonly<Record<string, unknown>>
  /** From how many tiles away it notices the hero, drawn around the thing on the map; 0 for not at all. */
  sight?: (data: ComponentData) => number
  /** A thing that has it can walk or be pushed; one without any such is built with no speed at all. */
  moves?: true
  build: (data: ComponentData, ctx: SpawnContext) => Component | Component[] | null
  /**
   * Optional deep validator for data the flat field DSL can't fully
   * check — e.g. a heterogeneous list behind a `json` field (the
   * `actions` spec's discriminated-union entries). Runs AFTER field
   * validation; returns human-readable error strings (empty = ok).
   */
  validate?: (data: ComponentData) => string[]
  /** What in `data` a newer version wrote: kept, without effect here, and no error. */
  warn?: (data: ComponentData) => string | null
  /**
   * Which half of the save record the live data belongs in: `'player'` for
   * what a hero is, `'world'` for what a placed thing is. Absent = `false`:
   * nothing is remembered, the component is built from the project again.
   * Declared together with {@link save}, or not at all
   * (`entity/registry.spec.ts`).
   */
  saved?: 'world' | 'player' | false
  save?: ComponentSave
}

/** A component type → its spec. Open: spread to add user specs. */
export type ComponentSpecRegistry = Record<string, ComponentSpec>

/** Runtime guard used by the auto-discovery completeness test. */
export function isComponentSpec(value: unknown): value is ComponentSpec {
  if (value == null || typeof value !== 'object') return false
  const s = value as Record<string, unknown>
  return (
    typeof s.type === 'string' &&
    typeof s.system === 'string' &&
    Array.isArray(s.fields) &&
    typeof s.build === 'function' &&
    typeof s.editor === 'object' &&
    s.editor !== null
  )
}
