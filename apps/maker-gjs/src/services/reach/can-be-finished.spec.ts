import { describe, expect, it } from '@gjsify/unit'
import type {
  AskedBy,
  ComponentData,
  Condition,
  EntityDefinition,
  GameProjectData,
  MapResource,
} from '@pixelrpg/engine'

import { atOnce, type EndAnswer, whyNoEnd } from './can-be-finished.ts'

const WALL = 1
const LAKE = 2
const WELL = 3
const sheet = {
  data: {
    sprites: [
      { id: WALL, solid: true },
      { id: LAKE, solid: true, tileProperties: { walkable: true, surface: 'water', swimmable: true } },
      { id: WELL, solid: true, tileProperties: { surface: 'water' } },
    ],
  },
}

type Step = Record<string, unknown>
const on = (mode: string): ComponentData => ({ type: 'trigger', on: mode })
const does = (...actions: Step[]) =>
  ({ type: 'actions', actions: actions.map((action, i) => ({ id: `s${i}`, ...action })) }) as ComponentData
const hand = on('action-button')
const body: ComponentData = { type: 'collision' }
const end: Step = { type: 'end-game' }
const when = (condition: Condition, ...then: Step[]): Step => ({
  type: 'if',
  condition,
  // biome-ignore lint/suspicious/noThenProperty: the action's own word for its first list
  then: then.map((action, i) => ({ id: `t${i}`, ...action })),
})
const opens = (condition?: Condition) => [
  { id: 'open', ...(condition && { when: condition }), components: [{ type: 'collision', blocking: false }] },
]
const leadsTo = (targetMapId: string): ComponentData => ({
  type: 'teleport',
  targetMapId,
  targetTileX: 0,
  targetTileY: 0,
})
const hasKey: Condition = { type: 'has-item', itemId: 'key' }

/** What a letter on a map stands for. */
type Kind = Pick<EntityDefinition, 'components' | 'states'>
const THINGS: Record<string, Kind> = {
  S: { components: [{ type: 'spawn-point' }] },
  E: { components: [hand, does(end)] },
  K: { components: [hand, does({ type: 'give-item', itemId: 'key' })] },
  G: { components: [body, hand], states: opens(hasKey) },
  D: { components: [on('walk-onto'), leadsTo('two')] },
  B: { components: [body] },
}

/** Maps drawn with letters: `#` wall, `~` water, `O` a well, `.` free, any other letter the thing of that name. */
function why(
  drawn: Record<string, string[]>,
  { things = {}, ...more }: { things?: Record<string, Kind> } & Partial<GameProjectData> = {},
): EndAnswer {
  const kinds = { ...THINGS, ...things }
  const entityLibrary = Object.entries(kinds).map(([id, kind]) => ({ id, name: id, ...kind }))
  const maps = Object.entries(drawn).map(([id, rows]) => {
    const cells = rows.flatMap((row, y) => [...row].map((letter, x) => ({ letter, x, y })))
    const sprites = cells.flatMap(({ letter, x, y }) => {
      const spriteId = { '#': WALL, '~': LAKE, O: WELL }[letter]
      return spriteId ? [{ x, y, spriteSetId: 's', spriteId }] : []
    })
    const objectPlacements = cells
      .filter(({ letter }) => letter in kinds)
      .map(({ letter, x, y }) => ({ id: `${id}:${letter}`, defId: letter, tileX: x, tileY: y }))
    const layers = [{ id: 'l', visible: true, sprites }]
    return {
      mapData: { id, columns: rows[0].length, rows: rows.length, layers, objectPlacements },
      tileMaps: () => [],
      getTileMapForLayer: () => undefined,
      getSpriteSetResource: () => sheet,
    } as unknown as MapResource
  })
  const project = {
    startup: { initialMapId: 'one' },
    maps: maps.map(({ mapData }) => ({ id: mapData.id })),
    entityLibrary,
    items: [{ id: 'key', name: 'Key', kind: 'key' }],
    ...more,
  } as unknown as GameProjectData
  return atOnce(whyNoEnd({ project, maps }))
}

