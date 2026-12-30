/**
 * A scene leads somebody over ground on which other heroes stand. Whoever began the
 * scene is in the way, as in a game for one, and the others make room.
 * Played with the keyboard and a gamepad for each of the others.
 */

import { describe, expect, it } from '@gjsify/unit'
import { CollisionType } from 'excalibur'
import {
  ControlLockComponent,
  MoveRouteComponent,
  PlacementIdComponent,
  PlayerActorComponent,
} from '../components/index.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { Facing } from '../types/data/Facing.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { door, FOURTH, plate, play, SECOND, THIRD } from './seated-rig.ts'
import { type Field, ME, type Screen, type Tile, tileOf } from './two-heroes-rig.ts'

const THROUGH_WALLS = { throughWalls: true }
const OTHERS = [SECOND, THIRD, FOURTH]
/** The rows above and below row 5 are walls. */
const CORRIDOR: Tile[] = Array.from({ length: 12 }, (_, x): Tile[] => [
  [x, 4],
  [x, 6],
]).flat()

const led = (who: 'player' | 'granny', dir: Facing, tiles: number, more: object = {}): ActionData => ({
  id: `led-${who}`,
  type: 'move-route',
  ...(who === 'player' ? { target: 'player' } : { target: 'placement', targetPlacementId: who }),
  steps: [{ kind: 'walk', dir, tiles }],
  ...more,
})

interface Scenery extends Omit<Partial<Field>, 'start'> {
  readonly granny?: Tile
  readonly screen?: Screen
}

/** Everybody on their tile, me first, and a list that `begin` starts. */
async function scene(actions: ActionData[], [mine, ...theirs]: Tile[], { granny = [9, 5], ...ground }: Scenery = {}) {
  const olaf = {
    id: 'olaf',
    at: [1, 1] as const,
    components: [
      { type: 'trigger', on: 'action-button' },
      { type: 'actions', actions },
    ],
  }
  const her = { id: 'granny', at: granny, components: [{ type: 'collision' }, { type: 'movement', tilesPerSec: 6 }] }
  const game = await play(OTHERS.slice(0, theirs.length), {
    ...ground,
    start: mine,
    things: [olaf, her, ...(ground.things ?? [])],
  })
  const { mapResource } = game.scene()
  const put = (playerId: string, [tileX, tileY]: Tile, facing: Facing) =>
    arriveAt({ scene: game.scene(), mapResource, events: game.scene().mapEvents }, game.heroOf(playerId), {
      tileX,
      tileY,
      facing,
    })
  for (const [i, tile] of theirs.entries()) put(OTHERS[i], tile, 'up')
  const thing = (id: string) => game.entities().find((one) => one.get(PlacementIdComponent)?.id === id)
  const isOver = () =>
    !SessionState.get(game.scene(), ControlLockComponent) && !game.heroes().some((hero) => hero.has(MoveRouteComponent))
  /** Which heroes were ever led. */
  const moved = new Set<string>()
  return {
    ...game,
    put,
    moved,
    granny: () => tileOf(thing('granny') as Parameters<typeof tileOf>[0]),
    facing: (playerId: string) => game.heroOf(playerId).get(PlayerActorComponent)?.facing,
    begin(playerId = ME) {
      game.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId, tileX: 1, tileY: 2, facing: 'up' })
      game.frame()
    },
    /** Everybody's tiles as they change, until the scene is over and all stand. */
    watch() {
      const seen = [game.places()]
      for (let i = 0; i < 400 && (i < 3 || !isOver()); i++) {
        game.frame()
        for (const { playerId } of game.engine.seats)
          if (game.heroOf(playerId).has(MoveRouteComponent)) moved.add(playerId)
        const now = game.places()
        if (JSON.stringify(now) !== JSON.stringify(seen.at(-1))) seen.push(now)
      }
      game.frame(5)
      expect(isOver()).toBe(true)
      return seen
    },
  }
}

