import { describe, expect, it } from '@gjsify/unit'
import { discoverComponentSpecs } from '../entity/registry.ts'
import { GAME_SYSTEM_CAPABILITIES, type GameSystemSpec, isGameSystemSpec } from './game-system-spec.ts'
import {
  BUILT_IN_GAME_SYSTEMS,
  conflictingProviders,
  effectiveComponentRegistry,
  effectiveGameSystems,
  enabledDependentsOf,
  isGameSystemEnabled,
  unknownGameSystemIds,
  withGameSystemConfig,
  withGameSystemEnabled,
} from './registry.ts'
import { TOUCH_BUTTON_SIZES } from '../services/touch-layout.ts'
import { ACTION_TYPES } from '../types/data/ActionData.ts'
import * as Specs from './specs/index.ts'

/**
 * Auto-discover every shipped game system from the specs barrel. A game
 * system is any export passing `isGameSystemSpec`. `check:barrels`
 * guarantees the barrel re-exports every `specs/*.ts`, so this finds
 * every system without a hand-maintained list — the same discipline as
 * `entity/registry.spec.ts` and `commands/registry.spec.ts`.
 */
function discoverGameSystems(): GameSystemSpec[] {
  return (Object.values(Specs) as unknown[]).filter(isGameSystemSpec)
}

/** A minimal spec factory for the graph assertions below. */
function fixture(id: string, requires?: string[], components: GameSystemSpec['components'] = []): GameSystemSpec {
  return {
    id,
    editor: { label: id, kidLabel: id, icon: 'x-symbolic' },
    ...(requires ? { requires } : {}),
    components,
    reads: {},
    runtime: () => [],
  }
}

