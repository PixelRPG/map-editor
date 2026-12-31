import { describe, expect, it } from '@gjsify/unit'
import type { ActionData, ComponentData, Condition, FlagData, GameProjectData } from '@pixelrpg/engine'

import { atOnce, type EndAnswer, whyNoEnd } from './can-be-finished.ts'
import { does, drawnGame, type Kind, on, plate, type Step, sets } from './drawn-game.fixture.ts'
import { type ForSeveral, forSeveral } from './for-several.ts'
import { readWorld } from './reach-world.ts'

const DOWN: Condition = { flag: 'down' }
const LOCKED: Step[] = [{ type: 'show-text', text: 'It is locked.' }, { type: 'stop' }]
const unless = (condition: Condition, otherwise: Step[], then: Step[] = []): Step => ({
  type: 'if',
  condition,
  // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
  then: then.map((step, i) => ({ id: `t${i}`, ...step })),
  otherwise: otherwise.map((step, i) => ({ id: `o${i}`, ...step })),
})
const leads: ComponentData = { type: 'teleport', targetMapId: 'cave', targetTileX: 0, targetTileY: 0 }
/** A door as "Needs a key or a switch" locks one. */
const locked = (condition: Condition, ...more: Step[]): Kind => ({
  components: [on('walk-onto'), leads, does(unless(condition, LOCKED), ...more)],
})
/** One of the shelf: it is in the way, and remembers that it was opened. */
const wooden: Kind = {
  components: [{ type: 'collision' }, on('action-button'), leads, does(unless(DOWN, LOCKED, [sets('door-open')]))],
  states: [{ id: 'open', when: { flag: 'door-open' }, components: [{ type: 'collision', blocking: false }, does()] }],
}

const THINGS: Record<string, Kind[]> = {
  S: [{ components: [{ type: 'spawn-point' }] }],
  E: [{ components: [on('action-button'), does({ type: 'end-game' })] }],
  P: plate('down'),
  D: [locked(DOWN)],
  W: [wooden],
}
const FLAGS = [...['down', 'other'].map((id) => ({ id, scope: 'game' })), { id: 'door-open', scope: 'thing' }].map(
  (flag) => ({ ...flag, name: flag.id, kind: 'yes-no', initial: false }),
) as FlagData[]

type Things = Record<string, Kind[]>
const gameOf = (yard: string[], things: Things = {}, more: Partial<GameProjectData> = {}) =>
  drawnGame({ yard, cave: ['..E'] }, { ...THINGS, ...things }, { flags: FLAGS, ...more })

/** Why nobody gets to the end, or which door never opens. */
function why(yard: string[], things?: Things, more?: Partial<GameProjectData>): string | null {
  const found: EndAnswer = atOnce(whyNoEnd(gameOf(yard, things, more)))
  if (!found) return null
  if (found.why === 'side-gate') {
    const { gate, waits, isByStep } = found.shut
    return `${gate.placementId} ${isByStep ? 'takes nowhere' : 'never opens'}, ${waits.giver}`
  }
  if (found.why !== 'waits') return found.why
  return `${found.asker.placementId} waits, ${found.giver}${found.givenAt ? ` ${found.givenAt.placementId}` : ''}`
}

/** What a door asks of those who play together. */
function held(yard: string[], things?: Things, players = 1): string[] {
  const gameSystems = { 'game-ui': { enabled: true, config: { players } } }
  const world = atOnce(readWorld(gameOf(yard, things, { gameSystems })))
  if (!world) throw new Error('the game cannot be read')
  const { shortOf, elsewhere, alone }: ForSeveral = atOnce(forSeveral(world))
  return [
    ...shortOf.map(({ gate, plate, needs }) => `${gate.placementId} by ${plate.placementId}, ${needs}`),
    ...elsewhere.map(({ gate }) => `${gate.placementId} elsewhere`),
    ...(alone ? [`alone: ${alone.place.placementId}`] : []),
  ]
}

const stays = (flag: string): Kind[] => [{ components: [on('walk-onto'), does(sets(flag))] }]

