import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, GameSystemSpec, MapData } from '@pixelrpg/engine'
import { buildGameRulesModel, type GameRulesInput, HeartsEmpty, isUnused } from './game-rules-model.ts'

function system(id: string, label: string, opts: Partial<GameSystemSpec> = {}): GameSystemSpec {
  return {
    id,
    editor: { label, kidLabel: `${label} for kids`, icon: 'x-symbolic' },
    components: [],
    reads: {},
    runtime: () => [],
    ...opts,
  }
}

/** A component spec stub — only `type` is read by the usage counter. */
function componentOf(type: string): GameSystemSpec['components'][number] {
  return { type, system: 'fixture', editor: { label: type, icon: 'x' }, fields: [], build: () => null }
}

const entity = (id: string, types: string[]): EntityDefinition => ({
  id,
  name: id,
  components: types.map((type) => ({ type })),
})

const map = (id: string, defIds: string[]): Pick<MapData, 'id' | 'objectPlacements'> => ({
  id,
  objectPlacements: defIds.map((defId, i) => ({ id: `p${i}`, defId, layerId: 'l', tileX: 0, tileY: i })),
})

export default async () => {
  await describe('buildGameRulesModel', async () => {
    await it('separates the always-on floor from the switchable rows', async () => {
      const systems = {
        core: system('core', 'Core', { editor: { label: 'Core', kidLabel: 'basics', icon: 'i', base: true } }),
        combat: system('combat', 'Action combat'),
      }
      const model = buildGameRulesModel({ systems })
      expect(model.alwaysOn.map((r) => r.id)).toStrictEqual(['core'])
      expect(model.switchable.map((r) => r.id)).toStrictEqual(['combat'])
      expect(model.switchable[0].enabled).toBe(false)
      expect(model.alwaysOn[0].enabled).toBe(true)
    })

    await it('asks what empty hearts mean only while there is fighting', async () => {
      const heartsOf = (enabled: boolean, config?: Record<string, unknown>) =>
        buildGameRulesModel({ project: { gameSystems: { 'combat-action': { enabled, config } } } }).heartsEmpty
      expect(buildGameRulesModel().heartsEmpty).toBe(null)
      expect(heartsOf(true)).toBe(HeartsEmpty.GameOver)
      expect(heartsOf(true, { heroGetsUp: true })).toBe(HeartsEmpty.GetsUp)
      expect(heartsOf(false, { heroGetsUp: true })).toBe(null)
    })

    await it('says how many can play together, one where the project says nothing or nonsense', async () => {
      const playersOf = (players: unknown) =>
        buildGameRulesModel({ project: { gameSystems: { 'game-ui': { enabled: true, config: { players } } } } }).players
      expect(buildGameRulesModel().players).toBe(1)
      expect([1, 2, 4].map(playersOf)).toStrictEqual([1, 2, 4])
      expect([0, 5, 2.5, '2', undefined].map(playersOf)).toStrictEqual([1, 1, 1, 1, 1])
    })

    await it('renders the shipped build: three always-on rows and two switches', async () => {
      // The shipped state of THIS build. Until `combat-action` landed the
      // Game-rules group had nothing to show and hid itself; now it has
      // switch, which is the first time the page renders at all.
      const model = buildGameRulesModel()
      expect(model.alwaysOn.map((r) => r.id)).toStrictEqual(['core', 'stats', 'inventory', 'game-ui'])
      expect(model.switchable.map((r) => r.id)).toStrictEqual([
        'combat-action',
        'economy',
        'swimming',
        'tasks',
        'companion',
        'atmosphere',
        'audio',
      ])
      expect(model.alwaysOn.every((r) => r.enabled)).toBe(true)
      // Off until the project says otherwise — a build must not gain
      // fighting just by being opened in a newer editor.
      expect(model.switchable[0].enabled).toBe(false)
      expect(model.alwaysOn.every((r) => r.kidLabel.length > 0)).toBe(true)
      expect(model.switchable.every((r) => r.kidLabel.length > 0)).toBe(true)
    })

    await it('has no switch for what is not finished, except to turn it off', async () => {
      const idsOf = (enabled: boolean) =>
        buildGameRulesModel({ project: { gameSystems: { carrying: { enabled } } } }).switchable.map(({ id }) => id)
      expect([idsOf(false).includes('carrying'), idsOf(true).includes('carrying')]).toStrictEqual([false, true])
    })

    await it('names what the shipped switch also turns on', async () => {
      const model = buildGameRulesModel({ project: { gameSystems: { 'combat-action': { enabled: true } } } })
      const combat = model.switchable.find((r) => r.id === 'combat-action')
      expect(combat?.enabled).toBe(true)
      expect(combat?.alsoEnables).toStrictEqual(['Stats', 'Inventory'])
    })

    await it('names what a switch also turns on, and what locks it', async () => {
      const systems = {
        stats: system('stats', 'Stats'),
        combat: system('combat', 'Action combat', { requires: ['stats'] }),
      }
      const off = buildGameRulesModel({ systems })
      expect(off.switchable.find((r) => r.id === 'combat')?.alsoEnables).toStrictEqual(['Stats'])
      expect(off.switchable.find((r) => r.id === 'stats')?.neededBy).toStrictEqual([])

      const on = buildGameRulesModel({ systems, project: { gameSystems: { combat: { enabled: true } } } })
      // `stats` is on because `combat` requires it — the row reports the
      // effective truth, not just its own switch — and it is locked,
      // because turning it off would leave `combat` half-wired.
      expect(on.switchable.find((r) => r.id === 'stats')?.enabled).toBe(true)
      expect(on.switchable.find((r) => r.id === 'stats')?.neededBy).toStrictEqual(['Action combat'])
    })

    await it('names the templates the shipped switch adds', async () => {
      const combat = buildGameRulesModel().switchable[0]
      expect(combat.adds).toStrictEqual(['Enemy', 'Weapon'])
      expect(combat.addsMore).toBe(0)
    })

    await it('falls back to component labels when a system ships no templates', async () => {
      const systems = {
        combat: system('combat', 'Action combat', {
          components: [componentOf('hostile'), componentOf('weapon'), componentOf('hostile')],
        }),
      }
      const row = buildGameRulesModel({ systems }).switchable[0]
      // Deduped: two specs of the same type would read as a repeat.
      expect(row.adds).toStrictEqual(['hostile', 'weapon'])
      expect(row.addsMore).toBe(0)
    })

    await it('counts the names past the cap instead of listing them', async () => {
      const templates = ['A', 'B', 'C', 'D', 'E', 'F'].map((label) => ({
        id: label.toLowerCase(),
        label,
        icon: 'x',
        description: label,
        components: [],
      }))
      const systems = { combat: system('combat', 'Action combat', { templates }) }
      const row = buildGameRulesModel({ systems }).switchable[0]
      expect(row.adds).toStrictEqual(['A', 'B', 'C', 'D'])
      expect(row.addsMore).toBe(2)
    })

    await it('counts the entities and placements a switch-off would make dormant', async () => {
      const systems = { combat: system('combat', 'Action combat', { components: [componentOf('hostile')] }) }
      const project = {
        entityLibrary: [entity('slime', ['visual', 'hostile']), entity('sign', ['visual'])],
        gameSystems: {},
      }
      const model = buildGameRulesModel({
        systems,
        project,
        maps: [map('a', ['slime', 'slime', 'sign']), map('b', ['sign']), map('c', ['slime'])],
      })
      expect(model.switchable[0].usage).toStrictEqual({ things: 1, placements: 3, maps: 2, others: [] })
    })

    await it('counts an entity that only carries the component inside a state', async () => {
      // A state overlay is still authored data that stops working when
      // the system goes dormant, so it counts.
      const systems = { combat: system('combat', 'Action combat', { components: [componentOf('hostile')] }) }
      const project = {
        entityLibrary: [
          { ...entity('door', ['visual']), states: [{ id: 'angry', components: [{ type: 'hostile' }] }] },
        ],
        gameSystems: {},
      }
      expect(buildGameRulesModel({ systems, project }).switchable[0].usage.things).toBe(1)
    })

    await it('counts an inline placement with no library entry', async () => {
      const systems = { combat: system('combat', 'Action combat', { components: [componentOf('hostile')] }) }
      const maps: Pick<MapData, 'id' | 'objectPlacements'>[] = [
        {
          id: 'm',
          objectPlacements: [
            {
              id: 'p0',
              layerId: 'l',
              tileX: 0,
              tileY: 0,
              inline: { id: 'x', name: 'X', components: [{ type: 'hostile' }] },
            },
          ],
        },
      ]
      expect(buildGameRulesModel({ systems, maps }).switchable[0].usage).toStrictEqual({
        things: 1,
        placements: 1,
        maps: 1,
        others: [],
      })
    })

    await it('counts friends by their actions, wherever the actions are', async () => {
      const leave = { id: 'l', type: 'friend-leave' as const }
      const project = {
        entityLibrary: [{ id: 'house', name: 'House', components: [{ type: 'actions', actions: [leave] }] }],
        routines: [{ id: 'home', name: 'Home', actions: [leave] }],
      }
      const friends = buildGameRulesModel({ project, maps: [map('m', ['house'])] }).switchable.find(
        (row) => row.id === 'companion',
      )
      expect(friends?.usage).toStrictEqual({
        things: 1,
        placements: 1,
        maps: 1,
        others: [{ kind: 'routine', count: 1 }],
      })
      expect(friends && isUnused(friends.usage)).toBe(false)
    })

    await it('tells what belongs to a system from what stops without it', async () => {
      const project = {
        entityLibrary: [{ id: 'dog', name: 'Dog', components: [{ type: 'npc-route', behavior: 'follow' }] }],
      }
      const friends = buildGameRulesModel({ project, maps: [map('m', ['dog'])] }).switchable.find(
        (row) => row.id === 'companion',
      )
      expect(friends?.usage).toStrictEqual({ things: 1, placements: 1, maps: 1, others: [] })
      expect(friends && isUnused(friends.stops)).toBe(true)
    })

    await it('says that nothing uses a system only when that is so', async () => {
      const rows = (maps: GameRulesInput['maps']) => buildGameRulesModel({ maps }).switchable
      expect(rows([]).every(({ usage }) => isUnused(usage))).toBe(true)
      const used = rows([{ id: 'm', mood: 'night' }]).filter(({ usage }) => !isUnused(usage))
      expect(used.map(({ id }) => id)).toStrictEqual(['atmosphere'])
    })
  })
}