export default async () => {
  await describe('BUILT_IN_GAME_SYSTEMS registry', async () => {
    await it('every shipped game system is registered (and no stale entries)', async () => {
      // A game system nothing registers owns components the effective
      // registry never yields: its entities validate as "unregistered
      // type" and vanish at spawn. Fail here instead.
      const discovered = discoverGameSystems()
      expect(discovered.length).toBeGreaterThan(0)
      for (const spec of discovered) {
        expect(BUILT_IN_GAME_SYSTEMS[spec.id]).toBe(spec)
      }
      const discoveredIds = discovered.map((s) => s.id)
      for (const id of Object.keys(BUILT_IN_GAME_SYSTEMS)) {
        expect(discoveredIds).toContain(id)
      }
    })

    await it('puts at most two buttons on a touch screen, each its own verb and rank', async () => {
      const buttons = Object.values(BUILT_IN_GAME_SYSTEMS).flatMap((spec) => spec.touchButtons ?? [])
      expect(buttons.length <= TOUCH_BUTTON_SIZES.length).toBe(true)
      expect(new Set(buttons.map((button) => button.verb)).size).toBe(buttons.length)
      expect(new Set(buttons.map((button) => button.order)).size).toBe(buttons.length)
    })

    await it('registry keys match each spec.id', async () => {
      for (const [key, spec] of Object.entries(BUILT_IN_GAME_SYSTEMS)) {
        expect(key).toBe(spec.id)
      }
    })

    await it('every component spec in the repo is owned by exactly one game system', async () => {
      // THE ownership assertion — what replaces the hand-written
      // BUILT_IN_COMPONENT_SPECS map. A component with no owner can never
      // appear in an effective registry; a component with two owners
      // appears or disappears depending on which system is on.
      const ownersByType = new Map<string, string[]>()
      for (const system of Object.values(BUILT_IN_GAME_SYSTEMS)) {
        for (const component of system.components) {
          ownersByType.set(component.type, [...(ownersByType.get(component.type) ?? []), system.id])
        }
      }
      for (const [type, owners] of ownersByType) {
        expect(`${type}: ${owners.join(', ')}`).toBe(`${type}: ${owners[0]}`)
      }

      const discovered = discoverComponentSpecs()
      expect(discovered.length).toBeGreaterThan(0)
      for (const spec of discovered) {
        // Every shipped spec is claimed …
        expect(ownersByType.get(spec.type)).toBeDefined()
        // … by the system its own `system` field names.
        expect(`${spec.type} owned by ${ownersByType.get(spec.type)?.[0]}`).toBe(`${spec.type} owned by ${spec.system}`)
      }
      // … and no system claims a component that does not exist.
      const discoveredTypes = discovered.map((s) => s.type)
      for (const type of ownersByType.keys()) {
        expect(discoveredTypes).toContain(type)
      }
    })

    await it('every action type belongs to exactly one game system', async () => {
      // A new action nobody claims would be a use that Rules, the question
      // before switching off and the Checkup never tell of.
      const claimed = Object.values(BUILT_IN_GAME_SYSTEMS).flatMap(({ reads }) => reads.actions ?? [])
      expect([...claimed].sort()).toStrictEqual([...ACTION_TYPES].sort())
    })

    await it('every switchable system says what in a project is there for it', async () => {
      const silent = Object.values(BUILT_IN_GAME_SYSTEMS).filter(
        ({ editor, components, reads }) => !editor.base && components.length === 0 && Object.keys(reads).length === 0,
      )
      expect(silent.map(({ id }) => id)).toStrictEqual([])
    })

    await it('every owning system id is registered', async () => {
      for (const spec of discoverComponentSpecs()) {
        expect(Object.keys(BUILT_IN_GAME_SYSTEMS)).toContain(spec.system)
      }
    })

    await it('no two HUD slots share an id', async () => {
      const ids = Object.values(BUILT_IN_GAME_SYSTEMS).flatMap((system) => (system.hud ?? []).map((slot) => slot.id))
      expect(ids).toStrictEqual([...new Set(ids)])
    })

    await it('requires closes over registered ids', async () => {
      for (const system of Object.values(BUILT_IN_GAME_SYSTEMS)) {
        for (const required of system.requires ?? []) {
          expect(Object.keys(BUILT_IN_GAME_SYSTEMS)).toContain(required)
        }
      }
    })

    await it('requires has no cycle', async () => {
      // A cycle makes `effectiveGameSystems` non-terminating in the naive
      // form and makes "which switch turns this off" unanswerable.
      const visiting = new Set<string>()
      const done = new Set<string>()
      const cycles: string[] = []
      const walk = (id: string, path: string[]): void => {
        if (done.has(id)) return
        if (visiting.has(id)) {
          cycles.push([...path, id].join(' → '))
          return
        }
        visiting.add(id)
        for (const required of BUILT_IN_GAME_SYSTEMS[id]?.requires ?? []) walk(required, [...path, id])
        visiting.delete(id)
        done.add(id)
      }
      for (const id of Object.keys(BUILT_IN_GAME_SYSTEMS)) walk(id, [])
      expect(cycles).toStrictEqual([])
    })

    await it('a provides value is one of the pinned capabilities', async () => {
      for (const system of Object.values(BUILT_IN_GAME_SYSTEMS)) {
        if (system.provides === undefined) continue
        expect(`${system.id}: ${GAME_SYSTEM_CAPABILITIES.includes(system.provides as 'combat')}`).toBe(
          `${system.id}: true`,
        )
      }
      expect(BUILT_IN_GAME_SYSTEMS['combat-action']?.provides).toBe('combat')
    })

    await it('effective systems never yield two providers of one capability', async () => {
      const everything = {
        gameSystems: Object.fromEntries(Object.keys(BUILT_IN_GAME_SYSTEMS).map((id) => [id, { enabled: true }])),
      }
      const seen = effectiveGameSystems(everything).flatMap((s) => (s.provides ? [s.provides] : []))
      expect(seen).toStrictEqual([...new Set(seen)])
    })

    await it('a template only seeds components its system can render', async () => {
      // Own components + those of everything it requires + core's. A
      // template seeding anything else offers the user a component the
      // inspector cannot render and the spawn pipeline cannot build.
      const core = BUILT_IN_GAME_SYSTEMS.core
      for (const system of Object.values(BUILT_IN_GAME_SYSTEMS)) {
        const reachable = new Set<string>()
        for (const component of [...system.components, ...(core?.components ?? [])]) reachable.add(component.type)
        for (const required of system.requires ?? []) {
          for (const component of BUILT_IN_GAME_SYSTEMS[required]?.components ?? []) reachable.add(component.type)
        }
        for (const template of system.templates ?? []) {
          for (const component of template.components) {
            expect(`${template.id}: ${component.type}`).toBe(
              `${template.id}: ${reachable.has(component.type) ? component.type : `UNREACHABLE ${component.type}`}`,
            )
          }
        }
      }
    })

    await it('the base layer is core, game-ui, inventory and stats', async () => {
      // Pinned deliberately: a base system is always on, so it costs every
      // project its components and its runtime whether or not anything
      // reads them. Adding one is a decision, not a default — `stats`
      // joined this layer only in the commit that gave it a reader
      // (`combat-action`), and `time` is still out of it for exactly the
      // reason `stats` used to be: its reader (`economy`) ships later.
      const base = Object.values(BUILT_IN_GAME_SYSTEMS)
        .filter((s) => s.editor.base)
        .map((s) => s.id)
      expect(base.sort()).toStrictEqual(['core', 'game-ui', 'inventory', 'stats'])
    })

    await it('a switchable system exists, and it is off by default', async () => {
      // The frame's own promise: it must carry a system a user turns ON,
      // not just the floor everybody stands on. Until `combat-action`
      // landed, every registered system was base and the whole enabled-set
      // path — the switch, `requires`, the dormant registry — was exercised
      // only by fixtures.
      const switchable = Object.values(BUILT_IN_GAME_SYSTEMS).filter((s) => !s.editor.base)
      expect(switchable.map((s) => s.id)).toStrictEqual([
        'combat-action',
        'carrying',
        'economy',
        'swimming',
        'tasks',
        'companion',
        'atmosphere',
        'audio',
      ])
      for (const spec of switchable) expect(isGameSystemEnabled(spec, {})).toBe(false)
    })

    await it('every base system has a reader for what it owns', async () => {
      // The rule the base layer is pinned FOR: a system that is always on
      // and contributes nothing is the "declared but nobody reads it"
      // shape, now with a switch-less UI row in front of it. `core` and
      // `inventory` both contribute ECS systems; a base system that
      // contributes none has to justify itself here first.
      const ctx = {
        events: { on: () => undefined, emit: () => undefined },
        mapResource: {},
        entityLibrary: [],
        config: {},
      } as unknown as Parameters<GameSystemSpec['runtime']>[0]
      for (const system of Object.values(BUILT_IN_GAME_SYSTEMS)) {
        if (!system.editor.base) continue
        expect(`${system.id}: ${system.runtime(ctx).length > 0}`).toBe(`${system.id}: true`)
      }
    })
  })

  await describe('effective game systems', async () => {
    await it('base systems are on with no project data at all', async () => {
      expect(effectiveGameSystems(null).map((s) => s.id)).toStrictEqual(['core', 'stats', 'inventory', 'game-ui'])
      expect(effectiveGameSystems({}).map((s) => s.id)).toStrictEqual(['core', 'stats', 'inventory', 'game-ui'])
    })

    await it('enabling combat-action adds it in registry order, after what it reads', async () => {
      // Registry order IS runtime order: `combat-action` must come after
      // `core` (which spawns the hero and writes its velocity) and after
      // `stats` (which seeds the hit points its HUD draws).
      const on = { gameSystems: { 'combat-action': { enabled: true } } }
      expect(effectiveGameSystems(on).map((s) => s.id)).toStrictEqual([
        'core',
        'stats',
        'inventory',
        'game-ui',
        'combat-action',
      ])
    })

    await it('an optional system is off until the project enables it', async () => {
      const systems = { base: fixture('base'), extra: fixture('extra') }
      systems.base.editor.base = true
      expect(effectiveGameSystems({}, systems).map((s) => s.id)).toStrictEqual(['base'])
      expect(isGameSystemEnabled(systems.extra, { gameSystems: { extra: { enabled: false } } })).toBe(false)
      const on = { gameSystems: { extra: { enabled: true } } }
      expect(effectiveGameSystems(on, systems).map((s) => s.id)).toStrictEqual(['base', 'extra'])
    })

    await it('enabling a system pulls in what it requires', async () => {
      const systems = { dep: fixture('dep'), main: fixture('main', ['dep']) }
      const on = { gameSystems: { main: { enabled: true } } }
      expect(effectiveGameSystems(on, systems).map((s) => s.id)).toStrictEqual(['dep', 'main'])
      expect(withGameSystemEnabled(undefined, 'main', true, systems)).toStrictEqual({
        main: { enabled: true },
        dep: { enabled: true },
      })
      expect(enabledDependentsOf('dep', on, systems).map((s) => s.id)).toStrictEqual(['main'])
    })

    await it('switching off preserves the record and never removes data', async () => {
      const systems = { extra: fixture('extra') }
      const current = { extra: { enabled: true, config: { pace: 3 } } }
      expect(withGameSystemEnabled(current, 'extra', false, systems)).toStrictEqual({
        extra: { enabled: false, config: { pace: 3 } },
      })
    })
  })

  await describe('withGameSystemConfig', async () => {
    const current = { extra: { enabled: false, config: { pace: 3 }, newer: 1 }, other: { enabled: true } }

    await it('sets one setting and leaves the switch and the rest alone', async () => {
      expect(withGameSystemConfig(current, 'extra', 'easy', true)).toStrictEqual({
        extra: { enabled: false, newer: 1, config: { pace: 3, easy: true } },
        other: { enabled: true },
      })
      expect(current.extra.config).toStrictEqual({ pace: 3 })
    })

    await it('takes a setting out, and the empty bag with it', async () => {
      const on = withGameSystemConfig({ extra: { enabled: true } }, 'extra', 'easy', true)
      expect(withGameSystemConfig(on, 'extra', 'easy', undefined)).toStrictEqual({ extra: { enabled: true } })
    })

    await it('writes a system nobody named before as what it is: always on, or off', async () => {
      expect(withGameSystemConfig(undefined, 'game-ui', 'players', 2)).toStrictEqual({
        'game-ui': { enabled: true, config: { players: 2 } },
      })
      expect(withGameSystemConfig(undefined, 'combat-action', 'heroGetsUp', true)['combat-action']?.enabled).toBe(false)
    })
  })

  await describe('effective component registry', async () => {
    await it('yields every base system component and nothing else', async () => {
      const registry = effectiveComponentRegistry(null)
      // `item` proves the move out of core landed: it is inventory's now.
      expect(registry.item).toBeDefined()
      expect(registry.visual).toBeDefined()
      // `stats` is base, so it is here with no project data at all …
      expect(registry.stats).toBeDefined()
      // … while a switchable system's components are NOT: dormant until
      // the project says otherwise. This is the assertion that would have
      // caught `combat-action` being registered as base by accident.
      for (const type of ['weapon', 'hostile', 'hurtbox', 'invulnerable']) {
        expect(`${type}: ${registry[type] === undefined}`).toBe(`${type}: true`)
      }
      const baseTypes = Object.values(BUILT_IN_GAME_SYSTEMS)
        .filter((system) => system.editor.base)
        .flatMap((system) => system.components.map((component) => component.type))
      expect(Object.keys(registry).sort()).toStrictEqual([...new Set(baseTypes)].sort())
    })

    await it('a switched-on system contributes its components, and only then', async () => {
      const off = effectiveComponentRegistry({ gameSystems: { 'combat-action': { enabled: false } } })
      expect(off.weapon).toBeUndefined()
      const on = effectiveComponentRegistry({
        gameSystems: { 'combat-action': { enabled: true }, carrying: { enabled: true }, economy: { enabled: true } },
      })
      expect(on.weapon).toBeDefined()
      expect(on.hostile).toBeDefined()
      expect(on.shop).toBeDefined()
      // Every shipped spec is reachable once everything is on — the proof
      // that no component is stranded behind a system nobody can enable.
      expect(Object.keys(on).length).toBe(discoverComponentSpecs().length)
    })

    await it('omits a disabled system component — dormant, not deleted', async () => {
      const owned = discoverComponentSpecs().find((s) => s.type === 'item')
      if (!owned) throw new Error('item spec missing')
      const systems = { core: fixture('core'), extra: fixture('extra', undefined, [owned]) }
      systems.core.editor.base = true
      expect(effectiveComponentRegistry({}, systems).item).toBeUndefined()
      expect(effectiveComponentRegistry({ gameSystems: { extra: { enabled: true } } }, systems).item).toBe(owned)
    })
  })

  await describe('conflicting providers', async () => {
    await it('a second enabled provider is reported and opens off', async () => {
      const first = { ...fixture('fight-a'), provides: 'combat' }
      const second = { ...fixture('fight-b'), provides: 'combat' }
      const systems = { 'fight-a': first, 'fight-b': second }
      const both = { gameSystems: { 'fight-a': { enabled: true }, 'fight-b': { enabled: true } } }
      expect(effectiveGameSystems(both, systems).map((s) => s.id)).toStrictEqual(['fight-a'])
      expect(conflictingProviders(both, systems)).toStrictEqual([
        { capability: 'combat', kept: 'fight-a', dropped: 'fight-b' },
      ])
      const one = { gameSystems: { 'fight-b': { enabled: true } } }
      expect(effectiveGameSystems(one, systems).map((s) => s.id)).toStrictEqual(['fight-b'])
      expect(conflictingProviders(one, systems)).toStrictEqual([])
    })
  })

  await describe('unknown game systems', async () => {
    await it('are reported, not silently dropped', async () => {
      const project = { gameSystems: { core: { enabled: true }, 'combat-turn': { enabled: true } } }
      expect(unknownGameSystemIds(project)).toStrictEqual(['combat-turn'])
      // …and the project still resolves to its known systems.
      expect(effectiveGameSystems(project).map((s) => s.id)).toStrictEqual(['core', 'stats', 'inventory', 'game-ui'])
    })
  })
}
