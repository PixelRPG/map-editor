import { describe, expect, it } from '@gjsify/unit'
import blankStarter from '../../../../games/blank-starter/game-project.json' with { type: 'json' }
import blankScene from '../../../../games/blank-starter/maps/blank-scene.json' with { type: 'json' }
import zeldaLike from '../../../../games/zelda-like/game-project.json' with { type: 'json' }
import kokiri from '../../../../games/zelda-like/maps/kokiri-forest.json' with { type: 'json' }
import type { Condition } from '../types/data/Condition.ts'
import type { ActionData, ComponentData, GameProjectData, MapData, ObjectPlacement } from '../types/data/index.ts'
import { BUILT_IN_GAME_SYSTEMS } from './registry.ts'
import { type GameSystemUsesInput, type GameSystemUsesOf, gameSystemUses, missedGameSystems } from './uses.ts'

const JOIN: ActionData = { id: 'j', type: 'friend-join', target: 'this' }
const LEAVE: ActionData = { id: 'l', type: 'friend-leave' }

const thing = (id: string, ...components: ComponentData[]) => ({ id, name: id, components })
const actions = (...list: ActionData[]): ComponentData => ({ type: 'actions', actions: list })
const placed = (id: string, more: Partial<ObjectPlacement>): ObjectPlacement => ({
  id,
  layerId: 'l',
  tileX: 0,
  tileY: 0,
  ...more,
})
const map = (id: string, more: Partial<MapData> = {}) => ({ id, ...more })

/** Each use as one word: whose it is, and where. */
const users = (system: string, input: Partial<GameSystemUsesInput>, of?: GameSystemUsesOf) =>
  gameSystemUses(BUILT_IN_GAME_SYSTEMS[system], { project: {}, ...input }, of).map(({ owner, mapId, placementId }) =>
    [`${owner.kind}:${owner.id}`, mapId, placementId].filter(Boolean).join(' '),
  )

