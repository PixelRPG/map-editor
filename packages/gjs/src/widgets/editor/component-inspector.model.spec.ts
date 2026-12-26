import { describe, expect, it } from '@gjsify/unit'
import {
  ACTION_TYPES,
  BUILT_IN_COMPONENT_SPECS,
  type ComponentData,
  defaultComponentData,
  type FieldDescriptor,
  type FieldInput,
  validateEntityDefinition,
} from '@pixelrpg/engine'
import {
  fieldLabel,
  showsField,
  withChoiceSets,
  withPartner,
  offeredOptions,
  overlayEditedField,
  readJson,
  rowKindFor,
  SPIN_UPPER_DEFAULT,
  spinGeometryFor,
  spinValueFor,
  storedNumber,
  switchValueFor,
  TOGGLE_GROUP_MAX_OPTIONS,
} from './component-inspector.model.ts'
import { defaultAction } from './event-action-model.ts'

const field = (input: FieldInput, extra: Partial<FieldDescriptor> = {}): FieldDescriptor => ({
  key: 'f',
  label: 'F',
  input,
  ...extra,
})

const options = (count: number) => Array.from({ length: count }, (_unused, i) => ({ value: `v${i}`, label: `L${i}` }))

export default async () => {
  await describe('offeredOptions', async () => {
    const when = BUILT_IN_COMPONENT_SPECS.trigger.fields.find(({ key }) => key === 'on') ?? field('select')
    const values = (value: unknown, present: string[]) => offeredOptions(when, value, present).map((o) => o.value)

    await it('offers "It is defeated" for an enemy only', async () => {
      expect(values('auto', ['trigger', 'hostile']).includes('defeated')).toBe(true)
      expect(values('auto', ['trigger']).includes('defeated')).toBe(false)
    })

    await it('keeps it where it is chosen and fighting is off', async () => {
      expect(values('defeated', ['trigger']).includes('defeated')).toBe(true)
    })

    await it('shows a choice of a newer version instead of another one', async () => {
      expect(offeredOptions(when, 'at-midnight', []).at(-1)).toStrictEqual({
        value: 'at-midnight',
        label: 'From a newer version',
      })
      expect(values(undefined, []).includes('')).toBe(false)
    })
  })

  await describe('what comes with a choice', async () => {
    const [on] = BUILT_IN_COMPONENT_SPECS.trigger.fields

    await it('raises the hearts at the start with the most hearts, unless they were set by hand', async () => {
      const most = BUILT_IN_COMPONENT_SPECS.stats.fields.find(({ key }) => key === 'maxHp')
      const after = (before: object) =>
        most && withPartner(most, { type: 'stats', ...before }, { type: 'stats', ...before, maxHp: 10 }).hp
      expect([after({ maxHp: 3, hp: 3 }), after({ maxHp: 3 }), after({ maxHp: 3, hp: 1 })]).toStrictEqual([10, 10, 1])
    })

    await it('is set with it and goes with it, and nothing else does', async () => {
      const pressed = { type: 'trigger', on: 'action-button', scriptId: 's' }
      const entered = withChoiceSets(on, pressed, { ...pressed, on: 'auto' })
      expect(entered).toStrictEqual({ type: 'trigger', on: 'auto', scriptId: 's', once: true })
      expect(withChoiceSets(on, entered, { ...entered, on: 'walk-onto' })).toStrictEqual({
        ...pressed,
        on: 'walk-onto',
      })
      const everyTime = { type: 'trigger', on: 'auto' }
      expect(withChoiceSets(on, everyTime, everyTime)).toBe(everyTime)
    })

    await it('hides in the simple view what has nothing to say', async () => {
      const once = BUILT_IN_COMPONENT_SPECS.trigger.fields.find(({ key }) => key === 'once') ?? field('bool')
      const shown = (data: Record<string, unknown>, fullView = false) =>
        showsField(once, { type: 'trigger', ...data }, fullView)
      expect([shown({ on: 'auto' }), shown({ on: 'defeated' }), shown({ on: 'walk-onto' })]).toStrictEqual([
        true,
        true,
        false,
      ])
      expect(shown({ on: 'walk-onto' }, true)).toBe(true)
    })
  })

  await describe('fieldLabel', async () => {
    await it('says what "once" means for a defeat and a scene', async () => {
      const once = BUILT_IN_COMPONENT_SPECS.trigger.fields.find(({ key }) => key === 'once') ?? field('bool')
      expect(fieldLabel(once, { type: 'trigger', on: 'defeated' })).toBe('Only the first time')
      expect(fieldLabel(once, { type: 'trigger', on: 'auto' })).toBe('Only the first time')
      expect(fieldLabel(once, { type: 'trigger', on: 'walk-onto' })).toBe('Only once per visit')
      expect(fieldLabel(once, null)).toBe('Only once per visit')
    })
  })

  await describe('rowKindFor', async () => {
    await it('maps each simple input to the row § 4.4 names for it', async () => {
      expect(rowKindFor(field('bool'), 0)).toBe('switch')
      expect(rowKindFor(field('int'), 0)).toBe('spin')
      expect(rowKindFor(field('float'), 0)).toBe('spin')
      expect(rowKindFor(field('text'), 0)).toBe('entry')
      expect(rowKindFor(field('json'), 0)).toBe('json')
      expect(rowKindFor(field('localized-text'), 0)).toBe('text')
      expect(rowKindFor(field('localized-text-list'), 0)).toBe('text-list')
      expect(rowKindFor(field('sound'), 0)).toBe('sound')
      expect(rowKindFor(field('animation-ref'), 0)).toBe('animation')
    })

    await it('gives every reference input a reference row', async () => {
      for (const input of ['map-ref', 'appearance-ref', 'sprite-ref'] as const) {
        expect(rowKindFor(field(input), 12)).toBe('reference')
      }
    })

    await it('keeps a reference row even when the project resolved no targets', async () => {
      // A project with no maps yet must still show the row (and its empty
      // picker), not silently fall through to a combo of nothing.
      expect(rowKindFor(field('map-ref'), 0)).toBe('reference')
    })

    await it('renders a few pictures inline and many as a combo', async () => {
      const enumField = (count: number) =>
        field('select', { options: options(count).map((o) => ({ ...o, icon: 'x-symbolic' })) })
      expect(rowKindFor(enumField(2), 2)).toBe('toggle-group')
      expect(rowKindFor(enumField(TOGGLE_GROUP_MAX_OPTIONS), TOGGLE_GROUP_MAX_OPTIONS)).toBe('toggle-group')
      expect(rowKindFor(enumField(TOGGLE_GROUP_MAX_OPTIONS + 1), TOGGLE_GROUP_MAX_OPTIONS + 1)).toBe('combo')
    })

    await it('renders words as a combo, however few: segments cut them', async () => {
      expect(rowKindFor(field('select', { options: options(3) }), 3)).toBe('combo')
      expect(rowKindFor(field('facing'), 4)).toBe('combo')
    })

    await it('falls back to a combo for an enum whose options are missing', async () => {
      // Zero choices would make an empty ToggleGroup, which has no way to
      // show the value it holds; a ComboRow at least renders as unset.
      expect(rowKindFor(field('select'), 0)).toBe('combo')
    })
  })

  await describe('spinGeometryFor', async () => {
    await it('takes the spec bounds and steps whole numbers for an int', async () => {
      expect(spinGeometryFor(field('int', { min: 1, max: 9, step: 2 }))).toStrictEqual({
        lower: 1,
        upper: 9,
        step: 2,
        digits: 0,
      })
    })

    await it('gives a float two decimals and a half step by default', async () => {
      expect(spinGeometryFor(field('float'))).toStrictEqual({
        lower: 0,
        upper: SPIN_UPPER_DEFAULT,
        step: 0.5,
        digits: 2,
      })
    })
  })

  await describe('a time', async () => {
    const time = field('int', { unit: 'milliseconds', default: 800, min: 0, max: 5000, step: 50 })

    await it('is shown and stepped in seconds', async () => {
      expect(spinGeometryFor(time)).toStrictEqual({ lower: 0, upper: 5, step: 0.05, digits: 2 })
      expect([undefined, 250, 9000].map((ms) => spinValueFor(time, ms))).toStrictEqual([0.8, 0.25, 5])
    })

    await it('goes back into the data as whole milliseconds', async () => {
      expect([0.29, 1.005, 5].map((seconds) => storedNumber(time, seconds))).toStrictEqual([290, 1005, 5000])
      expect(storedNumber(field('int'), 2.6)).toBe(3)
      expect(storedNumber(field('float'), 2.6)).toBe(2.6)
    })
  })

  await describe('spinValueFor', async () => {
    await it('shows the default, not the minimum, for an untouched field', async () => {
      // The regression: a `min: 0, default: 64` speed read as 0 — "cannot
      // move" — for every entity nobody had edited.
      const speed = field('int', { min: 0, max: 512, default: 64 })
      expect(spinValueFor(speed, undefined)).toBe(64)
      expect(spinValueFor(speed, null)).toBe(64)
      expect(spinValueFor(speed, 'fast')).toBe(64)
    })

    await it('falls back to the minimum only when the spec names no default', async () => {
      expect(spinValueFor(field('int', { min: 3 }), undefined)).toBe(3)
      expect(spinValueFor(field('int'), undefined)).toBe(0)
    })

    await it('passes a real value through', async () => {
      expect(spinValueFor(field('float', { min: 0, max: 10 }), 2.5)).toBe(2.5)
    })

    await it('clamps a stored value outside the bounds', async () => {
      const f = field('int', { min: 1, max: 8, default: 4 })
      expect(spinValueFor(f, 99)).toBe(8)
      expect(spinValueFor(f, -5)).toBe(1)
    })

    await it('rounds for an int and keeps the fraction for a float', async () => {
      expect(spinValueFor(field('int', { max: 10 }), 2.6)).toBe(3)
      expect(spinValueFor(field('float', { max: 10 }), 2.6)).toBe(2.6)
    })

    await it('rejects NaN and Infinity in favour of the default', async () => {
      const f = field('float', { min: 0, max: 10, default: 1 })
      expect(spinValueFor(f, Number.NaN)).toBe(1)
      expect(spinValueFor(f, Number.POSITIVE_INFINITY)).toBe(1)
    })
  })

  await describe('switchValueFor', async () => {
    await it('shows the default for an untouched field', async () => {
      // A new sign blocks the way, and its switch said it did not.
      expect(switchValueFor(field('bool', { default: true }), undefined)).toBe(true)
      expect(switchValueFor(field('bool'), undefined)).toBe(false)
    })

    await it('passes a real value through', async () => {
      expect(switchValueFor(field('bool', { default: true }), false)).toBe(false)
      expect(switchValueFor(field('bool'), true)).toBe(true)
    })
  })

  await describe('overlayEditedField', async () => {
    await it('keeps every field no row renders (the Simple-view data-loss case)', async () => {
      // A trigger whose `once` + `scriptId` rows are filtered out; only
      // `on` is on screen and gets edited.
      const base: ComponentData = { type: 'trigger', on: 'walk-onto', once: true, scriptId: 'door-check' }
      const out = overlayEditedField('trigger', base, { key: 'on', value: 'action-button' })
      expect(out).toStrictEqual({ type: 'trigger', on: 'action-button', once: true, scriptId: 'door-check' })
    })

    await it('overlays the edited row onto the base', async () => {
      const base: ComponentData = { type: 'teleport', targetMapId: 'a', targetTileX: 1, targetTileY: 2 }
      const out = overlayEditedField('teleport', base, { key: 'targetMapId', value: 'b' })
      expect(out).toStrictEqual({ type: 'teleport', targetMapId: 'b', targetTileX: 1, targetTileY: 2 })
    })

    await it('removes a key whose rendered row reports undefined (an emptied entry)', async () => {
      const base: ComponentData = { type: 'item', itemId: 'key', pickupSound: 'chime' }
      const out = overlayEditedField('item', base, { key: 'pickupSound', value: undefined })
      expect(out).toStrictEqual({ type: 'item', itemId: 'key' })
      expect('pickupSound' in out).toBe(false)
    })

    await it('carries keys the spec does not describe through untouched', async () => {
      // A newer editor may have written a field this build has no
      // descriptor for; editing an unrelated row must not strip it.
      const base: ComponentData = { type: 'visual', spriteSetId: 'hero', futureKey: { nested: [1, 2] } }
      const out = overlayEditedField('visual', base, { key: 'spriteSetId', value: 'villain' })
      expect(out.futureKey).toStrictEqual({ nested: [1, 2] })
      expect(out.spriteSetId).toBe('villain')
    })

    await it('builds from the edited row alone when no payload was set yet', async () => {
      const out = overlayEditedField('movement', null, { key: 'tilesPerSec', value: 4 })
      expect(out).toStrictEqual({ type: 'movement', tilesPerSec: 4 })
    })

    await it('always stamps the type the spec names and never mutates the base', async () => {
      const base: ComponentData = { type: 'stale', foo: 1 }
      const out = overlayEditedField('fresh', base, { key: 'foo', value: 2 })
      expect(out.type).toBe('fresh')
      expect(base).toStrictEqual({ type: 'stale', foo: 1 })
    })

    await it('keeps the last good value while JSON is being typed', async () => {
      expect(readJson('[1]', undefined)).toStrictEqual({ value: [1], ok: true })
      expect(readJson('[1, ', [1])).toStrictEqual({ value: [1], ok: false })
      expect(readJson('  ', [1])).toStrictEqual({ value: undefined, ok: true })
    })

    await it('starts every component and every step as something the project can be saved with', async () => {
      const refused = Object.values(BUILT_IN_COMPONENT_SPECS)
        .map((spec) => validateEntityDefinition({ id: 'e', name: 'E', components: [defaultComponentData(spec)] }))
        .concat(
          ACTION_TYPES.map((type) => {
            const actions = [defaultAction(type, 'a')]
            return validateEntityDefinition({ id: 'e', name: 'E', components: [{ type: 'actions', actions }] })
          }),
        )
      expect(refused.flat()).toStrictEqual([])
    })
  })
}
