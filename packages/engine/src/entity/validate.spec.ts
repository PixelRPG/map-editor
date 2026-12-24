import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition } from '../types/data/index.ts'
import type { ComponentSpec } from './component-spec.ts'
import { BUILT_IN_COMPONENT_SPECS } from './registry.ts'
import { validateComponentData, validateEntityDefinition, validateEntityDefinitionDetailed } from './validate.ts'

const speedSpec: ComponentSpec = {
  type: 'movement',
  system: 'test',
  editor: { label: 'Movement', icon: 'x' },
  fields: [{ key: 'tilesPerSec', label: 'Speed', input: 'int', required: true, min: 1, max: 16 }],
  build: () => null,
}

const selectSpec: ComponentSpec = {
  type: 'trigger',
  system: 'test',
  editor: { label: 'Trigger', icon: 'x' },
  fields: [
    { key: 'on', label: 'On', input: 'select', required: true, options: [{ value: 'auto', label: 'Auto' }] },
    { key: 'facing', label: 'Facing', input: 'facing' },
  ],
  build: () => null,
}

// A mis-declared select: closed ComboRow in the UI, but no options to
// validate against — must be rejected rather than accept any string.
const brokenSelectSpec: ComponentSpec = {
  type: 'state',
  system: 'test',
  editor: { label: 'State', icon: 'x' },
  fields: [{ key: 'value', label: 'Value', input: 'select' }],
  build: () => null,
}

const jsonSpec: ComponentSpec = {
  type: 'custom-data',
  system: 'test',
  editor: { label: 'Custom', icon: 'x' },
  fields: [{ key: 'data', label: 'Data', input: 'json' }],
  build: () => null,
}

const textSpec: ComponentSpec = {
  type: 'dialogue',
  system: 'test',
  editor: { label: 'Dialogue', icon: 'x' },
  fields: [
    { key: 'speaker', label: 'Speaker', input: 'localized-text' },
    { key: 'lines', label: 'Lines', input: 'localized-text-list' },
  ],
  build: () => null,
}

const soundSpec: ComponentSpec = {
  type: 'item',
  system: 'test',
  editor: { label: 'Item', icon: 'x' },
  fields: [{ key: 'pickupSound', label: 'Pickup sound', input: 'sound' }],
  build: () => null,
}