export default async () => {
  await describe('a door that is locked', async () => {
    await it('never opens when nothing in the game sets its flag', async () => {
      expect(why(['S..D'])).toBe('D0 waits, nobody')
      expect(why(['S..W'])).toBe('W0 waits, nobody')
      // The way to the end leads past it.
      expect(why(['ES.D'])).toBe('D0 never opens, nobody')
      expect(why(['ES.W'])).toBe('W0 never opens, nobody')
    })

    await it('never opens when the hero does not get to the plate for it', async () => {
      const P = stays('down')
      expect(why(['S.#P', '..#.', '..D#'], { P })).toBe('D0 waits, apart P0')
      expect(why(['S..D', '####', 'P...'], { P })).toBe('D0 waits, apart P0')
      expect(why(['S.PD'], { P })).toBe(null)
      // What opens it is behind it.
      const things = { X: [{ components: [on('action-button'), does(sets('down'))] }] }
      const { project, maps } = drawnGame({ yard: ['S.D'], cave: ['.XE'] }, { ...THINGS, ...things }, { flags: FLAGS })
      const found = atOnce(whyNoEnd({ project, maps }))
      expect(found?.why === 'waits' && found.giver).toBe('behind')
    })

    await it('is none when it may let somebody through all the same', async () => {
      const kinds: Kind[] = [
        // Nothing keeps the hero on this side.
        { components: [on('walk-onto'), leads, does(unless(DOWN, [LOCKED[0]]))] },
        // Only the first time.
        { components: [on('walk-onto'), leads, does({ ...unless(DOWN, LOCKED), once: true })] },
        locked({ type: 'any', of: [DOWN, { flag: 'other', equals: false }] }),
        locked({ type: 'not', of: DOWN }),
        // A flag the game does not know, and a scene that is not there.
        locked({ flag: 'gone' }),
        { components: [on('walk-onto'), leads, does({ type: 'call-routine', routineId: 'gone' })] },
        // It leads somewhere by a step as well.
        {
          components: [on('walk-onto'), leads, does({ ...leads, targetMapId: 'cave' }, unless(DOWN, LOCKED))],
        },
      ]
      for (const kind of kinds) expect(why(['S..D'], { D: [kind] })).toBe(null)
      // Everything that sets it counts, wherever that is.
      const actions = [{ id: 'a', ...sets('down') }] as unknown as ActionData[]
      const items = [{ id: 'horn', name: 'Horn', kind: 'thing', use: { actions } }] as GameProjectData['items']
      const H = [{ components: [{ type: 'item', itemId: 'horn' }, on('walk-onto')] }]
      expect(why(['S.HD'], { H }, { items })).toBe(null)
    })

    await it('is looked into through a scene it runs', async () => {
      const routines = [
        { id: 'r', name: 'r', actions: [{ id: 'i', ...unless(DOWN, LOCKED) }] },
      ] as unknown as GameProjectData['routines']
      const D = [{ components: [on('walk-onto'), leads, does({ type: 'call-routine', routineId: 'r' })] }]
      expect(why(['S..D'], { D }, { routines })).toBe('null waits, nobody')
      expect(why(['S.PD'], { D, P: stays('down') }, { routines })).toBe(null)
    })

    await it('is none when a scene it runs takes the hero away', async () => {
      const routines = [
        { id: 'r', name: 'r', actions: [{ id: 'c', type: 'call-routine', routineId: 's' }] },
        { id: 's', name: 's', actions: [{ id: 't', ...leads, targetMapId: 'cave' }] },
      ] as unknown as GameProjectData['routines']
      const D = [
        { components: [on('walk-onto'), leads, does({ type: 'call-routine', routineId: 'r' }, unless(DOWN, LOCKED))] },
      ]
      expect(why(['ES.D'], { D }, { routines })).toBe(null)
    })

    await it('looks at each scene once, however often others run it', async () => {
      const call = (n: number, id: string) => ({ id, type: 'call-routine', routineId: `r${n}` })
      const chain = (last: Step[]) =>
        Array.from({ length: 40 }, (_, n) => ({
          id: `r${n}`,
          name: `r${n}`,
          actions: n === 39 ? last : [call(n + 1, 'a'), call(n + 1, 'b')],
        })) as unknown as GameProjectData['routines']
      const D = [{ components: [on('walk-onto'), leads, does({ type: 'call-routine', routineId: 'r0' })] }]
      expect(why(['S..D'], { D }, { routines: chain([]) })).toBe(null)
      expect(why(['S..D'], { D }, { routines: chain([{ id: 'i', ...unless(DOWN, LOCKED) }]) })).toBe(
        'null waits, nobody',
      )
      // One that comes back to itself is passed over.
      expect(why(['S..D'], { D }, { routines: chain([call(0, 'a')] as Step[]) })).toBe(null)
    })

    await it('is no door before a state makes it one', async () => {
      const D = [{ components: [on('walk-onto')], states: [{ id: 'there', when: DOWN, components: [leads] }] }]
      expect(why(['ES.D'], { D })).toBe('D0 never opens, nobody')
      expect(why(['S.PD'], { D })).toBe(null)
    })

    await it('says nothing of one that is meant to stay shut', async () => {
      const D = [{ components: [on('walk-onto'), leads, does(...LOCKED)] }]
      expect(why(['ES.D'], { D })).toBe(null)
    })
  })

  await describe('somebody whose step takes the hero to another place', async () => {
    const over: Step = { type: 'teleport', targetMapId: 'cave', targetTileX: 0, targetTileY: 0 }
    const ferry = (condition: Condition, otherwise: Step[] = [LOCKED[0]]): Kind => ({
      components: [on('action-button'), does(unless(condition, otherwise, [over]))],
    })
    const F = [ferry(DOWN)]

    await it('is told when they wait for what the hero cannot do', async () => {
      // The end is on this side, so nothing else says so.
      expect(why(['ES.F'], { F })).toBe('F0 takes nowhere, nobody')
      expect(why(['ES#P', '..##', '..F.'], { F, P: stays('down') })).toBe('F0 takes nowhere, apart')
      expect(why(['ESPF'], { F, P: stays('down') })).toBe(null)
    })

    await it('is told of a scene they run, too', async () => {
      const routines = [
        { id: 'r', name: 'r', actions: [{ id: 'i', ...unless(DOWN, [], [over]) }] },
      ] as unknown as GameProjectData['routines']
      const runs = [{ components: [on('action-button'), does({ type: 'call-routine', routineId: 'r' })] }]
      expect(why(['ES.F'], { F: runs }, { routines })).toBe('F0 takes nowhere, nobody')
      expect(why(['ESPF'], { F: runs, P: stays('down') }, { routines })).toBe(null)
    })

    await it('is not told when they may do it all the same', async () => {
      const kinds: Kind[] = [
        // To one place or to another.
        ferry(DOWN, [over]),
        ferry({ type: 'not', of: DOWN }),
        ferry({ type: 'any', of: [DOWN, { flag: 'other', equals: false }] }),
        // A flag the game does not know, coins, and a way that is not filled in yet.
        ferry({ flag: 'gone' }),
        ferry({ type: 'has-gold', amount: 5 }),
        { components: [on('action-button'), does(unless(DOWN, [], [{ ...over, targetMapId: '' }]))] },
        // It stops before, whatever happens: that is meant so.
        { components: [on('action-button'), does({ type: 'stop' }, over)] },
      ]
      for (const kind of kinds) expect(why(['ES.F'], { F: [kind] })).toBe(null)
      // Nobody gets to them, which is another row.
      expect(why(['ES#F'], { F })).toBe(null)
    })

    await it('comes after a door that never opens', async () => {
      expect(why(['ESFD'], { F })).toBe('D0 never opens, nobody')
    })
  })

  await describe('a door that is open only while somebody stands on a plate', async () => {
    await it('is too much for one, and not for two', async () => {
      for (const door of ['D', 'W']) {
        expect(held([`SP..${door}`])).toStrictEqual([`${door}0 by P0, 2`])
        expect(held([`SP..${door}`], {}, 2)).toStrictEqual([`alone: ${door}0`])
      }
    })

    await it('is none beside its plate', async () => {
      expect(held(['S..PD'])).toStrictEqual([])
      expect(held(['S..PW'])).toStrictEqual([])
      const D = [{ components: [on('near', { tiles: 3 }), leads, does(unless(DOWN, LOCKED))] }]
      expect(held(['SP..D'], { D })).toStrictEqual([])
    })

    await it('is none when something else opens it, or it remembers what happened', async () => {
      expect(held(['SP.XD'], { X: stays('down') })).toStrictEqual([])
      const remembers = [{ components: [on('walk-onto'), does(sets('down'), sets('other'))] }, plate('down')[1]]
      expect(
        held(['SP..D'], { P: remembers, D: [locked({ type: 'any', of: [DOWN, { flag: 'other' }] })] }),
      ).toStrictEqual([])
      expect(held(['SP..D'], { P: stays('down') })).toStrictEqual([])
    })

    await it('is told with somebody who walks about, for nobody stands in a door', async () => {
      const X = [{ components: [{ type: 'npc-route', behavior: 'wander' }] }]
      expect(held(['SPX.D'], { X })).toStrictEqual(['D0 by P0, 2'])
    })

    await it('counts the plates that have to be down at once', async () => {
      const D = [locked({ type: 'all', of: [DOWN, { flag: 'other' }] })]
      const Q = plate('other')
      expect(held(['SP..D', 'Q....'], { D, Q })).toStrictEqual(['D0 by P0, 3'])
      expect(
        held(['SP..D', 'Q....'], { D: [locked({ type: 'any', of: [DOWN, { flag: 'other' }] })], Q }),
      ).toStrictEqual([])
    })

    await it('is none when the gate for it is what the plate opens', async () => {
      // One holds the gate for the other, who opens the door for good.
      const G = [
        {
          components: [{ type: 'collision' }],
          states: [{ id: 'open', when: DOWN, components: [{ type: 'collision', blocking: false }] }],
        },
      ]
      const things = { G, X: stays('other'), D: [locked({ flag: 'other' })] }
      expect(held(['SP..#X', '....G.', 'D...#.'], things)).toStrictEqual(['G0 by P0, 2'])
    })
  })
}
