import { describe, expect, it } from '@gjsify/unit'
import type { Condition, GameProjectData } from '@pixelrpg/engine'

import { buildGameCheckup } from '../game-checkup.model.ts'
import { atOnce } from './can-be-finished.ts'
import { does, drawnGame, gate, type Kind, on, plate, type Step } from './drawn-game.fixture.ts'
import { type ForSeveral, forSeveral } from './for-several.ts'
import { readWorld } from './reach-world.ts'
import { severalFinding } from './several-finding.ts'

const end: Step = { type: 'end-game' }
const TWO: Condition = { type: 'players', atLeast: 2 }

const THINGS: Record<string, Kind[]> = {
  S: [{ components: [{ type: 'spawn-point' }] }],
  E: [{ components: [on('action-button'), does(end)] }],
  P: plate('down'),
  Q: plate('other'),
  G: [gate({ flag: 'down' })],
  H: [gate({ type: 'all', of: [{ flag: 'down' }, { flag: 'other' }] })],
  T: [gate(TWO)],
  D: [
    {
      components: [on('walk-onto'), { type: 'teleport', targetMapId: 'cave', targetTileX: 0, targetTileY: 0 }],
    },
  ],
}

interface Game {
  readonly players?: number
  readonly things?: Record<string, Kind[]>
  readonly ui?: GameProjectData['ui']
}

function gameOf(drawn: Record<string, string[]>, { players = 1, things = {}, ui }: Game = {}) {
  const gameSystems = { 'game-ui': { enabled: true, config: { players } } }
  return drawnGame(drawn, { ...THINGS, ...things }, { gameSystems, ui })
}

function found(drawn: Record<string, string[]>, game?: Game): ForSeveral {
  const world = atOnce(readWorld(gameOf(drawn, game)))
  if (!world) throw new Error('the game cannot be read')
  return atOnce(forSeveral(world))
}

/** Each finding in a few words. */
function short(drawn: Record<string, string[]>, game?: Game): string[] {
  const { shortOf, elsewhere, tooFar, alone } = found(drawn, game)
  return [
    ...shortOf.map(({ gate, needs }) => `${gate.placementId} takes ${needs}`),
    ...elsewhere.map(({ gate }) => `${gate.placementId} elsewhere`),
    ...tooFar.map(({ gate }) => `${gate.placementId} too far`),
    ...(alone ? [`alone: ${alone.place.placementId} takes ${alone.needs}`] : []),
  ]
}

const RIDDLE = { yard: ['SP..#.E', '....G..', '....#..'] }
const DEEP = '.'.repeat(60)
/** A door from the cave to the yard. */
const BACK = {
  components: [on('walk-onto'), { type: 'teleport', targetMapId: 'yard', targetTileX: 0, targetTileY: 0 }],
}

export default async () => {
  await describe('what a game asks of those who play together', async () => {
    await it('is too much for one, and nothing to tell in a game for two, but for whoever plays alone', async () => {
      expect(short(RIDDLE)).toStrictEqual(['G0 takes 2'])
      expect(short(RIDDLE, { players: 2 })).toStrictEqual(['alone: G0 takes 2'])
    })

    await it('counts two plates that have to be down at once', async () => {
      const yard = ['SP..#.E', '....H..', 'Q...#..']
      expect(short({ yard }, { players: 2 })).toStrictEqual(['H0 takes 3'])
      expect(short({ yard }, { players: 3 })).toStrictEqual(['alone: H0 takes 3'])
    })

    await it('says nothing of one alone who gets to the end, or when nobody does', async () => {
      expect(short({ yard: ['SPE.#..', '....G..', '....#..'] }, { players: 2 })).toStrictEqual([])
      expect(short({ yard: ['SP..#..', '....G..', '....#..'] }, { players: 2 })).toStrictEqual([])
    })

    await it('finds a gate or a talk that waits until two play', async () => {
      expect(short({ yard: ['S...#.E', '....T..', '....#..'] }, { players: 2 })).toStrictEqual(['alone: T0 takes 2'])
      // biome-ignore lint/suspicious/noThenProperty: the action's own word for its first list
      const talk = does({ type: 'if', condition: TWO, then: [{ id: 't', ...end }] })
      const things = { X: [{ components: [on('action-button'), talk] }] }
      expect(short({ yard: ['S.X'] }, { players: 2, things })).toStrictEqual(['alone: X0 takes 2'])
    })

    await it('is out of reach for everybody when the plate is on another map', async () => {
      const drawn = { yard: ['S.D.#.E', '....G..', '....#..'], cave: ['..P'] }
      const things = { X: [BACK] }
      const back = { ...drawn, cave: ['..PX'] }
      for (const players of [1, 2]) expect(short(back, { players, things })).toStrictEqual(['G0 elsewhere'])
    })

    await it('is too far off when no picture shows both', async () => {
      const yard = [`SP${DEEP}${DEEP}#.E`, `..${DEEP}${DEEP}G..`, `..${DEEP}${DEEP}#..`]
      expect(short({ yard }, { players: 2 })).toStrictEqual(['G0 too far', 'alone: G0 takes 2'])
      const near = [`SP${'.'.repeat(20)}#.E`, `..${'.'.repeat(20)}G..`, `..${'.'.repeat(20)}#..`]
      expect(short({ yard: near }, { players: 2 })).toStrictEqual(['alone: G0 takes 2'])
      const ui = { screen: { zoom: 'fixed', resolution: '240x160' } } as const
      expect(short({ yard: near }, { players: 2, ui })).toStrictEqual(['G0 too far', 'alone: G0 takes 2'])
    })
  })

  await describe('the rows about it', async () => {
    const rowsOf = (drawn: Record<string, string[]>, game?: Game) => {
      const { project, maps } = gameOf(drawn, game)
      const users = { project, maps: maps.map(({ mapData }) => mapData), characterIds: [] }
      const rows = severalFinding(found(drawn, game), users as never)
      return { rows, all: buildGameCheckup({ maps: [], doors: [], forSeveral: rows } as never) }
    }

    await it('are a problem only when nobody ever gets through', async () => {
      const one = rowsOf(RIDDLE)
      expect(one.rows.map(({ id, severity }) => `${id} ${severity}`)).toStrictEqual(['held-gate:short-of problem'])
      const [{ fact }] = one.rows
      expect(fact.kind === 'held-gate' && [fact.gateName, fact.plateName, fact.mapName]).toStrictEqual([
        'G',
        'P',
        'yard',
      ])
      expect(one.all.some(({ id }) => id === 'held-gate:short-of')).toBe(true)
      const two = rowsOf(RIDDLE, { players: 2 })
      expect(two.rows.map(({ id, severity }) => `${id} ${severity}`)).toStrictEqual(['alone-no-end hint'])
      // Two at two screens can be on two maps, and one alone cannot.
      const [things, apart] = [{ X: [BACK] }, { yard: ['S.D.#.E', '....G..', '....#..'], cave: ['..PX'] }]
      for (const [players, severity] of [[1, 'problem'] as const, [2, 'hint'] as const]) {
        const { rows } = rowsOf(apart, { players, things })
        expect(rows.map((row) => `${row.id} ${row.severity}`)).toStrictEqual([`held-gate:elsewhere ${severity}`])
      }
    })
  })
}