export default async () => {
  await describe('validateComponentData — sound', async () => {
    await it('takes a sound id and rejects anything else', async () => {
      expect(validateComponentData(soundSpec, { type: 'item', pickupSound: 'chest' })).toStrictEqual([])
      expect(validateComponentData(soundSpec, { type: 'item', pickupSound: 3 }).length).toBe(1)
    })
  })

  await describe('validateComponentData — localized text', async () => {
    await it('accepts a plain or per-language text and a list of them', async () => {
      expect(
        validateComponentData(textSpec, { type: 'dialogue', speaker: { en: 'a' }, lines: ['x', { en: 'y' }, ''] }),
      ).toStrictEqual([])
    })
    await it('rejects a non-text and a non-list', async () => {
      expect(validateComponentData(textSpec, { type: 'dialogue', speaker: 3 }).length).toBe(1)
      expect(validateComponentData(textSpec, { type: 'dialogue', lines: 'x' }).length).toBe(1)
      expect(validateComponentData(textSpec, { type: 'dialogue', lines: ['x', 3] }).length).toBe(1)
    })
  })

  await describe('validateComponentData', async () => {
    await it('accepts valid data', async () => {
      expect(validateComponentData(speedSpec, { type: 'movement', tilesPerSec: 4 })).toStrictEqual([])
    })
    await it('only flags a missing required field when requireComplete', async () => {
      // Lenient (save / draft) — an empty required field is allowed.
      expect(validateComponentData(speedSpec, { type: 'movement' })).toStrictEqual([])
      // Strict (spawn / publish) — required is enforced.
      expect(validateComponentData(speedSpec, { type: 'movement' }, true).length).toBe(1)
    })
    await it('enforces numeric range', async () => {
      expect(validateComponentData(speedSpec, { type: 'movement', tilesPerSec: 99 }).length).toBe(1)
      expect(validateComponentData(speedSpec, { type: 'movement', tilesPerSec: 1.5 }).length).toBe(1) // not integer
    })
    await it('enforces select options + facing values', async () => {
      expect(validateComponentData(selectSpec, { type: 'trigger', on: 'auto' })).toStrictEqual([])
      expect(validateComponentData(selectSpec, { type: 'trigger', on: 'nope' }).length).toBe(1)
      expect(validateComponentData(selectSpec, { type: 'trigger', on: 'auto', facing: 'sideways' }).length).toBe(1)
      expect(validateComponentData(selectSpec, { type: 'trigger', on: 'auto', facing: 'up' })).toStrictEqual([])
    })
    await it('rejects a select field declared without options', async () => {
      const errors = validateComponentData(brokenSelectSpec, { type: 'state', value: 'whatever' })
      expect(errors.some((e) => e.includes('select field has no options'))).toBe(true)
    })
    await it('accepts JSON-serialisable data but rejects non-serialisable shapes', async () => {
      expect(validateComponentData(jsonSpec, { type: 'custom-data', data: { a: 1, b: [2, 3] } })).toStrictEqual([])
      // Circular reference — JSON.stringify throws.
      const circular: Record<string, unknown> = {}
      circular.self = circular
      expect(validateComponentData(jsonSpec, { type: 'custom-data', data: circular }).length).toBe(1)
      // BigInt + Map are not JSON-serialisable.
      expect(validateComponentData(jsonSpec, { type: 'custom-data', data: 10n as unknown }).length).toBe(1)
      expect(validateComponentData(jsonSpec, { type: 'custom-data', data: new Map() }).length).toBe(1)
    })
  })

  await describe('validateEntityDefinition', async () => {
    const registry = { movement: speedSpec }
    await it('passes a valid definition', async () => {
      const def: EntityDefinition = { id: 'hero', name: 'Hero', components: [{ type: 'movement', tilesPerSec: 4 }] }
      expect(validateEntityDefinition(def, registry)).toStrictEqual([])
    })
    await it('rejects an unregistered component type loudly', async () => {
      const def: EntityDefinition = { id: 'x', name: 'X', components: [{ type: 'teleport', targetMapId: 'm' }] }
      const errors = validateEntityDefinition(def, registry)
      expect(errors.some((e) => e.includes('unregistered component type "teleport"'))).toBe(true)
    })
    await it('rejects a duplicate component type within one list', async () => {
      // getComponentData returns the FIRST match, so a second component of
      // the same type is silently ignored at spawn — validation must catch it.
      const def: EntityDefinition = {
        id: 'hero',
        name: 'Hero',
        components: [
          { type: 'movement', tilesPerSec: 4 },
          { type: 'movement', tilesPerSec: 8 },
        ],
      }
      expect(
        validateEntityDefinition(def, registry).some((e) => e.includes('duplicate component type "movement"')),
      ).toBe(true)
    })
    await it('flags wrong field types always, but required only when requireComplete', async () => {
      // Wrong TYPE is always rejected (even on the lenient save path).
      const wrongType: EntityDefinition = {
        id: 'x',
        name: 'X',
        components: [{ type: 'movement', tilesPerSec: 'fast' }],
      }
      expect(validateEntityDefinition(wrongType, registry).length).toBe(1)
      // Empty required field: a draft saves clean, the strict gate flags it.
      const draft: EntityDefinition = { id: 'x', name: 'X', components: [{ type: 'movement' }] }
      expect(validateEntityDefinition(draft, registry)).toStrictEqual([])
      expect(validateEntityDefinition(draft, registry, true).length).toBe(1)
    })
    await it('validates state-overlay components too', async () => {
      const def: EntityDefinition = {
        id: 'door',
        name: 'Door',
        components: [{ type: 'movement', tilesPerSec: 4 }],
        states: [{ id: 'open', components: [{ type: 'bogus' }] }],
      }
      expect(validateEntityDefinition(def, registry).some((e) => e.includes('state "open"'))).toBe(true)
    })
  })

  await describe('validateEntityDefinitionDetailed — dormant, unknown, warned', async () => {
    const registry = { movement: speedSpec }
    const known = { movement: speedSpec, trigger: selectSpec }

    await it('separates a disabled system component from an unknown one', async () => {
      // The single most important line in this design: disabled data is
      // preserved and inert, unknown data is rejected. Merged, either a
      // typo goes silent or a switch becomes destructive.
      const def: EntityDefinition = {
        id: 'door',
        name: 'Door',
        components: [{ type: 'movement', tilesPerSec: 4 }, { type: 'trigger', on: 'auto' }, { type: 'bogus' }],
      }
      const result = validateEntityDefinitionDetailed(def, { registry, knownRegistry: known })
      expect(result.dormant).toStrictEqual(['trigger'])
      expect(result.errors.length).toBe(1)
      expect(result.errors[0].includes('unregistered component type "bogus"')).toBe(true)
    })

    await it('never blocks a spawn on an incomplete dormant component', async () => {
      // A dormant component is not validated: its required fields are
      // nobody's business while its system is off, and warning about them
      // would make switching a system off look like breakage.
      const def: EntityDefinition = { id: 'x', name: 'X', components: [{ type: 'trigger' }] }
      const result = validateEntityDefinitionDetailed(def, {
        registry,
        knownRegistry: known,
        requireComplete: true,
      })
      expect(result.errors).toStrictEqual([])
      expect(result.dormant).toStrictEqual(['trigger'])
    })

    await it('treats everything as unknown when no knownRegistry is given', async () => {
      const def: EntityDefinition = { id: 'x', name: 'X', components: [{ type: 'trigger', on: 'auto' }] }
      const result = validateEntityDefinitionDetailed(def, { registry })
      expect(result.dormant).toStrictEqual([])
      expect(result.errors.length).toBe(1)
    })

    await it('warns, and keeps the trigger, when it says when in words of a newer version', async () => {
      const def: EntityDefinition = { id: 'x', name: 'X', components: [{ type: 'trigger', on: 'at-midnight' }] }
      const result = validateEntityDefinitionDetailed(def, { registry: BUILT_IN_COMPONENT_SPECS })
      expect(result.errors).toStrictEqual([])
      expect(result.warnings).toHaveLength(1)
      expect(result.warnings[0].includes('at-midnight')).toBe(true)
      const known: EntityDefinition = { id: 'x', name: 'X', components: [{ type: 'trigger', on: 'defeated' }] }
      expect(validateEntityDefinitionDetailed(known, { registry: BUILT_IN_COMPONENT_SPECS }).warnings).toStrictEqual([])
    })

    await it('warns, and keeps the list, when a newer version wrote one of its actions', async () => {
      const actions = [{ id: 'r', type: 'repeat', times: 2, actions: [{ id: 'f', type: 'fly' }] }]
      const def: EntityDefinition = { id: 'x', name: 'X', components: [{ type: 'actions', actions }] }
      const result = validateEntityDefinitionDetailed(def, { registry: BUILT_IN_COMPONENT_SPECS })
      expect(result.errors).toStrictEqual([])
      expect(result.warnings).toHaveLength(1)
      expect(result.warnings[0].includes('"fly"')).toBe(true)
    })

    await it('warns — never errors — on a condition shape this build cannot evaluate', async () => {
      // Forward compatibility: a template from a newer editor must open.
      const def: EntityDefinition = {
        id: 'door',
        name: 'Door',
        components: [],
        states: [{ id: 'night', when: { hour: 20 } as never, components: [] }],
      }
      const result = validateEntityDefinitionDetailed(def, { registry })
      expect(result.errors).toStrictEqual([])
      expect(result.warnings.length).toBe(1)
      expect(result.warnings[0].includes('does not understand')).toBe(true)
    })

    await it('accepts the one supported condition shape, with and without equals', async () => {
      const def: EntityDefinition = {
        id: 'door',
        name: 'Door',
        components: [],
        states: [
          { id: 'open', when: { flag: 'has-key' }, components: [] },
          { id: 'done', when: { flag: 'quest', equals: 'done' }, components: [] },
          { id: 'manual', components: [] },
        ],
      }
      expect(validateEntityDefinitionDetailed(def, { registry }).warnings).toStrictEqual([])
    })

    await it('warns about an overlay type the runtime cannot apply', async () => {
      // Named honestly rather than hidden: the chest keeps moving as before.
      const def: EntityDefinition = {
        id: 'chest',
        name: 'Chest',
        components: [],
        states: [
          {
            id: 'open',
            when: { flag: 'opened' },
            components: [{ type: 'movement', tilesPerSec: 1 }],
          },
        ],
      }
      const result = validateEntityDefinitionDetailed(def, { registry })
      expect(result.errors).toStrictEqual([])
      expect(result.warnings.length).toBe(1)
      expect(result.warnings[0].includes('only actions, visual, collision can change with a flag yet')).toBe(true)
    })

    await it('takes a shop line without an item for unfinished, not for broken', async () => {
      const shop = (line: unknown) =>
        validateEntityDefinition({
          id: 'shop',
          name: 'Shop',
          components: [{ type: 'shop', stock: [line] }],
        } as EntityDefinition).length
      expect(shop({ itemId: '' })).toBe(0)
      expect(shop({ itemId: '', price: 3 })).toBe(0)
      expect([shop({}), shop(null), shop({ itemId: 7 }), shop({ itemId: '', price: -1 })]).toStrictEqual([1, 1, 1, 1])
    })

    await it('builds a route from waypoints that are no list', async () => {
      const route = BUILT_IN_COMPONENT_SPECS['npc-route'].build(
        { type: 'npc-route', waypoints: { tileX: 1 } },
        {} as never,
      )
      expect((route as { waypoints?: unknown[] }).waypoints).toStrictEqual([])
    })

    await it('knows no component by the name of a built-in property', async () => {
      const def = { id: 'e', name: 'E', components: [{ type: 'constructor' }] } as EntityDefinition
      expect(validateEntityDefinition(def).length).toBe(1)
    })
  })
}