/** The reason in a few words. */
const short = (found: EndAnswer): string | null => {
  if (!found) return null
  if (found.why === 'none-yet') return found.shut ? `no end, and ${short(found.shut.waits)}` : 'no end'
  if (found.why === 'side-gate') return short(found.shut.waits)
  if (found.why === 'wall') return `wall ${found.place.placementId}${found.endMapId ? ` to ${found.endMapId}` : ''}`
  if (found.why === 'no-way') return `no way from ${found.lastMapId} to ${found.endMapId}`
  const { asker, giver, givenAt } = found
  return `${asker.placementId ?? asker.owner.id} waits, ${giver}${givenAt ? ` ${givenAt.placementId}` : ''}`
}
const flag = (id: string): Pick<GameProjectData, 'flags'> => ({
  flags: [{ id, name: id, kind: 'yes-no', scope: 'game', initial: false }],
})

export default async () => {
  await describe('the end of a game', async () => {
    await it('is not there yet in a game without one, or with one that stands nowhere', async () => {
      expect(short(why({ one: ['S.#.'] }))).toBe('no end')
      expect(short(why({ one: ['KSG..'] }))).toBe('no end')
    })

    await it('is not needed to find a gate that never opens', async () => {
      const F: Kind = { components: [hand, does(when(hasKey, { type: 'set-flag', flag: 'open', value: true }))] }
      const G: Kind = { components: [body, hand], states: opens({ flag: 'open' }) }
      expect(short(why({ one: ['S.G..'] }, { things: { G }, ...flag('open') }))).toBe('no end, and one:G waits, nobody')
      expect(short(why({ one: ['S.G.K'] }))).toBe('no end, and one:G waits, behind one:K')
      expect(short(why({ one: ['S.G.#K'] }))).toBe('no end, and one:G waits, apart one:K')
      expect(short(why({ one: ['KFSG.'] }, { things: { F, G }, ...flag('open') }))).toBe('no end')
      // What nobody gives at all has a row of its own.
      expect(short(why({ one: ['S.G..'] }))).toBe('no end')
      // The plainest reason first: nobody opens H, and the key for G lies behind it.
      const H: Kind = { components: [body, hand], states: opens({ flag: 'open' }) }
      expect(short(why({ one: ['.G.S.H.K'] }, { things: { H }, ...flag('open') }))).toBe(
        'no end, and one:H waits, nobody',
      )
      // Out of the hero's sight: nothing is said of what they never get to.
      expect(short(why({ one: ['S.#.G'] }, { things: { G }, ...flag('open') }))).toBe('no end')
      // The key comes from a part that is switched off, which has a row of its own.
      const K: Kind = { components: [{ type: 'hostile', dropItemId: 'key' }] }
      expect(
        short(why({ one: ['KS.G.'] }, { things: { K }, gameSystems: { 'combat-action': { enabled: false } } })),
      ).toBe('no end')
    })

    await it('can be reached, and a side gate never opens all the same', async () => {
      const locked: Kind = { components: [body, hand], states: opens({ flag: 'open' }) }
      const G = { things: { G: locked }, ...flag('open') }
      expect(short(why({ one: ['ES.G..'] }, G))).toBe('one:G waits, nobody')
      expect(short(why({ one: ['ES.G.K'] }))).toBe('one:G waits, behind one:K')
      expect(short(why({ one: ['ES.G.#K'] }))).toBe('one:G waits, apart one:K')
      expect(why({ one: ['EKS.G..'] })).toBe(null)
      // What opens it may lie behind whoever ends the game, too: nobody has to end it at once.
      expect(why({ one: ['S.G..', 'E..D.'], two: ['K'] })).toBe(null)
      // What nobody gives at all has a row of its own, and so has a part that is switched off.
      expect(why({ one: ['ES.G..'] })).toBe(null)
      const K: Kind = { components: [{ type: 'hostile', dropItemId: 'key' }] }
      expect(why({ one: ['KSEG.'] }, { things: { K }, gameSystems: { 'combat-action': { enabled: false } } })).toBe(
        null,
      )
    })

    await it('is out of reach behind a wall, and in reach around it', async () => {
      expect(short(why({ one: ['S.#.E'] }))).toBe('wall one:E')
      expect(why({ one: ['S.#.E', '.....'] })).toBe(null)
      // Talking goes across a corner, but not through two walls.
      expect(why({ one: ['S#', '#E'] })).toBe(null)
    })

    await it('is out of reach with somebody who stands still behind a wall, not with one who goes about', async () => {
      const E = (behavior: string): Kind => ({ components: [{ type: 'npc-route', behavior }, hand, does(end)] })
      expect(short(why({ one: ['S.#.E'] }, { things: { E: E('still') } }))).toBe('wall one:E')
      expect(why({ one: ['S.#.E'] }, { things: { E: E('route') } })).toBe(null)
    })

    await it('has something in the way that never moves, unless a step takes it away', async () => {
      expect(short(why({ one: ['SB.E'] }))).toBe('wall one:E')
      const helper = (step: Step) => ({ things: { H: { components: [hand, does(step)] } } })
      for (const type of ['go-away', 'move-route', 'friend-join']) {
        const step = { type, target: 'placement', targetPlacementId: 'one:B', steps: [] }
        expect(why({ one: ['HSB.E'] }, helper(step))).toBe(null)
      }
      const person = (behavior?: string) => ({
        components: [body, { type: 'movement' }, { type: 'npc-route', behavior }],
      })
      expect(why({ one: ['SB.E'] }, { things: { B: person('wander') } })).toBe(null)
      expect(short(why({ one: ['SB.E'] }, { things: { B: person() } }))).toBe('wall one:E')
      const sometimes = { type: 'presence', when: { flag: 'day' } }
      expect(why({ one: ['SB.E'] }, { things: { B: { components: [body, sometimes] } } })).toBe(null)
    })

    await describe('behind something that is there only at times', async () => {
      const there = (when: Condition, ...more: ComponentData[]): Kind => ({
        components: [{ type: 'presence', when }, body, ...more],
      })
      const shut: Condition = { type: 'flag-is', flag: 'open', equals: false }
      const sets = (id: string, value: boolean | number = true): Step => ({ type: 'set-flag', flag: id, value })
      const counts: Pick<GameProjectData, 'flags'> = {
        flags: [{ id: 'n', name: 'n', kind: 'number', scope: 'game', initial: 0 }],
      }

      await it('cannot be reached when nothing ever takes it away', async () => {
        const B = there(shut)
        expect(short(why({ one: ['SB.E'] }, { things: { B }, ...flag('open') }))).toBe('one:B waits, nobody')
        expect(
          short(
            why({ one: ['S.BLE'] }, { things: { B, L: { components: [hand, does(sets('open'))] } }, ...flag('open') }),
          ),
        ).toBe('one:B waits, behind one:L')
        // It is there from the start and nobody says otherwise: a wall, as far as the hero can tell.
        const always = there({ type: 'counter', flag: 'n', op: '=', value: 0 })
        expect(short(why({ one: ['SB.E'] }, { things: { B: always }, ...counts }))).toBe('wall one:E')
      })

      await it('names the key it asks for, and not what it remembers of it', async () => {
        const B = there(shut, hand, does(when(hasKey, sets('open'))))
        const found = why({ one: ['SB.E'] }, { things: { B }, ...flag('open') })
        expect(short(found)).toBe('one:B waits, nobody')
        expect(found && 'leaf' in found && found.leaf).toStrictEqual(hasKey)
        expect(why({ one: ['KSB.E'] }, { things: { B }, ...flag('open') })).toBe(null)
        expect(short(why({ one: ['SB.EK'] }, { things: { B }, ...flag('open') }))).toBe('one:B waits, behind one:K')
        const gone = there({ type: 'not', of: hasKey } as Condition)
        expect(why({ one: ['KSB.E'] }, { things: { B: gone } })).toBe(null)
        expect(short(why({ one: ['SB.E'] }, { things: { B: gone } }))).toBe('one:B waits, nobody')
      })

      await it('can be reached when it may be gone, whatever else it takes', async () => {
        const ends = (
          when: Condition,
          helper: Step = { type: 'wait' },
          more: Partial<GameProjectData> = flag('open'),
        ) => why({ one: ['HSB.E'] }, { things: { B: there(when), H: { components: [hand, does(helper)] } }, ...more })
        expect(ends(shut, sets('open'))).toBe(null)
        // Not there as the game begins.
        expect(ends({ type: 'flag-is', flag: 'open', equals: true })).toBe(null)
        expect(ends({ type: 'all', of: [shut, { type: 'flag-is', flag: 'open' }] })).toBe(null)
        // One of two is enough for "all", and "any" needs both.
        const never: Condition = { type: 'flag-is', flag: 'never', equals: false }
        const two = { flags: [...(flag('open').flags ?? []), ...(flag('never').flags ?? [])] }
        expect(ends({ type: 'all', of: [shut, never] }, sets('open'), two)).toBe(null)
        expect(short(ends({ type: 'any', of: [shut, never] }, sets('open'), two))).toBe('one:B waits, nobody')
        // Counted, or set to another number.
        const none: Condition = { type: 'counter', flag: 'n', op: '=', value: 0 }
        expect(ends(none, { type: 'change-counter', flag: 'n', by: 1 }, counts)).toBe(null)
        expect(ends(none, sets('n', 2), counts)).toBe(null)
        expect(ends({ type: 'talked-to', entityId: 'H', equals: false })).toBe(null)
        // What this app cannot follow, and what the project does not have.
        expect(ends(shut, undefined, {})).toBe(null)
        expect(ends(hasKey)).toBe(null)
        expect(ends({ type: 'has-gold', amount: 5, equals: false })).toBe(null)
        expect(ends({ type: 'players', atLeast: 2, equals: false })).toBe(null)
      })

      await it('can be reached when a step takes it away, or it goes about', async () => {
        const away: Step = { type: 'go-away', target: 'placement', targetPlacementId: 'one:B' }
        const H = { components: [hand, does(away)] }
        expect(why({ one: ['HSB.E'] }, { things: { B: there(shut), H }, ...flag('open') })).toBe(null)
        const B = there(shut, { type: 'npc-route', behavior: 'wander' })
        expect(why({ one: ['SB.E'] }, { things: { B }, ...flag('open') })).toBe(null)
      })

      await it('is a gate that opens by a state, or by being gone', async () => {
        const G = { ...there(shut, hand), states: opens(hasKey) }
        const L = { components: [hand, does(sets('open'))] }
        expect(why({ one: ['KSG.E'] }, { things: { G }, ...flag('open') })).toBe(null)
        expect(why({ one: ['LSG.E'] }, { things: { G, L }, ...flag('open') })).toBe(null)
        expect(short(why({ one: ['SG.E'] }, { things: { G }, ...flag('open') }))).toBe('one:G waits, nobody')
      })
    })

    await it('is behind a stone the hero lifts, as long as nothing else has the button there', async () => {
      const stone = (...more: ComponentData[]) => ({ L: { components: [body, hand, { type: 'carriable' }, ...more] } })
      const carrying = { gameSystems: { carrying: { enabled: true } } }
      expect(short(why({ one: ['S.LLE'] }, { things: stone(), ...carrying }))).toBe(null)
      // What is only read the other button lifts.
      const read = stone(does({ type: 'show-text', text: 'Mind the geese' }))
      expect(short(why({ one: ['S.L.E'] }, { things: read, ...carrying }))).toBe(null)
      const says = stone(does({ type: 'show-text', text: 'So heavy!', speaker: 'Mia' }))
      expect(short(why({ one: ['S.L.E'] }, { things: says, ...carrying }))).toBe('wall one:E')
    })

    await it('is across water one can swim in, when the game has swimming', async () => {
      expect(short(why({ one: ['S~~E'] }))).toBe('wall one:E')
      expect(why({ one: ['S~~E'] }, { gameSystems: { swimming: { enabled: true } } })).toBe(null)
      // Nobody gets through a well, whoever swims.
      expect(short(why({ one: ['SOE'] }, { gameSystems: { swimming: { enabled: true } } }))).toBe('wall one:E')
    })

    await it('is behind a gate whose key somebody has', async () => {
      expect(why({ one: ['KSG.E'] })).toBe(null)
      expect(why({ one: ['S.G.E', '.....'] })).toBe(null)
      // With a tree painted on the gate as well: an open one is a way through.
      expect(why({ one: ['KSG.E'] }, { things: { G: { ...THINGS.G, states: opens() } } })).toBe(null)
    })

    await it('waits for a key that lies behind its own gate', async () => {
      expect(short(why({ one: ['S.GKE'] }))).toBe('one:G waits, behind one:K')
      expect(short(why({ one: ['S.G.D'], two: ['...', 'K.E'] }))).toBe('one:G waits, behind two:K')
    })

    await it('waits for a key nobody gives, or somebody behind walls', async () => {
      expect(short(why({ one: ['S.G.E'] }))).toBe('one:G waits, nobody')
      expect(short(why({ one: ['S.G.E#.K'] }))).toBe('one:G waits, apart one:K')
    })

    await it('takes a key that is dropped, sold, on the ground or given by a routine', async () => {
      const ways: Kind[] = [
        { components: [{ type: 'item', itemId: 'key' }, on('walk-onto')] },
        { components: [{ type: 'hostile', dropItemId: 'key' }] },
        { components: [{ type: 'shop', stock: [{ itemId: 'key', price: 5 }] }, hand] },
        { components: [hand, does({ type: 'call-routine', routineId: 'gift' })] },
        {
          components: [
            on('auto'),
            does({ type: 'ask', options: [{ id: 'a', actions: [{ id: 'g', type: 'give-item', itemId: 'key' }] }] }),
          ],
        },
      ]
      const routines = [{ id: 'gift', name: 'Gift', actions: [{ id: 'g', type: 'give-item', itemId: 'key' }] }]
      for (const K of ways) expect(why({ one: ['KSG.E'] }, { things: { K }, routines } as never)).toBe(null)
    })

    await it('is given something from as far away as it hears a hero, also over water', async () => {
      const K = (tiles?: number): Kind => ({
        components: [{ ...on('near'), ...(tiles && { tiles }) }, does({ type: 'give-item', itemId: 'key' })],
      })
      const over = (water: string, thing: Kind) =>
        why({ one: ['S.G.E', '.####', '.####', `.${water}K`] }, { things: { K: thing } })
      expect(over('~', K())).toBe(null)
      expect(short(over('~~', K()))).toBe('one:G waits, apart one:K')
      expect(over('~~', K(3))).toBe(null)
      expect(short(over('~', K(1)))).toBe('one:G waits, apart one:K')
    })

    await it('is through at once with routines that call each other again and again', async () => {
      const call = (routineId: string) => ['a', 'b', 'c'].map((id) => ({ id, type: 'call-routine', routineId }))
      const routines = Array.from({ length: 40 }, (_, i) => ({
        id: `r${i}`,
        name: 'R',
        actions: call(`r${(i + 1) % 40}`),
      }))
      const R: Kind = { components: [hand, does(...call('r0'))] }
      expect(short(why({ one: ['RS#.E'] }, { things: { R }, routines } as never))).toBe('wall one:E')
    })

    await it('names the first thing that is missing, not what comes of it', async () => {
      const F: Kind = { components: [hand, does(when(hasKey, { type: 'set-flag', flag: 'open', value: true }))] }
      const G: Kind = { components: [body, hand], states: opens({ flag: 'open' }) }
      expect(why({ one: ['KFSG.E'] }, { things: { F, G }, ...flag('open') })).toBe(null)
      expect(short(why({ one: ['.FSG.E'] }, { things: { F, G }, ...flag('open') }))).toBe('one:F waits, nobody')
      expect(short(why({ one: ['..SG.E'] }, { things: { G }, ...flag('open') }))).toBe('one:G waits, nobody')
      expect(short(why({ one: ['..SGFE'] }, { things: { F: K_FLAG, G }, ...flag('open') }))).toBe(
        'one:G waits, behind one:F',
      )
    })

    await it('opens one gate of a kind, and not every other with it', async () => {
      const own = { flags: [{ id: 'open', name: 'Open', kind: 'yes-no', scope: 'thing', initial: false }, ...SWITCHES] }
      // Two of the same gate: each has its own switch, and remembers by itself that it is open.
      const gate = (waitsFor: string): Kind => ({
        components: [body, hand, does(when({ flag: waitsFor }, { type: 'set-flag', flag: 'open', value: true }))],
        states: opens({ flag: 'open' }),
      })
      const press = (id: string): Kind => ({ components: [hand, does({ type: 'set-flag', flag: id, value: true })] })
      const things = { G: gate('one'), H: gate('two'), W: press('one'), V: press('two') }
      const two = (row: string) => short(why({ one: [row] }, { things, ...own } as never))
      expect(two('SWVG.H.E')).toBe(null)
      expect(two('SWG.VH.E')).toBe(null)
      expect(two('SW.G.H.E')).toBe('one:H waits, nobody')
      expect(two('SV.G.H.E')).toBe('one:G waits, nobody')
      expect(two('SW.G.HVE')).toBe('one:H waits, behind one:V')
      // One switch for both, which is remembered once for all.
      expect(short(why({ one: ['SW.G.H.E'] }, { things: { ...things, H: gate('one') }, ...own } as never))).toBe(null)
    })

    await it('knows what a thing remembers for itself in a scene it starts, and what an item remembers for all', async () => {
      const flags = [{ id: 'open', name: 'Open', kind: 'yes-no', scope: 'thing', initial: false }]
      const set: Step = { id: 'f', type: 'set-flag', flag: 'open', value: true }
      const routines = [{ id: 'r', name: 'R', actions: [set] }]
      const G: Kind = { components: [body, hand], states: opens({ flag: 'open' }) }
      const calls: Kind = {
        components: [body, hand, does({ type: 'call-routine', routineId: 'r' })],
        states: G.states,
      }
      const more = { flags, routines }
      expect(why({ one: ['SG.E'] }, { things: { G: calls }, ...more } as never)).toBe(null)
      expect(short(why({ one: ['CSG.E'] }, { things: { G, C: calls }, ...more } as never))).toBe('one:G waits, nobody')
      const items = [{ id: 'key', name: 'Key', kind: 'key', use: { actions: [set] } }]
      expect(why({ one: ['KSG.E'] }, { things: { G }, ...more, items } as never)).toBe(null)
    })

    await it('waits for somebody who comes along, or who is there only after that', async () => {
      const E: Kind = { components: [hand, does(when({ type: 'comes-along', entityId: 'F' }, end))] }
      const F: Kind = { components: [hand, does({ type: 'friend-join', target: 'this' })] }
      expect(why({ one: ['FSE'] }, { things: { E, F } })).toBe(null)
      expect(short(why({ one: ['F##SE'] }, { things: { E, F } }))).toBe('one:E waits, apart one:F')
      const late: Kind = { components: [{ type: 'presence', when: hasKey }, hand, does(end)] }
      expect(why({ one: ['KSE'] }, { things: { E: late } })).toBe(null)
      expect(short(why({ one: ['.SE'] }, { things: { E: late } }))).toBe('one:E waits, nobody')
    })

    await it('asks why somebody with the key is not there', async () => {
      const K: Kind = { components: [{ type: 'presence', when: { flag: 'open' } }, ...THINGS.K.components] }
      expect(short(why({ one: ['KSG.E'] }, { things: { K }, ...flag('open') }))).toBe('one:K waits, nobody')
    })

    await it('waits for an answer only somebody the hero gets to asks for', async () => {
      const ask = (then: Step[] = []): Step => ({
        id: 'q',
        type: 'ask',
        prompt: 'May I?',
        options: [
          { id: 'yes', label: 'Yes', actions: then },
          { id: 'no', label: 'No', actions: [] },
        ],
      })
      const heard = (askedBy: AskedBy, optionId: string | null): Kind => ({
        components: [hand, does(when({ type: 'answered', askedBy, askId: 'q', optionId }, end))],
      })
      const Q: Kind = { components: [hand, does(ask())] }
      const E = heard({ kind: 'thing', id: 'Q' }, 'yes')
      expect(why({ one: ['QSE'] }, { things: { E, Q } })).toBe(null)
      expect(short(why({ one: ['.SE'] }, { things: { E, Q } }))).toBe('one:E waits, nobody')
      expect(short(why({ one: ['Q##SE'] }, { things: { E, Q } }))).toBe('one:E waits, apart one:Q')
      // Nobody has asked yet: so it begins.
      expect(why({ one: ['.SE'] }, { things: { E: heard({ kind: 'thing', id: 'Q' }, null), Q } })).toBe(null)
      // A gate opened by the answer, and the one who asks behind it.
      const G: Kind = {
        components: [body, hand],
        states: opens({ type: 'answered', askedBy: { kind: 'thing', id: 'Q' }, askId: 'q', optionId: 'no' }),
      }
      expect(short(why({ one: ['S.GQE'] }, { things: { G, Q } }))).toBe('one:G waits, behind one:Q')
      // An answer that is gone has a row of its own.
      expect(why({ one: ['.SE'] }, { things: { E: heard({ kind: 'thing', id: 'Q' }, 'maybe'), Q } })).toBe(null)
      // In a scene, whoever starts it.
      const routines = [{ id: 'r', name: 'R', actions: [ask()] }]
      const inScene = { E: heard({ kind: 'routine', id: 'r' }, 'yes') }
      const C: Kind = { components: [hand, does({ type: 'call-routine', routineId: 'r' })] }
      expect(why({ one: ['CSE'] }, { things: { ...inScene, C }, routines } as never)).toBe(null)
      expect(short(why({ one: ['C##SE'] }, { things: { ...inScene, C }, routines } as never))).toBe(
        'one:E waits, apart one:C',
      )
    })

    await it('waits for a task as long as for what the task asks', async () => {
      const E: Kind = { components: [hand, does(when({ type: 'task-done', taskId: 'find' }, end))] }
      const tasks = [{ id: 'find', title: 'Find it', doneWhen: hasKey }]
      const more = { things: { E }, tasks, gameSystems: { tasks: { enabled: true } } }
      expect(why({ one: ['KSE'] }, more)).toBe(null)
      expect(short(why({ one: ['.SE'] }, more))).toBe('find waits, nobody')
    })

    await it('is on another map: through its door, by a step, or not at all', async () => {
      expect(why({ one: ['S.D'], two: ['.E'] })).toBe(null)
      expect(short(why({ one: ['S.##D'], two: ['.E'] }))).toBe('wall one:D to two')
      expect(short(why({ one: ['S..'], two: ['.E'] }))).toBe('no way from one to two')
      const step: Step = { type: 'teleport', targetMapId: 'two', targetTileX: 0, targetTileY: 0 }
      const T: Kind = { components: [hand, does({ type: 'repeat', times: 2, actions: [{ id: 'r', ...step }] })] }
      expect(why({ one: ['ST.'], two: ['.E'] }, { things: { T } })).toBe(null)
      // A door towards a door: the wall is before the first one.
      const F: Kind = { components: [on('walk-onto'), leadsTo('three')] }
      expect(short(why({ one: ['S.##D'], two: ['.F'], three: ['.E'] }, { things: { F } }))).toBe('wall one:D to three')
    })

    await it('says nothing where it is not certain', async () => {
      const newer: Kind = { components: [hand, does({ type: 'dance' })] }
      expect(why({ one: ['NS#.E'] }, { things: { N: newer } })).toBe(null)
      expect(why({ one: ['S.#.E'] }, { maps: [{ id: 'one' }, { id: 'not open' }] } as never)).toBe(null)
      expect(why({ one: ['S.#.E'] }, { startup: { initialMapId: 'gone' } } as never)).toBe(null)
      // A walk through walls can end anywhere.
      const ghost = does({ type: 'move-route', target: 'player', throughWalls: true, steps: [] })
      expect(why({ one: ['HS#.#E'] }, { things: { H: { components: [hand, ghost] } } })).toBe(null)
      // Nobody can say from where a flag of a newer kind comes.
      const G: Kind = { components: [body], states: opens({ flag: 'unknown' }) }
      expect(why({ one: ['S.G.E'] }, { things: { G } })).toBe(null)
    })

    await it('has no end yet, whatever a step of a newer app does', async () => {
      const N: Kind = { components: [hand, does({ type: 'dance' })] }
      expect(why({ one: ['NS.'] }, { things: { N } })).toStrictEqual({ why: 'none-yet', shut: null })
      const calls: Kind = { components: [hand, does({ type: 'call-routine', routineId: 'r' })] }
      const routines = [{ id: 'r', name: 'Last', actions: [{ id: 'e', ...end }] }]
      expect(why({ one: ['NSR'] }, { things: { N, R: calls }, routines } as never)).toBe(null)
    })

    await it('leaves a game system that is off to its own row', async () => {
      const K: Kind = { components: [{ type: 'hostile', dropItemId: 'key' }] }
      const E: Kind = { components: [hand, does(when(hasKey, end))] }
      expect(why({ one: ['KSE'] }, { things: { K, E }, gameSystems: { 'combat-action': { enabled: false } } })).toBe(
        null,
      )
    })

    await it('is looked for from where the hero really begins, on a map without a start', async () => {
      // On the free tile nearest to the middle, where nobody stands and no enemy sees them.
      expect(short(why({ one: ['..#.E'] }))).toBe('wall one:E')
      const seen = { one: ['E...#..H...'] }
      const H = (more: ComponentData[] = []): Kind => ({ components: [...more] })
      expect(short(why(seen, { things: { H: H() } }))).toBe('wall one:E')
      expect(why(seen, { things: { H: H([{ type: 'hostile', behavior: 'chase', aggroTiles: 2 }]) } })).toBe(null)
      const back: Kind = { components: [on('walk-onto'), leadsTo('one')] }
      expect(short(why({ one: ['..#.E'], two: ['R'] }, { things: { R: back } }))).toBe('wall one:E')
      // The door comes out in a wall, so they begin near the middle.
      expect(why({ one: ['#.#.E.'], two: ['R'] }, { things: { R: back } })).toBe(null)
    })

    await it('comes by using an item, for whoever can get it', async () => {
      const items = [{ id: 'key', name: 'Key', kind: 'key', use: { actions: [{ id: 'e', type: 'end-game' }] } }]
      expect(why({ one: ['SK'] }, { items } as never)).toBe(null)
      expect(short(why({ one: ['S.##K'] }, { items } as never))).toBe('wall one:K')
    })
  })
}

const SWITCHES = ['one', 'two'].map((id) => ({ id, name: id, kind: 'yes-no', scope: 'game', initial: false }))
const K_FLAG: Kind = { components: [hand, does({ type: 'set-flag', flag: 'open', value: true })] }