export default async () => {
  await describe('gameSystemUses', async () => {
    await it('finds a component in the library, in a state and on a map', async () => {
      const project = {
        entityLibrary: [
          thing('beetle', { type: 'hostile' }),
          thing('sign', { type: 'dialogue' }),
          { ...thing('door'), states: [{ id: 'angry', components: [{ type: 'hostile' }] }] },
        ],
      }
      const maps = [
        map('m', {
          objectPlacements: [
            placed('p1', { defId: 'beetle' }),
            placed('p2', { defId: 'sign' }),
            placed('p3', { defId: 'sign', overrides: { components: [{ type: 'hurtbox' }] } }),
            placed('p4', { inline: thing('one-off', { type: 'hostile' }) }),
          ],
        }),
      ]
      expect(users('combat-action', { project, maps })).toStrictEqual([
        'thing:beetle',
        'thing:door',
        'thing:beetle m p1',
        'thing:sign m p3',
        'thing:one-off m p4',
      ])
    })

    await it('finds an action at any depth, in things, items and routines', async () => {
      const ask: ActionData = {
        id: 'a',
        type: 'ask',
        prompt: '',
        options: [
          { id: 'yes', label: '', actions: [{ id: 'r', type: 'repeat', times: 2, actions: [JOIN] }] },
          { id: 'no', label: '', actions: [] },
        ],
      }
      const project = {
        entityLibrary: [thing('anna', actions(ask)), thing('tree', actions({ id: 'w', type: 'wait', ms: 1 }))],
        items: [{ id: 'whistle', name: 'Whistle', kind: 'thing' as const, use: { actions: [LEAVE] } }],
        routines: [{ id: 'home', name: 'Home', actions: [LEAVE] }],
      }
      expect(users('companion', { project })).toStrictEqual(['thing:anna', 'item:whistle', 'routine:home'])
    })

    await it('does not count a placement whose own list has the action no more', async () => {
      const project = { entityLibrary: [thing('anna', actions(JOIN))] }
      const quiet = placed('p', { defId: 'anna', overrides: { components: [actions()] } })
      expect(users('companion', { project, maps: [map('m', { objectPlacements: [quiet] })] })).toStrictEqual([
        'thing:anna',
      ])
    })

    await it('counts who follows the hero as a friend, though they go on without it', async () => {
      const goes = (id: string, behavior: string) => thing(id, { type: 'npc-route', behavior })
      const project = { entityLibrary: [goes('dog', 'follow'), goes('guard', 'still'), goes('cat', 'wander')] }
      const maps = [map('m', { objectPlacements: [placed('p', { defId: 'dog' }), placed('q', { defId: 'cat' })] })]
      expect(users('companion', { project, maps })).toStrictEqual(['thing:dog', 'thing:dog m p'])
      expect(users('companion', { project, maps }, 'what-stops')).toStrictEqual([])
      expect(missedGameSystems({ project, maps }).map(({ spec }) => spec.id)).toStrictEqual([])
    })

    await it('finds a dark map and a dark area, and no full light', async () => {
      const area = (id: string, mood: 'night' | 'clear') => ({ id, name: id, cells: [], mood })
      const maps = [
        map('cave', { mood: 'cave' }),
        map('m', { mood: 'clear', zones: [area('a', 'night'), area('b', 'clear')] }),
      ]
      expect(users('atmosphere', { maps })).toStrictEqual(['map:cave cave', 'area:a m'])
    })

    await it('finds the steps that change music and mood', async () => {
      const entityLibrary = [
        thing('piper', actions({ id: 'a', type: 'change-music', to: 'silence' })),
        thing('witch', actions({ id: 'b', type: 'change-mood', mood: 'night' })),
      ]
      expect(users('audio', { project: { entityLibrary } })).toStrictEqual(['thing:piper'])
      expect(users('atmosphere', { project: { entityLibrary } })).toStrictEqual(['thing:witch'])
      expect(missedGameSystems({ project: { entityLibrary } }).map(({ spec }) => spec.id)).toContain('atmosphere')
    })

    await it('finds the tasks', async () => {
      const tasks = [{ id: 't', title: 'T', doneWhen: { flag: 'f' } }] as unknown as GameProjectData['tasks']
      expect(users('tasks', { project: { tasks } })).toStrictEqual(['task:t'])
    })

    await it('finds a question about a task, wherever one can ask', async () => {
      const when: Condition = { type: 'all', of: [{ type: 'task-done', taskId: 't' }] }
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      const asking = { id: 'i', type: 'if', condition: when, then: [] } as ActionData
      const project = {
        entityLibrary: [
          thing('olaf', actions({ id: 'r', type: 'repeat', times: 2, actions: [asking] })),
          { ...thing('bridge'), states: [{ id: 'open', when, components: [] }] },
          thing('tree', actions({ ...asking, condition: { type: 'talked-to', entityId: 'olaf' } } as ActionData)),
        ],
        items: [{ id: 'horn', name: 'Horn', kind: 'thing' as const, use: { actions: [asking] } }],
        routines: [{ id: 'home', name: 'Home', actions: [asking] }],
      }
      const found = ['thing:olaf', 'thing:bridge', 'item:horn', 'routine:home']
      expect(users('tasks', { project })).toStrictEqual(found)
      expect(missedGameSystems({ project }).map(({ spec, uses }) => [spec.id, uses.length])).toStrictEqual([
        ['tasks', 4],
      ])
      expect(missedGameSystems({ project: { ...project, gameSystems: { tasks: { enabled: true } } } })).toStrictEqual(
        [],
      )
    })

    await it('finds water a hero could swim in, and no water that is a wall', async () => {
      const sprite = (id: number, more: object) => ({ id, col: 0, row: 0, ...more })
      const sprites = [
        sprite(0, { tileProperties: { surface: 'grass' } }),
        sprite(1, { solid: true, tileProperties: { surface: 'water' } }),
        sprite(2, { solid: true, tileProperties: { surface: 'water', swimmable: true } }),
        sprite(3, { tileProperties: { surface: 'water' } }),
      ]
      const painted = (id: string, spriteId: number, visible = true) =>
        map(id, { layers: [{ id: 'l', name: 'L', visible, sprites: [{ x: 0, y: 0, spriteSetId: 's', spriteId }] }] })
      const maps = [
        painted('grass', 0),
        painted('wall', 1),
        painted('pond', 2),
        painted('sea', 3),
        painted('off', 3, false),
      ]
      const spriteSets = new Map([['s', { data: { sprites } }]])
      expect(users('swimming', { maps, spriteSets })).toStrictEqual(['map:pond pond', 'map:sea sea'])
      // The pond is a wall without it, as many an author wants it.
      expect(users('swimming', { maps, spriteSets }, 'what-stops')).toStrictEqual(['map:sea sea'])
    })

    await it('finds everything that can be heard, but not each floor', async () => {
      const project = {
        entityLibrary: [
          thing('bell', actions({ id: 's', type: 'play-sfx', sound: 'ding' })),
          thing('coin', { type: 'item', itemId: 'coin', pickupSound: 'pling' }),
          thing('hero', { type: 'weapon', sound: 'swish' }),
          thing('stone', { type: 'item', itemId: 'stone' }, { type: 'weapon' }),
        ],
      }
      const music = { soundId: 'song' }
      const maps = [map('loud', { music }), map('m', { zones: [{ id: 'z', name: 'Z', cells: [], music }] })]
      expect(users('audio', { project, maps })).toStrictEqual([
        'thing:bell',
        'thing:coin',
        'thing:hero',
        'map:loud loud',
        'area:z m',
      ])
    })
  })

  await describe('missedGameSystems', async () => {
    const project = { entityLibrary: [thing('anna', actions(JOIN)), thing('beetle', { type: 'hostile' })] }
    const missed = (gameSystems?: GameProjectData['gameSystems']) =>
      missedGameSystems({ project: { ...project, gameSystems } }).map(({ spec, uses }) => [spec.id, uses.length])

    await it('names what is off and used, and nothing else', async () => {
      expect(missed()).toStrictEqual([
        ['combat-action', 1],
        ['companion', 1],
      ])
      expect(missed({ companion: { enabled: true } })).toStrictEqual([['combat-action', 1]])
      expect(missed({ companion: { enabled: true }, 'combat-action': { enabled: true } })).toStrictEqual([])
    })

    await it('finds nothing in the games that come with the app', async () => {
      for (const [game, scene] of [
        [blankStarter, blankScene],
        [zeldaLike, kokiri],
      ]) {
        const input = { project: game, maps: [scene] } as unknown as Parameters<typeof missedGameSystems>[0]
        expect(missedGameSystems(input).map(({ spec }) => spec.id)).toStrictEqual([])
      }
    })
  })
}