export default async () => {
  await describe('somebody a scene leads past heroes', async () => {
    if (!DOM_AVAILABLE) return

    await it('gets where the scene wants them, and whoever stood there looks on from beside the way', async () => {
      for (const more of [{}, THROUGH_WALLS]) {
        const game = await scene(
          [led('granny', 'left', 6, more)],
          [
            [7, 9],
            [6, 5],
          ],
        )
        game.begin()
        game.watch()
        expect([game.granny(), ...game.places()]).toStrictEqual([
          [3, 5],
          [7, 9],
          [6, 6],
        ])
        expect(game.facing(SECOND)).toBe('up')
        // And is steered as before.
        game.walk(SECOND, [1, 0], 12)
        expect(game.places()[1]).toStrictEqual([7, 6])
      }
    })

    await it('is stopped by whoever began the scene, as in a game for one', async () => {
      const alone = await scene([led('granny', 'left', 6)], [[6, 5]])
      alone.begin()
      alone.watch()
      const two = await scene(
        [led('granny', 'left', 6)],
        [
          [7, 9],
          [6, 5],
        ],
      )
      two.begin(SECOND)
      two.watch()
      expect([alone.granny(), two.granny()]).toStrictEqual([
        [7, 5],
        [7, 5],
      ])
      expect([...alone.places(), ...two.places()]).toStrictEqual([
        [6, 5],
        [7, 9],
        [6, 5],
      ])
    })

    await it('moves whoever began the scene only as in a game for one', async () => {
      const ends = []
      for (const heroes of [
        [[6, 5]],
        [
          [7, 9],
          [6, 5],
        ],
      ] as Tile[][]) {
        const game = await scene([led('granny', 'left', 3, THROUGH_WALLS)], heroes)
        game.begin(heroes.length > 1 ? SECOND : ME)
        const seen = game.watch()
        ends.push([game.granny(), seen.map((all) => all.at(-1)), game.moved.size])
      }
      expect(ends[1]).toStrictEqual(ends[0])
      expect(ends[0][2]).toBe(0)
    })

    await it('moves nobody who can walk themselves', async () => {
      const game = await scene(
        [led('granny', 'left', 8, { wait: false })],
        [
          [7, 9],
          [4, 5],
        ],
      )
      game.begin()
      game.frame()
      let isLed = false
      for (let i = 0; i < 200; i++) {
        game.frame()
        isLed ||= game.heroOf(SECOND).has(MoveRouteComponent)
      }
      expect([isLed, ...game.granny()]).toStrictEqual([false, 1, 5])
    })

    await it('finds room for three, one after the other, each on a tile of their own', async () => {
      const game = await scene(
        [led('granny', 'left', 8)],
        [
          [7, 9],
          [6, 5],
          [5, 5],
          [4, 5],
        ],
      )
      game.begin()
      game.watch()
      expect([game.granny(), ...game.places()]).toStrictEqual([
        [1, 5],
        [7, 9],
        [6, 6],
        [5, 6],
        [4, 6],
      ])
    })

    await it('changes places with them where there are walls on both sides', async () => {
      const game = await scene(
        [led('granny', 'left', 8)],
        [
          [7, 9],
          [6, 5],
          [5, 5],
          [4, 5],
        ],
        { walls: CORRIDOR },
      )
      game.begin()
      game.watch()
      expect([game.granny(), ...game.places()]).toStrictEqual([
        [1, 5],
        [7, 9],
        [7, 5],
        [6, 5],
        [5, 5],
      ])
    })

    await it('moves nobody onto a tile the way goes over later', async () => {
      const round: ActionData = {
        ...(led('granny', 'left', 3) as Extract<ActionData, { type: 'move-route' }>),
        steps: [
          { kind: 'walk', dir: 'left', tiles: 3 },
          { kind: 'walk', dir: 'down', tiles: 2 },
        ],
      }
      const game = await scene(
        [round],
        [
          [8, 7],
          [6, 5],
        ],
      )
      game.begin()
      expect(game.watch().map(([, second]) => second)).toStrictEqual([
        [6, 5],
        [6, 4],
      ])
      expect(game.granny()).toStrictEqual([6, 7])
    })

    await it('lets them go past each other to get out of the way', async () => {
      // Behind her is a door, on both sides are walls, and in front stands the third.
      const game = await scene(
        [led('granny', 'right', 3)],
        [
          [7, 9],
          [6, 5],
          [7, 5],
        ],
        {
          granny: [3, 5],
          walls: CORRIDOR,
          things: [door('out', [5, 5])],
        },
      )
      game.begin()
      game.watch()
      expect([game.granny(), ...game.places()]).toStrictEqual([
        [6, 5],
        [7, 9],
        [8, 5],
        [7, 5],
      ])
    })

    await it('sends nobody onto a door or a plate', async () => {
      const game = await scene(
        [led('granny', 'left', 6)],
        [
          [7, 9],
          [6, 5],
        ],
        {
          things: [door('out', [6, 6]), ...plate([6, 4])],
        },
      )
      game.begin()
      game.watch()
      await game.arrived()
      expect(game.scene().mapResource.mapData.id).toBe('room')
      expect(game.engine.getRuntimeSnapshot()?.flags?.['plate-down']).toBeUndefined()
      expect(game.places()).toStrictEqual([
        [7, 9],
        [7, 5],
      ])
    })

    await it('leaves the same behind when the scene is skipped', async () => {
      const ends = []
      for (const isSkipped of [false, true]) {
        const game = await scene(
          [led('granny', 'left', 8)],
          [
            [7, 9],
            [6, 5],
            [5, 5],
            [4, 5],
          ],
        )
        game.begin()
        if (isSkipped) game.engine.mapEvents?.emit(EngineEvent.SKIP_REQUESTED, {})
        game.watch()
        ends.push([game.granny(), ...game.places(), OTHERS.map(game.facing)])
      }
      expect(ends[1]).toStrictEqual(ends[0])
    })
  })

  await describe('a hero who has to make room', async () => {
    if (!DOM_AVAILABLE) return

    await it('never ends in water or in a wall, from whichever side somebody comes', async () => {
      const wrong: string[] = []
      for (const [dir, granny, water] of [
        ['left', [9, 5], 7],
        ['right', [3, 5], 7],
        ['right', [3, 5], undefined],
      ] as [Facing, Tile, number | undefined][])
        for (const more of [{}, THROUGH_WALLS])
          for (const boxed of [false, true]) {
            const walls: Tile[] = [
              [6, 4],
              [6, 6],
              ...(boxed
                ? ([
                    [5, 5],
                    [5, 4],
                    [5, 6],
                  ] as Tile[])
                : []),
              ...(water ? [] : ([[7, 5]] as Tile[])),
            ]
            const game = await scene(
              [led('granny', dir, 3, more)],
              [
                [2, 9],
                [6, 5],
              ],
              { granny, walls, waterFrom: water },
            )
            game.begin()
            game.watch()
            const [x, y] = game.places()[1]
            const how = JSON.stringify([dir, water, more, boxed])
            if (x >= (water ?? 99) || walls.some((wall) => wall[0] === x && wall[1] === y))
              wrong.push(`${how} ${x},${y}`)
          }
      expect(wrong).toStrictEqual([])
    })

    await it('stays in the picture all share', async () => {
      // The picture shows nine columns at the most, and I stand at its other side.
      const game = await scene(
        [led('granny', 'down', 5)],
        [
          [1, 5],
          [9, 5],
        ],
        {
          granny: [9, 2],
          size: [30, 12],
          screen: { width: 144, height: 144 },
        },
      )
      game.begin()
      const seen = game.watch()
      expect(seen.every(([, [x]]) => x <= 9)).toBe(true)
    })
  })

  await describe('a hero whom a scene leads', async () => {
    if (!DOM_AVAILABLE) return

    await it('goes past whoever sits out as if nobody were there, also who began the scene', async () => {
      for (const starter of [ME, SECOND]) {
        const game = await scene(
          [led('granny', 'left', 6)],
          [
            [5, 7],
            [9, 9],
          ],
          { getsUp: false, walls: [[5, 7]] },
        )
        game.put(ME, [5, 6], 'left')
        game.begin(starter)
        game.hurt(SECOND, 9)
        game.frame()
        // Beside me and on her way, though nobody sees them there.
        expect(game.places()).toStrictEqual([
          [5, 6],
          [5, 5],
        ])
        game.watch()
        expect([game.granny(), game.places()[1], [...game.moved]]).toStrictEqual([[3, 5], [5, 5], []])
        // Back on their feet they have a body again.
        game.engine.mapEvents?.emit(EngineEvent.EVERYBODY_WANTED, {})
        expect(game.heroOf(SECOND).body.collisionType).toBe(CollisionType.Active)
      }
    })

    await it('may send somebody aside onto the tile of whoever sits out', async () => {
      const walls = CORRIDOR.filter(([x, y]) => x !== 6 || y !== 6)
      const game = await scene(
        [led('granny', 'left', 6)],
        [
          [6, 7],
          [2, 9],
          [7, 5],
        ],
        // Nobody is sent onto a plate, so there is one tile left.
        { getsUp: false, walls: [...walls, [6, 8]], things: plate([8, 5]) },
      )
      game.put(ME, [6, 7], 'left')
      game.begin()
      game.hurt(SECOND, 9)
      game.frame()
      expect(game.places()[1]).toStrictEqual([6, 6])
      game.watch()
      expect([game.granny(), game.places()[2]]).toStrictEqual([
        [3, 5],
        [6, 6],
      ])
    })

    await it('walks through the other heroes, and they stay where they are', async () => {
      for (const starter of [ME, SECOND]) {
        const game = await scene(
          [led('player', 'right', 5)],
          [
            [3, 5],
            [3, 7],
            [5, 5],
            [6, 7],
          ],
        )
        game.begin(starter)
        const seen = game.watch()
        const at = starter === ME ? 0 : 1
        expect(game.places()[at][0]).toBe(8)
        expect(new Set(seen.map((all) => JSON.stringify(all.filter((_, i) => i !== at)))).size).toBe(1)
      }
    })

    await it('is stopped by a wall and by somebody solid all the same', async () => {
      const wall = await scene(
        [led('player', 'right', 5)],
        [
          [3, 5],
          [5, 5],
        ],
        { walls: [[7, 5]] },
      )
      wall.begin()
      wall.watch()
      const solid = await scene(
        [led('player', 'right', 5)],
        [
          [3, 5],
          [5, 5],
        ],
        { granny: [7, 5] },
      )
      solid.begin()
      solid.watch()
      expect([wall.places()[0], solid.places()[0]]).toStrictEqual([
        [6, 5],
        [6, 5],
      ])
    })
  })
}
